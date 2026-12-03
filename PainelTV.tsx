import React, { useEffect, useState, useCallback, useRef } from 'react';
import { PainelMetaAnual } from './components/PainelMetaAnual';
import type { MetaAnualCalculo } from './supabase/functions/_shared/metaAnual';

// PainelTV — tela pública (sem login) pra exibir o faturamento do mês numa TV.
// Lê de um endpoint PÚBLICO (get-faturamento-publico) que exige um token secreto
// passado na URL: /painel-tv?k=<token>. O token NÃO fica no bundle — vem da URL.
// Atualiza por polling (o cron atualiza o cache a cada 2 min no servidor).

interface Pendencia {
    nroConhecimento: string;
    valor: number;
    statusSefaz: string;
    tomador: string;
}

/** Um dia da semana corrente, como o servidor manda (domingo -> sábado). */
interface DiaSemana {
    dia: string;      // 'YYYY-MM-DD' em America/Sao_Paulo — TEXTO, nunca Date
    valor: number;
    ctes: number;
    hoje: boolean;    // quem decide é o servidor: a TV não sabe se o relógio dela está certo
    futuro: boolean;  // dia que ainda não chegou -> barra vazia
}

interface Dados {
    /**
     * O que vai na parede: TMS + ajuste manual das NFS emitidas fora do TMS.
     * UM número só, sem composição — a TV não é lugar de mostrar conta.
     */
    total: number | null;
    /**
     * Só a parte do TMS, sem o ajuste. Não é desenhado: serve para o "+R$" do
     * CTe novo ser o valor do CTe, e não engordar junto quando o master digita
     * o complemento do mês. Ausente na função antiga -> cai no total.
     */
    totalTms?: number | null;
    ctes: number | null;
    /**
     * Continua vindo do endpoint, mas NÃO é mais desenhado: virou a barra de
     * hoje no gráfico da semana, e repetir o mesmo número duas vezes na parede
     * era ruído. Mantido no tipo porque o contrato do endpoint não mudou.
     */
    totalHoje: number | null;
    // Dois números: faturamento autorizado e valor travado (pendências não transmitidas/rejeitadas).
    faturamentoAutorizado?: number | null;
    valorTravado?: number | null;
    pendencias?: Pendencia[];
    status: string;
    atualizadoEm: string;       // última tentativa (ok ou erro)
    sucessoEm?: string | null;  // última coleta BEM-SUCEDIDA
    /**
     * Os 7 dias da semana corrente. OPCIONAL de propósito: enquanto a Edge
     * Function nova não estiver publicada, o endpoint responde sem este campo e
     * o painel segue exatamente como era, sem o gráfico e sem erro.
     */
    semana?: DiaSemana[];
    /**
     * Meta anual já calculada pelo servidor. Presente SÓ com a meta ligada e lida
     * sem erro; ausente (função antiga, meta desligada ou falha) -> a TV fica só
     * no painel do mês, exatamente como antes.
     *
     * PRESENTE = A PAREDE ALTERNA mês <-> meta a cada ALTERNA_MS. Ausente (meta
     * desligada) = só o painel do mês, como sempre; volta sozinho no primeiro
     * poll depois que o master desligar a meta (o campo some da resposta).
     */
    meta?: MetaAnualCalculo;
}

/**
 * Com a meta ligada, a parede ALTERNA: meta, mês, meta... Os dois juntos não
 * cabem com número legível de longe — cada um tem o seu número gigante. 20 s em
 * cada dá para ler os dois. O "faturado hoje" mora na tela do mês (barra de hoje
 * no gráfico da semana); a tela da meta fica só com a campanha.
 */
const ALTERNA_MS = 20_000;

/** Quanto tempo o "+R$ entrou" fica na tela da meta depois de um CTe novo. */
const FLASH_META_MS = 6_000;

/**
 * CTe novo com a meta ligada: a TV abre a meta ainda com o número ANTERIOR e
 * só depois deste intervalo aplica o novo, para a descida do "falta" e da barra
 * acontecerem na frente de quem olha.
 */
const TRANSICAO_MS = 700;

const STALE_MIN = 15; // acima disso sem coleta bem-sucedida, o painel se marca desatualizado

const POLL_MS = 120_000; // relê o cache a cada 2 min, alinhado ao cron que o grava (antes 30s = 4x mais leituras que o dado muda)

/**
 * A URL do projeto, com as duas defesas que faltavam aqui.
 *
 * FALLBACK: as VITE_* só estão configuradas em Production na Vercel — os
 * previews nascem sem elas. Sem fallback, `import.meta.env.VITE_SUPABASE_URL`
 * é inlinado como `undefined` no build e a URL vira
 * "undefined/functions/v1/…": o fetch cai numa rota relativa, volta 404, e o
 * painel fica em "Carregando…" para sempre. O services/supabase.ts já tinha
 * esse fallback pelo mesmo motivo; esta tela ficou de fora.
 *
 * TRIM: o valor gravado em Production hoje termina com QUEBRA DE LINHA (dá para
 * ver no bundle: "…supabase.co\n/functions/v1/…"). Produção sobrevive porque o
 * parser de URL do navegador descarta \n e \t silenciosamente — mas é sorte, não
 * desenho. Limpar aqui custa uma chamada e tira a dependência dessa gentileza.
 */
const FALLBACK_URL = 'https://trdkggiobsydruihvesj.supabase.co';
const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || FALLBACK_URL).trim().replace(/\/+$/, '');
const FN_URL = `${SUPABASE_URL}/functions/v1/get-faturamento-publico`;

const formatCur = (v: number) =>
    v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Valor curto para caber em cima da barra e ser lido de longe: "12,5 mil",
// "1,2 mi". Na parede, "R$ 12.480,00" em fonte pequena não se lê.
const formatCompacto = (v: number): string => {
    if (v >= 1_000_000) return `${(v / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
    if (v >= 1_000) return `${(v / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
    return v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
};

// Rótulos por POSIÇÃO: a semana vem sempre domingo -> sábado do servidor, então
// o índice já diz o dia. Derivar o nome da data no cliente exigiria Date e
// reabriria o problema de fuso justo na ponta que não controlamos (o relógio da TV).
const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** "2026-09-18" -> "18". Corte de texto: sem Date, sem fuso. */
const diaDoMes = (ymd: string): string => (typeof ymd === 'string' ? ymd.slice(8, 10) : '');

/**
 * Normaliza o que veio no campo `semana` — ou devolve null e o painel fica sem
 * gráfico.
 *
 * O painel da parede não pode depender de o servidor mandar exatamente o
 * formato esperado. Aqui não se confia em nada: precisa ser array de 7, cada
 * item vira número/booleano por conversão explícita, e `valor` não-finito (NaN,
 * Infinity, string, null) vira 0 em vez de contaminar a escala do gráfico.
 *
 * null = sem gráfico, e o resto do painel desenha igual.
 */
const normalizarSemana = (bruto: unknown): DiaSemana[] | null => {
    if (!Array.isArray(bruto) || bruto.length !== 7) return null;
    const dias = bruto.map((d: any) => {
        const valor = Number(d?.valor);
        const ctes = Number(d?.ctes);
        return {
            dia: typeof d?.dia === 'string' ? d.dia : '',
            valor: Number.isFinite(valor) ? valor : 0,
            ctes: Number.isFinite(ctes) ? ctes : 0,
            hoje: d?.hoje === true,
            futuro: d?.futuro === true,
        };
    });
    // Sem nenhuma data legível não há o que rotular — melhor não desenhar.
    return dias.every(d => d.dia.length >= 10) ? dias : null;
};

// Sons do CT-e novo: dois áudios gravados pelo time (WhatsApp, tratados: sem
// silêncio nas pontas e com volume igualado), tocados ALTERNADOS — um CT-e toca
// o 1, o seguinte o 2, e assim por diante. Ficam em public/.
// Se um não carregar, toca o outro; se nenhum carregar, cai no /coin.mp3 (caixa
// registradora do Pixabay, royalty-free), o som de antes. Painel mudo só se nem
// a reserva vier.
const SONS_URL = ['/som-faturamento-1.mp3', '/som-faturamento-2.mp3'] as const;
const SOM_RESERVA_URL = '/coin.mp3';

/** O painel abre com som? false desde 03/12/2026. O botão do canto liga na hora. */
const SOM_PADRAO_LIGADO = false;

// ---------------------------------------------------------------------------
// MEMÓRIA DA ÚLTIMA LEITURA (localStorage da TV)
//
// A detecção de CT-e novo compara a leitura atual com a anterior. Sem memória,
// um F5 ou reinício zera a anterior e o CT-e que entrou nessa janela passava
// CALADO — foi o que aconteceu em 01/12 com o de R$ 4.802. Guardando a última
// contagem, a primeira leitura depois de recarregar ainda percebe a subida.
//
// SÓ VALE NO MESMO DIA (BRT): a TV ligada de manhã não "comemora" de uma vez
// tudo o que entrou desde a véspera. Falha de storage (modo anônimo, bloqueio)
// = comportamento antigo, sem erro.
// ---------------------------------------------------------------------------
const CHAVE_ULTIMA_LEITURA = 'painelTv:ultimaLeitura';

const diaBRT = (): string =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
        .format(new Date());

const lerUltimaLeitura = (): { ctes: number; total: number | null } | null => {
    try {
        const bruto = localStorage.getItem(CHAVE_ULTIMA_LEITURA);
        if (!bruto) return null;
        const v: unknown = JSON.parse(bruto);
        if (!v || typeof v !== 'object') return null;
        const { dia, ctes, total } = v as { dia?: unknown; ctes?: unknown; total?: unknown };
        if (dia !== diaBRT() || typeof ctes !== 'number' || !Number.isFinite(ctes)) return null;
        return { ctes, total: typeof total === 'number' && Number.isFinite(total) ? total : null };
    } catch {
        return null;
    }
};

const gravarUltimaLeitura = (ctes: number, total: number | null) => {
    try {
        localStorage.setItem(CHAVE_ULTIMA_LEITURA, JSON.stringify({ dia: diaBRT(), ctes, total }));
    } catch { /* sem storage: segue sem memória */ }
};

const PainelTV: React.FC = () => {
    const token = new URLSearchParams(window.location.search).get('k') || '';
    const [dados, setDados] = useState<Dados | null>(null);
    const [erro, setErro] = useState<string | null>(null);
    const [tick, setTick] = useState(0); // força recalcular o "há X min"
    const [ultimaLeitura, setUltimaLeitura] = useState<Date | null>(null); // prova de vida: quando a TV releu

    // --- Som de "novo CTe" ---
    // O AudioContext aqui NÃO toca nada: é só a sonda de permissão (o estado dele
    // diz se o navegador já liberou áudio para a página). Quem toca é um <audio>
    // novo a cada CT-e — ver tocarSom.
    const audioCtxRef = useRef<AudioContext | null>(null);
    const proximoSomRef = useRef(0);                                            // qual dos SONS toca no próximo CT-e
    const somLigadoRef = useRef(SOM_PADRAO_LIGADO);
    const prevCtesRef = useRef<number | null>(null);  // ctes da leitura anterior (detecção)
    const prevTotalRef = useRef<number | null>(null); // total anterior (p/ calcular o +R$)
    // Som NASCE DESLIGADO (desde 03/12/2026, a pedido: "já perdeu a graça"). A
    // animação continua; o som volta clicando em "Som: off" no canto, e vale até
    // o próximo F5. Os áudios e toda a lógica ficam: religar de vez é trocar
    // SOM_PADRAO_LIGADO para true.
    // Ligado, o que pode impedir o som é o navegador: a política de autoplay do
    // Chrome segura o áudio até a primeira interação com a página. `somBloqueado`
    // é esse estado — mostrado na tela, para ninguém achar que está ligado sem estar.
    const [somBloqueado, setSomBloqueado] = useState(true);
    const [somLigado, setSomLigado] = useState(SOM_PADRAO_LIGADO);    // toggle on/off
    const [animar, setAnimar] = useState(false);         // animação de "dinheiro entrando"
    const [delta, setDelta] = useState<number | null>(null); // quanto subiu (R$)
    useEffect(() => { somLigadoRef.current = somLigado; }, [somLigado]);

    // Alternância mês <-> meta. Meta acabou de aparecer (F5 ou o master ligou):
    // começa pela META, que é a campanha. Sem meta na resposta: só o mês.
    // `ciclo` reinicia a alternância: CTe novo pula para a meta e ela ganha os
    // 20 s inteiros a partir dali, em vez de trocar para o mês no meio do flash.
    const temMeta = !!dados?.meta;
    const [vistaMeta, setVistaMeta] = useState(true);
    const [ciclo, setCiclo] = useState(0);
    useEffect(() => {
        if (!temMeta) { setVistaMeta(false); return; }
        setVistaMeta(true);
        const id = setInterval(() => setVistaMeta(v => !v), ALTERNA_MS);
        return () => clearInterval(id);
    }, [temMeta, ciclo]);
    const mostrarMeta = temMeta && vistaMeta;

    // A meta que está DESENHADA. Normalmente é a da última leitura; num CTe novo
    // ela segura o valor ANTERIOR por TRANSICAO_MS enquanto a tela troca para a
    // meta, e só então recebe o novo — é o que faz o "falta" descer e a barra
    // correr na frente de quem olha. Aplicar direto na troca de tela não animaria
    // nada: o painel da meta nasceria já com o número novo.
    const [metaExibida, setMetaExibida] = useState<MetaAnualCalculo | null>(null);
    const aplicarRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (aplicarRef.current) clearTimeout(aplicarRef.current); }, []);

    // O flash da meta ("+R$ entrou") dura mais que a chuva de notas: o número que
    // cai é o assunto, precisa dar tempo de ler. `chave` muda a cada CTe para
    // reiniciar a animação mesmo com o mesmo valor.
    const [entradaMeta, setEntradaMeta] = useState<{ valor: number | null; chave: number } | null>(null);
    useEffect(() => {
        if (!entradaMeta) return;
        const t = setTimeout(() => setEntradaMeta(null), FLASH_META_MS);
        return () => clearTimeout(t);
    }, [entradaMeta]);

    // Toca o próximo som da alternância, num <audio> NOVO a cada vez.
    //
    // POR QUE NÃO MAIS AudioContext: o contexto é criado uma vez, quando a página
    // abre, e fica preso à saída de áudio daquele momento. A TV da parede passa a
    // noite desligada; a saída (HDMI) some e volta, e o contexto seguia "running",
    // mostrando "Som: on", tocando para lugar nenhum. Em 02/12 o aparelho tocava
    // o mp3 numa aba nova e o painel ficava mudo. Um <audio> criado na hora usa a
    // saída que estiver ativa AGORA — o mesmo caminho da aba que funcionou.
    //
    // Ordem: o som da vez, o outro, e por fim a reserva (coin.mp3) se os arquivos
    // falharem. Navegador bloqueando (NotAllowedError) não adianta insistir:
    // marca bloqueado e o canto pede um toque.
    const tocarSom = useCallback(() => {
        if (!somLigadoRef.current) return;
        const n = SONS_URL.length;
        const ordem: string[] = [];
        for (let k = 0; k < n; k++) ordem.push(SONS_URL[(proximoSomRef.current + k) % n]);
        ordem.push(SOM_RESERVA_URL);
        proximoSomRef.current = (proximoSomRef.current + 1) % n;
        const tentar = (k: number): void => {
            if (k >= ordem.length) return;
            new Audio(ordem[k]).play()
                .then(() => setSomBloqueado(false))
                .catch((e: unknown) => {
                    if (e instanceof DOMException && e.name === 'NotAllowedError') { setSomBloqueado(true); return; }
                    console.warn(`[PainelTV] som falhou (${ordem[k]}):`, e instanceof Error ? e.message : String(e));
                    tentar(k + 1);
                });
        };
        tentar(0);
    }, []);

    // Ao abrir: a sonda de permissão (AudioContext) e o cache dos arquivos. Se o
    // navegador segurar o áudio, QUALQUER toque ou tecla na página libera — não
    // precisa achar botão nenhum.
    useEffect(() => {
        const AC = window.AudioContext
            ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        const ctx = new AC();
        audioCtxRef.current = ctx;
        const atualizar = () => setSomBloqueado(ctx.state !== 'running');
        ctx.addEventListener('statechange', atualizar);
        atualizar();
        // Sem gesto, o Chrome deixa esta promessa pendente (não rejeita): ela
        // resolve sozinha se a página tiver permissão de som.
        ctx.resume().catch(() => { /* sem permissão ainda: espera o gesto */ });
        // Aquece o cache do navegador: o primeiro CT-e não espera o download.
        [...SONS_URL, SOM_RESERVA_URL].forEach(url => {
            fetch(url).catch(e => console.warn(`[PainelTV] som indisponível (${url}):`, (e as Error).message));
        });
        const liberar = () => { if (ctx.state !== 'running') ctx.resume().catch(() => { /* idem */ }); };
        const eventos = ['pointerdown', 'keydown', 'touchstart'] as const;
        eventos.forEach(e => window.addEventListener(e, liberar));
        return () => {
            eventos.forEach(e => window.removeEventListener(e, liberar));
            ctx.removeEventListener('statechange', atualizar);
            if (audioCtxRef.current === ctx) audioCtxRef.current = null;
            ctx.close().catch(() => { /* já fechado */ });
        };
    }, []);

    // Detecção de CTe novo: ctes subiu vs a leitura anterior -> som + animação.
    // Ignora a 1ª leitura (prev null) e quedas (ex.: restauração de teste).
    //
    // COM META LIGADA, a reação é SEMPRE na tela da meta: pula para ela na hora
    // (esteja onde estiver o ciclo), mostra o número anterior por TRANSICAO_MS e
    // então aplica o novo junto com o som, a chuva de notas e o "+R$ entrou".
    // SEM META, é o painel do mês de sempre, na hora.
    useEffect(() => {
        if (!dados) return;
        const novaMeta = dados.meta ?? null;
        if (dados.ctes == null) { setMetaExibida(novaMeta); return; }
        // Primeira leitura desta página: a anterior vem da memória do dia (se houver).
        if (prevCtesRef.current == null) {
            const memoria = lerUltimaLeitura();
            if (memoria) { prevCtesRef.current = memoria.ctes; prevTotalRef.current = memoria.total; }
        }
        const prevCtes = prevCtesRef.current;
        const prevTotal = prevTotalRef.current;
        // Acompanha a parte do TMS, não o total: senão, digitar o ajuste manual
        // no mesmo intervalo em que um CTe entra mostraria "+R$ 20.850,00" —
        // o CTe somado ao complemento do mês, que não é o que acabou de entrar.
        const baseDelta = dados.totalTms ?? dados.total;
        prevCtesRef.current = dados.ctes;
        prevTotalRef.current = baseDelta;
        gravarUltimaLeitura(dados.ctes, baseDelta ?? null);
        const entrou = prevCtes != null && dados.ctes > prevCtes;
        if (!entrou) { setMetaExibida(novaMeta); return; }

        const d = (baseDelta != null && prevTotal != null) ? baseDelta - prevTotal : null;
        const valor = d != null && d > 0 ? d : null;
        setDelta(valor);
        if (!novaMeta) {
            setMetaExibida(null);
            setAnimar(true);
            tocarSom();
            return;
        }
        setCiclo(c => c + 1);   // vai para a meta agora e reinicia os 20 s
        if (aplicarRef.current) clearTimeout(aplicarRef.current);
        aplicarRef.current = setTimeout(() => {
            setMetaExibida(novaMeta);
            setEntradaMeta({ valor, chave: Date.now() });
            setAnimar(true);
            tocarSom();
        }, TRANSICAO_MS);
    }, [dados, tocarSom]);

    // Desliga a animação depois de ~2.6s.
    useEffect(() => {
        if (!animar) return;
        const t = setTimeout(() => setAnimar(false), 2600);
        return () => clearTimeout(t);
    }, [animar]);

    const buscar = useCallback(async () => {
        if (!token) { setErro('Link sem token. Use o endereço completo do painel.'); return; }
        try {
            // cache-bust (_=timestamp) + no-store: garante que a TV nunca segure
            // valor velho do cache do navegador — sempre relê o estado mais recente.
            const res = await fetch(`${FN_URL}?k=${encodeURIComponent(token)}&_=${Date.now()}`, { cache: 'no-store' });
            if (res.status === 403) { setErro('Acesso negado (token inválido).'); return; }
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const j = await res.json();
            setDados(j);
            setUltimaLeitura(new Date());
            setErro(null);
        } catch (e) {
            // Já houve leitura boa: mantém o último valor na tela (fail-soft) e não
            // assusta a parede por uma falha de rede passageira.
            //
            // NUNCA houve: aí o silêncio é o pior dos mundos — foi assim que esta
            // tela passou horas em "Carregando…" sem dizer o que estava errado,
            // enquanto o problema era uma URL montada com "undefined". Falhar
            // visível é melhor que falhar mudo.
            const msg = (e as Error)?.message || 'falha desconhecida';
            console.error('[PainelTV] falha ao ler o faturamento:', msg, '| URL:', FN_URL);
            setDados(prev => {
                if (!prev) setErro(`Não consegui ler o faturamento (${msg}).`);
                return prev;
            });
        }
    }, [token]);

    useEffect(() => {
        buscar();
        const id = setInterval(buscar, POLL_MS);
        return () => clearInterval(id);
    }, [buscar]);

    // Relógio leve só pra atualizar o "há X min" sem refazer fetch.
    useEffect(() => {
        const id = setInterval(() => setTick(t => t + 1), 30_000);
        return () => clearInterval(id);
    }, []);

    // Staleness: a TV usa a última coleta BEM-SUCEDIDA (sucessoEm). Desatualizado =
    // sem sucesso conhecido, OU última tentativa com erro, OU passou de STALE_MIN.
    // Painel congelado mostrando número velho como se fosse atual é pior que errado.
    const stale = (() => {
        void tick; // recomputa a cada 30s
        const okMs = dados?.sucessoEm ? new Date(dados.sucessoEm).getTime() : null;
        const ageMin = okMs != null ? Math.floor((Date.now() - okMs) / 60000) : null;
        const desatualizado = okMs == null || dados?.status === 'erro' || (ageMin != null && ageMin > STALE_MIN);
        const horaSucesso = okMs != null ? new Date(okMs).toLocaleTimeString('pt-BR') : '—';
        const textoIdade = ageMin == null ? 'sem coleta bem-sucedida'
            : ageMin <= 0 ? 'agora há pouco' : ageMin === 1 ? 'há 1 min' : `há ${ageMin} min`;
        return { desatualizado, ageMin, horaSucesso, textoIdade };
    })();

    const hoje = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' });

    return (
        <div className="relative isolate min-h-screen w-full bg-gradient-to-br from-[#0b3a5e] via-[#0d4f7a] to-[#10643f] text-white flex flex-col items-center justify-center p-10 select-none overflow-hidden">
            <style>{`
                @keyframes tv-money-up {
                    0%   { transform: translateY(0) scale(.5); opacity: 0; }
                    12%  { opacity: 1; }
                    100% { transform: translateY(-78vh) scale(1.2) rotate(10deg); opacity: 0; }
                }
                @keyframes tv-badge {
                    0%   { transform: translate(-50%, 24px) scale(.6); opacity: 0; }
                    18%  { transform: translate(-50%, 0) scale(1.12); opacity: 1; }
                    70%  { opacity: 1; }
                    100% { transform: translate(-50%, -70px) scale(1); opacity: 0; }
                }
                @keyframes tv-pop { 0% { transform: scale(1); } 35% { transform: scale(1.05); } 100% { transform: scale(1); } }
            `}</style>

            {/* ------------------------------------------------------------------
                MARCA D'ÁGUA — o símbolo da OmniCargo ao fundo.

                `-z-10` com `isolate` no container: o negativo pinta ACIMA do
                gradiente e ABAIXO do conteúdo, e o `isolate` é o que garante
                isso — sem ele, o z negativo fugiria para o stacking context da
                página e a logo sumiria atrás do próprio fundo.

                É só o SÍMBOLO, sem o letreiro: `logo-simbolo.png` foi
                recortado de `logo-full.png` — o `logo-icon.jpg` é o mesmo
                desenho, mas em JPG com fundo BRANCO, que sobre o gradiente
                escuro viraria um quadrado branco. O recorte preserva a
                transparência do PNG.

                `brightness-0 invert` transforma o símbolo (azul, cinza e
                laranja) em silhueta branca. Sobre o gradiente azul-escuro, as
                cores originais em baixa opacidade sumiriam ou sujariam o fundo;
                a silhueta lê como marca d'água e não briga com o número, que é
                o que a TV existe para mostrar.

                `w-[min(92vh,92vw)]`: o símbolo é quadrado e a TV é 16:9,
                então quem limita é a ALTURA — medir só por vw estouraria a
                tela. A 92vh ele quase encosta em cima e embaixo; passar de
                100vh faz o `overflow-hidden` do container cortar as bordas.

                Opacidade baixa e `pointer-events-none`: é fundo, não interface.
               ------------------------------------------------------------------ */}
            <img src="/logo-simbolo.png" alt=""
                aria-hidden="true"
                className="pointer-events-none select-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 -z-10 w-[min(92vh,92vw)] opacity-[0.07] brightness-0 invert" />

            {/* Animação "dinheiro entrando" — chuva de notas + badge +R$ */}
            {animar && (
                <div className="pointer-events-none absolute inset-0 overflow-hidden z-20">
                    {['8%', '23%', '39%', '57%', '73%', '90%'].map((left, i) => (
                        <span key={i} className="absolute text-6xl md:text-8xl" style={{ left, bottom: '10%', animation: `tv-money-up 2.4s ease-out ${i * 0.1}s forwards` }}>
                            {i % 2 === 0 ? '💵' : '💰'}
                        </span>
                    ))}
                    {/* Com a meta no ar, o "+R$" aparece DENTRO do painel da meta, colado
                        no "quanto falta" — aqui ficaria em cima dele. A chuva de notas fica. */}
                    {!mostrarMeta && (
                        <div className="absolute left-1/2 top-[30%] -translate-x-1/2 text-emerald-300 font-bold whitespace-nowrap drop-shadow-[0_0_25px_rgba(52,211,153,0.6)]"
                            style={{ fontSize: 'clamp(2rem, 6vw, 5rem)', animation: 'tv-badge 2.4s ease-out forwards' }}>
                            {delta != null ? `+ R$ ${formatCur(delta)}` : 'Novo CTe! 💰'}
                        </div>
                    )}
                </div>
            )}

            <div className="flex items-center gap-3 mb-10 opacity-80">
                <span className="text-2xl font-semibold tracking-tight">Omni<span className="text-emerald-300">Flow</span></span>
                <span className="text-lg font-medium text-white/60">· Faturamento {hoje}</span>
            </div>

            {/* Banner de DESATUALIZADO — precisa ser visto na parede. Só aparece quando há dado
                mas ele está velho/coleta falhando (não na tela de carregando/erro de token). */}
            {dados && stale.desatualizado && (
                <div className="absolute top-0 left-0 right-0 z-30 bg-red-600 text-white px-6 py-3 flex items-center justify-center gap-4 shadow-lg animate-pulse">
                    <span className="text-2xl md:text-3xl">⚠️</span>
                    <span className="text-lg md:text-2xl font-bold uppercase tracking-wide">
                        Painel desatualizado — última atualização {stale.textoIdade}
                        {dados.status === 'erro' ? ' · coleta falhando' : ''}
                    </span>
                </div>
            )}

            {erro ? (
                <div className="text-center">
                    <p className="text-3xl font-medium text-amber-200">{erro}</p>
                </div>
            ) : !dados ? (
                <p className="text-3xl font-medium text-white/60 animate-pulse">Carregando…</p>
            ) : (
                <>
                    {mostrarMeta && metaExibida ? (
                        <PainelMetaAnual meta={metaExibida} variante="tv" entrada={entradaMeta} />
                    ) : (
                    <>
                    <p className="text-xl md:text-2xl font-medium uppercase tracking-[0.2em] text-white/60 mb-4">Faturamento do mês</p>
                    <p className="font-semibold leading-none tracking-tight" style={{
                        fontSize: 'clamp(3rem, 12vw, 11rem)',
                        transition: 'text-shadow 0.8s ease',
                        textShadow: animar ? '0 0 55px rgba(52,211,153,0.85)' : '0 0 0 rgba(0,0,0,0)',
                        animation: animar ? 'tv-pop 0.6s ease-out' : 'none',
                    }}>
                        <span className="text-white/60 align-top" style={{ fontSize: '0.4em' }}>R$ </span>
                        {dados.total != null ? formatCur(dados.total) : '—'}
                    </p>

                    {/* Destaque secundário: CTe que ainda não virou faturamento (pendente,
                        rejeitado ou não transmitido). Na tela chama "Em Emissão", que é como
                        a operação fala; o campo continua `valorTravado` porque é o nome no
                        banco e na Edge Function — renomear os dois por causa do rótulo seria
                        migração, não ajuste de texto. */}
                    {dados.valorTravado != null && dados.valorTravado > 0 && (
                        <p className="mt-8 text-2xl md:text-3xl font-medium text-amber-300/90 flex items-center gap-3">
                            <span className="inline-block w-2.5 h-2.5 rounded-full bg-amber-400" />
                            R$ {formatCur(dados.valorTravado)} <span className="text-white/50">Em Emissão</span>
                            {dados.pendencias && dados.pendencias.length > 0 && (
                                <span className="text-white/40 text-lg md:text-xl">· {dados.pendencias.length} CTe(s) pendente(s)</span>
                            )}
                        </p>
                    )}
                    {/* ------------------------------------------------------------------
                        GRÁFICO DA SEMANA — domingo a sábado, faixa horizontal.

                        Fica ABAIXO do bloco de status de propósito: o número do
                        mês é o que se lê do fundo da sala e não pode encolher.
                        O gráfico é a segunda leitura, de quem se aproxima.

                        Sem lib de gráfico: são sete divs com `height` em
                        porcentagem. Uma dependência nova para desenhar retângulo
                        custaria bundle e manutenção pelo mesmo resultado.

                        A ESCALA é relativa à MAIOR barra da semana (= 100% da
                        altura), não a um teto fixo: assim a forma da semana
                        aparece igual numa semana de R$ 50 mil e numa de R$ 500 mil.
                        Semana inteira zerada -> todas vazias, sem divisão por zero.
                       ------------------------------------------------------------------ */}
                    {(() => {
                        const semana = normalizarSemana(dados.semana);
                        if (!semana) return null;   // ausente, vazia ou torta -> painel sem gráfico
                        // reduce em vez de Math.max(...spread): 7 itens não estouram a
                        // pilha, mas o spread é o tipo de coisa que quebra quando a
                        // lista cresce e ninguém lembra do porquê.
                        const maxValor = semana.reduce((m, d) => (d.valor > m ? d.valor : m), 0);
                        return (
                            <div className="mt-14 w-[70vw] max-w-[1600px]">
                                <div className="flex items-baseline justify-between mb-2">
                                    <p className="text-sm md:text-base font-medium uppercase tracking-[0.2em] text-white/40">
                                        Esta semana
                                    </p>
                                    <p className="text-sm md:text-base font-medium text-white/40">
                                        R$ {formatCur(semana.reduce((a, d) => a + d.valor, 0))}
                                    </p>
                                </div>
                                <div className="flex items-end justify-between gap-[1.2vw] h-[18vh]">
                                    {semana.map((d, i) => {
                                        // Piso de 2% para o dia que faturou pouco não virar uma
                                        // linha invisível: a barra existindo comunica "houve CTe".
                                        const pct = maxValor > 0 && d.valor > 0
                                            ? Math.max(2, (d.valor / maxValor) * 100)
                                            : 0;
                                        return (
                                            <div key={d.dia} className="flex-1 h-full flex flex-col justify-end items-center gap-[0.6vh]">
                                                {/* valor acima da barra; dia sem faturamento não escreve nada */}
                                                <span className={`font-semibold leading-none whitespace-nowrap ${d.hoje ? 'text-emerald-200' : 'text-white/55'}`}
                                                    style={{ fontSize: 'clamp(0.6rem, 1.15vw, 1.35rem)' }}>
                                                    {d.valor > 0 ? formatCompacto(d.valor) : ''}
                                                </span>
                                                {/* a barra */}
                                                <div className="w-full flex-1 flex flex-col justify-end">
                                                    <div
                                                        className={
                                                            d.futuro
                                                                ? 'w-full rounded-t-md border border-dashed border-white/15'
                                                                : d.hoje
                                                                    ? 'w-full rounded-t-md bg-emerald-300 shadow-[0_0_25px_rgba(52,211,153,0.55)]'
                                                                    : d.valor > 0
                                                                        ? 'w-full rounded-t-md bg-emerald-400/55'
                                                                        : 'w-full rounded-t-md bg-white/10'
                                                        }
                                                        style={{
                                                            // Futuro e dia vazio ficam com um toco de 4% só para a
                                                            // coluna existir visualmente — a semana tem sempre 7.
                                                            height: d.futuro || d.valor === 0 ? '4%' : `${pct}%`,
                                                            transition: 'height 0.8s ease',
                                                        }}
                                                    />
                                                </div>
                                                {/* rótulo do dia */}
                                                <span className={`leading-none whitespace-nowrap ${d.hoje ? 'text-emerald-200 font-bold' : 'text-white/45 font-medium'}`}
                                                    style={{ fontSize: 'clamp(0.65rem, 1.25vw, 1.5rem)' }}>
                                                    {DIAS_SEMANA[i]} {diaDoMes(d.dia)}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })()}
                    </>
                    )}

                    {/* Qual das duas telas está no ar — pontinhos discretos no topo. */}
                    {temMeta && (
                        <div className="absolute top-6 right-8 flex items-center gap-2 text-white/40 text-sm md:text-base font-medium">
                            <span className={!vistaMeta ? 'text-white/80' : undefined}>Mês</span>
                            <span className={`w-2 h-2 rounded-full ${!vistaMeta ? 'bg-emerald-300' : 'bg-white/25'}`} />
                            <span className={`w-2 h-2 rounded-full ${vistaMeta ? 'bg-amber-300' : 'bg-white/25'}`} />
                            <span className={vistaMeta ? 'text-white/80' : undefined}>Meta</span>
                        </div>
                    )}

                    {/* ------------------------------------------------------------------
                        RODAPÉ — o que é serviço, não manchete.

                        A hora da coleta e a contagem de CTes saíram do centro e vieram
                        para cá juntas: quem olha da parede quer o número do mês e a
                        forma da semana; a hora da última coleta só importa quando se
                        desconfia do número, e aí se chega perto.

                        A BOLINHA FICA. Ela é o sinal de vida do painel — verde pulsando
                        = coletando; vermelha = parado. Foi o que denunciou o cookie
                        expirado da outra vez, e some junto com o texto se alguém
                        resolver "limpar" mais.

                        Desatualizado continua GRITANDO: o texto fica vermelho aqui, e o
                        banner vermelho do topo (que não mudou) é quem avisa de longe.
                       ------------------------------------------------------------------ */}
                    <div className="absolute bottom-6 right-8 max-w-[62vw] flex flex-wrap items-center justify-end gap-x-2.5 gap-y-1 text-right text-white/40 text-sm md:text-base font-medium">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${stale.desatualizado ? 'bg-red-400' : 'bg-emerald-400 animate-pulse'}`} />
                        <span className={stale.desatualizado ? 'text-red-300' : undefined}>
                            {stale.desatualizado
                                ? `desatualizado — última coleta OK ${stale.horaSucesso} (${stale.textoIdade})`
                                : `atualizado ${stale.horaSucesso} (${stale.textoIdade})`}
                        </span>
                        {ultimaLeitura && (
                            <span className="hidden md:inline text-white/30">· tela {ultimaLeitura.toLocaleTimeString('pt-BR')}</span>
                        )}
                        {dados.ctes != null && (
                            <span className="text-white/30">· {dados.ctes.toLocaleString('pt-BR')} CTes no mês</span>
                        )}
                    </div>
                </>
            )}

            {/* Canto inferior esquerdo: som (nasce conforme SOM_PADRAO_LIGADO).
                Ligado e bloqueado pelo navegador: o toque que chega aqui já libera o
                áudio (listener global), então esse clique NÃO desliga — senão o
                primeiro toque, feito para liberar, desligaria o som. LIGAR é sempre
                permitido: o próprio clique é o gesto que libera. */}
            <div className="absolute bottom-6 left-8">
                <button
                    onClick={() => { if (!(somLigado && somBloqueado)) setSomLigado(s => !s); }}
                    className={`flex items-center gap-2 text-base md:text-lg font-medium transition-colors ${somLigado && somBloqueado ? 'text-amber-200/80' : 'text-white/40 hover:text-white/80'}`}
                >
                    <span className={`w-2.5 h-2.5 rounded-full ${!somLigado ? 'bg-white/30' : somBloqueado ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`} />
                    {!somLigado ? 'Som: off' : somBloqueado ? 'Som: toque na tela para liberar' : 'Som: on'}
                </button>
            </div>
        </div>
    );
};

export default PainelTV;
