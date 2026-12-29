// ============================================================================
// CALCULADORA DE ARMAZENAGEM E REENTREGA — a conta e as regras puras (v2).
//
// Sem React nem banco: roda no node (utils/armazenagem.test.mjs). O acesso ao
// banco mora em services/armazenagem.ts; a tela em components/.
//
// Toda a conta é em CENTAVOS INTEIROS e as frações em pontos-base. O grossup é
// a divisão EXATA
//   1 / (1 − margem − imposto)      (padrão: 1 / 0,6375 = 80/51)
// e nunca o 1,56863 arredondado.
//
//   paletes      informado, ou teto(m³ ÷ 1,90) se só vier m³
//   descarga     paletes × 15            carga  paletes × 15
//   armazenagem  paletes × dias × 4
//   custo        retorno + reentrega + descarga + armazenagem + carga
//   preço        custo × grossup (2 casas)
//   Tabela 1     cada linha = custo da linha × grossup (2 casas); a diferença
//                de centavos para o preço entra na ÚLTIMA linha (Carga)
//   Tabela 2     margem = arredonda(preço × margem); imposto = preço − custo −
//                margem (fecha sempre no preço). Aberto: ICMS e PIS =
//                arredonda(preço × alíquota); COFINS = imposto − ICMS − PIS
//                (a última absorve o centavo, como a Carga na Tabela 1)
//   sugestão     teto(preço ÷ 50) × 50
//
// SÓ MASTER: custo, "a pagar" e Tabela 2. Para o operador a tela pede o
// cálculo SEM eles (incluirControle: false) e a vista de uma cotação salva
// (vistaDoResultado) os retira antes de chegar no componente.
// ============================================================================

/**
 * Parâmetros da conta, num lugar só. Editável pelo master fica para depois
 * (o formato já serve para o system_config sobrepor). A margem é só o PADRÃO:
 * a tela deixa qualquer um mudar e grava a usada.
 */
export const PARAMETROS_ARMAZENAGEM = {
    /** R$ por palete, na descarga. */
    manuseioDescargaPorPalete: 15,
    /** R$ por palete, na carga. */
    manuseioCargaPorPalete: 15,
    /** R$ por palete por dia. */
    armazenagemPorPaleteDia: 4,
    /** Margem PADRÃO sobre o preço final (fração). */
    margem: 0.15,
    /** Impostos sobre o preço final (frações). Total = 21,25%. */
    impostos: { icms: 0.12, pis: 0.0165, cofins: 0.076 },
    /** m³ que cabem num palete. */
    m3PorPalete: 1.9,
    /** O envio redondo sugerido sobe para o próximo múltiplo disto (R$). */
    multiploEnvio: 50,
} as const;

export interface ImpostosArmazenagem { icms: number; pis: number; cofins: number }

export interface ParametrosArmazenagem {
    manuseioDescargaPorPalete: number;
    manuseioCargaPorPalete: number;
    armazenagemPorPaleteDia: number;
    margem: number;
    impostos: ImpostosArmazenagem;
    m3PorPalete: number;
    multiploEnvio: number;
}

/** Versão da fórmula gravada junto com a cotação. */
export const VERSAO_CALCULO_ARMAZENAGEM = 'armazenagem-v2';

/** Identificação: aparece na tela e na cópia, NÃO entra no cálculo. */
export interface IdentificacaoArmazenagem {
    cliente: string;
    rota: string;
    dt: string;
    ro: string;
    nf: string;
    motorista: string;
    placa: string;
}

/** Entrada numérica. null = não informado. */
export interface EntradaArmazenagem {
    paletes: number | null;
    m3: number | null;
    freteRetorno: number | null;
    freteReentrega: number | null;
    dias: number | null;
}

export type IdLinha = 'retorno' | 'reentrega' | 'descarga' | 'armazenagem' | 'carga';

export interface LinhaCliente {
    id: IdLinha;
    rotulo: string;
    /** Custo da linha ("a pagar", R$). Só existe para master. */
    custo?: number;
    /** Preço ao cliente da linha ("a cobrar", R$, 2 casas), já com o acerto na Carga. */
    valor: number;
}

export interface ControleInterno {
    custoTotal: number;
    margemPercent: number;
    margem: number;
    impostoPercent: number;
    imposto: number;
    impostos: { id: keyof ImpostosArmazenagem; rotulo: string; percent: number; valor: number }[];
    precoFinal: number;
}

export interface CalculoArmazenagem {
    paletes: number;
    dias: number;
    margemPercent: number;
    /** Tabela 1 — na ordem da tela. */
    linhas: LinhaCliente[];
    precoFinal: number;
    sugestaoEnvio: number;
    /** O que foi assumido (dado ausente, conversão etc.). */
    assumido: string[];
    /** Tabela 2 — só existe se pedida (só master). */
    controle: ControleInterno | null;
}

export type ResultadoArmazenagem =
    | { ok: false; faltando: 'volume' | 'margem'; mensagem: string }
    | ({ ok: true } & CalculoArmazenagem);

// ---- centavos ---------------------------------------------------------------

const BP = 10000; // frações em pontos-base: 0,15 = 1500, 0,2125 = 2125
const emBp = (f: number) => Math.round(f * BP);
const paraCentavos = (reais: number) => Math.round(reais * 100);
const paraReais = (centavos: number) => centavos / 100;

/** Centavos × grossup exato, arredondado a centavo. */
const comGrossup = (centavos: number, denBp: number) => Math.round((centavos * BP) / denBp);

/** Número finito e ≥ 0; senão null (vazio, NaN, negativo). */
const valido = (v: number | null | undefined): number | null =>
    v === null || v === undefined || !Number.isFinite(v) || v < 0 ? null : v;

export const ROTULO_IMPOSTO: Record<keyof ImpostosArmazenagem, string> = { icms: 'ICMS', pis: 'PIS', cofins: 'COFINS' };
const ORDEM_IMPOSTOS: (keyof ImpostosArmazenagem)[] = ['icms', 'pis', 'cofins'];

/** Imposto total (fração), somado em pontos-base: 12 + 1,65 + 7,60 = 21,25 exatos. */
export const impostoTotal = (imp: ImpostosArmazenagem): number =>
    ORDEM_IMPOSTOS.reduce((s, k) => s + emBp(imp[k]), 0) / BP;

/** "15" → 15; fração exibida com até 2 casas, sem ruído de float. */
const fracaoParaPercent = (f: number) => Math.round(f * BP) / 100;

/**
 * Paletes a partir de m³: teto(m³ ÷ 1,90), sem ruído de float.
 * (5,7 ÷ 1,9 em float dá 3,0000000000000004 e o teto viraria 4.) Por isso a
 * divisão é feita em milésimos inteiros.
 */
export const paletesPorM3 = (m3: number, m3PorPalete: number = PARAMETROS_ARMAZENAGEM.m3PorPalete): number =>
    Math.ceil(Math.round(m3 * 1000) / Math.round(m3PorPalete * 1000));

/**
 * Lê número digitado em pt-BR: "1.234,56", "1234,56", "1234.56", "R$ 90".
 * Vazio ou inválido = null.
 */
export const lerNumeroBR = (texto: string): number | null => {
    const t = texto.replace(/R\$|%|\s/g, '');
    if (!t) return null;
    // Com vírgula, ela é o decimal e o ponto é milhar. Sem vírgula, ponto seguido
    // de grupos de 3 dígitos é milhar ("1.200" = 1200, como se digita valor em
    // R$); qualquer outro ponto é decimal ("5.7" = 5,7). A tela mostra o lido.
    const normal = t.includes(',')
        ? t.replace(/\./g, '').replace(',', '.')
        : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t;
    if (!/^-?\d*\.?\d+$/.test(normal)) return null;
    const n = Number(normal);
    return Number.isFinite(n) ? n : null;
};

/** Número de volta para o campo da tela ("1234,5"), para reabrir e editar. */
export const numeroParaCampo = (v: number | null | undefined): string =>
    v === null || v === undefined ? '' : String(v).replace('.', ',');

const fmtNum = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });

/** "R$ 1.234,56", sem espaço especial: serve para tela e para a cópia. */
export const formatarBRL = (v: number): string => {
    const c = Math.round(Math.abs(v) * 100);
    const inteiro = Math.floor(c / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${v < 0 ? '-' : ''}R$ ${inteiro},${(c % 100).toString().padStart(2, '0')}`;
};

/** "21,25%" */
export const formatarPercent = (p: number): string =>
    `${p.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}%`;

export interface OpcoesCalculo {
    /** Só master: devolve custo por linha e a Tabela 2. Operador: false. */
    incluirControle: boolean;
    /** Margem usada, em % (15 = 15%). Ausente = padrão dos parâmetros. */
    margemPercent?: number | null;
    parametros?: ParametrosArmazenagem;
}

export const calcularArmazenagem = (e: EntradaArmazenagem, opcoes: OpcoesCalculo): ResultadoArmazenagem => {
    const p = opcoes.parametros ?? PARAMETROS_ARMAZENAGEM;
    const assumido: string[] = [];

    // Margem: a editada, se veio; senão o padrão.
    const margemFracao = opcoes.margemPercent === null || opcoes.margemPercent === undefined
        ? p.margem : opcoes.margemPercent / 100;
    const margemBp = emBp(margemFracao);
    const impostoBp = emBp(impostoTotal(p.impostos));
    const denBp = BP - margemBp - impostoBp;
    if (!Number.isFinite(margemFracao) || margemBp < 0 || denBp <= 0) {
        return {
            ok: false, faltando: 'margem',
            mensagem: `Margem inválida: precisa ser 0% ou mais e, somada aos impostos (${formatarPercent(impostoBp / 100)}), ficar abaixo de 100%.`,
        };
    }

    // 1. Volume: paletes informados vencem; só m³ → teto(m³ ÷ 1,90).
    const paletesInf = valido(e.paletes);
    const m3Inf = valido(e.m3);
    let paletes: number;
    if (paletesInf !== null && paletesInf > 0) {
        paletes = Math.ceil(paletesInf);
        if (paletes !== paletesInf) assumido.push(`Paletes fracionados (${fmtNum(paletesInf)}) arredondados para cima: ${paletes}.`);
        if (m3Inf !== null && m3Inf > 0) assumido.push(`Paletes e m³ informados: usados os ${paletes} paletes; o m³ (${fmtNum(m3Inf)}) foi ignorado.`);
    } else if (m3Inf !== null && m3Inf > 0) {
        paletes = paletesPorM3(m3Inf, p.m3PorPalete);
        assumido.push(`Paletes calculados pelo m³: ${fmtNum(m3Inf)} m³ ÷ ${fmtNum(p.m3PorPalete)} = ${paletes} palete${paletes === 1 ? '' : 's'} (arredondado para cima).`);
    } else {
        return { ok: false, faltando: 'volume', mensagem: 'Informe a quantidade de paletes ou o volume em m³ para calcular.' };
    }

    // Fretes e dias ausentes viram 0, e ficam sinalizados.
    const retorno = valido(e.freteRetorno);
    if (retorno === null) assumido.push('Frete retorno OPL não informado: considerado R$ 0,00.');
    const reentrega = valido(e.freteReentrega);
    if (reentrega === null) assumido.push('Frete reentrega não informado: considerado R$ 0,00.');
    let dias = valido(e.dias);
    if (dias === null) {
        assumido.push('Dias de armazenagem não informados: considerado 0 (sem armazenagem).');
        dias = 0;
    } else if (!Number.isInteger(dias)) {
        const inteiro = Math.ceil(dias);
        assumido.push(`Dias fracionados (${fmtNum(dias)}) arredondados para cima: ${inteiro}.`);
        dias = inteiro;
    }
    if (margemBp !== emBp(p.margem)) {
        assumido.push(`Margem alterada: ${formatarPercent(margemBp / 100)} (padrão ${formatarPercent(fracaoParaPercent(p.margem))}).`);
    }

    // 2–4. Custos, em centavos.
    const custo: Record<IdLinha, number> = {
        retorno: paraCentavos(retorno ?? 0),
        reentrega: paraCentavos(reentrega ?? 0),
        descarga: paraCentavos(paletes * p.manuseioDescargaPorPalete),
        armazenagem: paraCentavos(paletes * dias * p.armazenagemPorPaleteDia),
        carga: paraCentavos(paletes * p.manuseioCargaPorPalete),
    };
    const ordem: IdLinha[] = ['retorno', 'reentrega', 'descarga', 'armazenagem', 'carga'];
    const custoTotal = ordem.reduce((s, id) => s + custo[id], 0);

    // 5–6. Grossup exato.
    const preco = comGrossup(custoTotal, denBp);

    // 7. Linhas com grossup; a última (Carga) fecha o centavo.
    const valor = {} as Record<IdLinha, number>;
    let acumulado = 0;
    for (const id of ordem.slice(0, -1)) { valor[id] = comGrossup(custo[id], denBp); acumulado += valor[id]; }
    valor.carga = preco - acumulado;

    const pl = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
    const rotulos: Record<IdLinha, string> = {
        retorno: 'Frete retorno',
        reentrega: 'Frete reentrega',
        descarga: `Descarga (${pl(paletes, 'palete', 'paletes')})`,
        armazenagem: `Armazenagem (${pl(dias, 'dia', 'dias')})`,
        carga: `Carga (${pl(paletes, 'palete', 'paletes')})`,
    };

    // Tabela 2 (só master): margem limpa; o imposto absorve o centavo; aberto,
    // a COFINS (última) absorve o centavo dos impostos.
    let controle: ControleInterno | null = null;
    if (opcoes.incluirControle) {
        const margem = Math.round((preco * margemBp) / BP);
        const imposto = preco - custoTotal - margem;
        let somaImp = 0;
        const impostos = ORDEM_IMPOSTOS.map((k, i) => {
            const v = i < ORDEM_IMPOSTOS.length - 1 ? Math.round((preco * emBp(p.impostos[k])) / BP) : imposto - somaImp;
            somaImp += v;
            return { id: k, rotulo: ROTULO_IMPOSTO[k], percent: fracaoParaPercent(p.impostos[k]), valor: paraReais(v) };
        });
        controle = {
            custoTotal: paraReais(custoTotal),
            margemPercent: margemBp / 100,
            margem: paraReais(margem),
            impostoPercent: impostoBp / 100,
            imposto: paraReais(imposto),
            impostos,
            precoFinal: paraReais(preco),
        };
    }

    const multiplo = paraCentavos(p.multiploEnvio);
    return {
        ok: true,
        paletes,
        dias,
        margemPercent: margemBp / 100,
        linhas: ordem.map(id => ({
            id, rotulo: rotulos[id], valor: paraReais(valor[id]),
            ...(opcoes.incluirControle ? { custo: paraReais(custo[id]) } : {}),
        })),
        precoFinal: paraReais(preco),
        sugestaoEnvio: paraReais(Math.ceil(preco / multiplo) * multiplo),
        assumido,
        controle,
    };
};

/**
 * O que a tela mostra de um cálculo (novo ou salvo): para o operador, tira o
 * custo das linhas e a Tabela 2 — eles nem chegam no componente.
 */
export const vistaDoResultado = (c: CalculoArmazenagem, ehMaster: boolean): CalculoArmazenagem =>
    ehMaster ? c : { ...c, linhas: c.linhas.map(({ custo: _custo, ...l }) => l), controle: null };

// ---- copiar texto -----------------------------------------------------------

/**
 * Texto para o cliente: cabeçalho, cliente, rota, DT/NF, as linhas do A COBRAR
 * e o total. NUNCA a Tabela 2 nem o custo: só lê `linhas[].valor` e o preço.
 */
export const textoCopiaArmazenagem = (
    ident: IdentificacaoArmazenagem,
    c: Pick<CalculoArmazenagem, 'linhas' | 'precoFinal'>,
    numero?: string | null,
): string => {
    const linhas: string[] = [`Segue cotação de armazenagem e reentrega${numero ? ` (${numero})` : ''}:`, ''];
    if (ident.cliente.trim()) linhas.push(`Cliente: ${ident.cliente.trim()}`);
    if (ident.rota.trim()) linhas.push(`Rota: ${ident.rota.trim()}`);
    const docs = [ident.dt.trim() && `DT: ${ident.dt.trim()}`, ident.nf.trim() && `NF: ${ident.nf.trim()}`].filter(Boolean);
    if (docs.length) linhas.push(docs.join(' | '));
    if (linhas.length > 2) linhas.push('');
    linhas.push('Composição do valor:');
    for (const l of c.linhas) linhas.push(`• ${l.rotulo}: ${formatarBRL(l.valor)}`);
    linhas.push(`• Total: ${formatarBRL(c.precoFinal)}`);
    return linhas.join('\n');
};

// ---- cotação salva ----------------------------------------------------------

/** Linha da tabela armazenagem_cotacao, no formato da tela. */
export interface CotacaoArmazenagem {
    id: string;
    numero: string;
    ident: IdentificacaoArmazenagem;
    entrada: EntradaArmazenagem;
    margemPercent: number;
    impostoPercent: number;
    parametros: ParametrosArmazenagem & { versao: string };
    /** Congelado: é o que a tela mostra ao reabrir, sem recalcular. */
    resultado: CalculoArmazenagem;
    versaoCalculo: string;
    paletes: number;
    custoTotal: number;
    precoFinal: number;
    sugestaoEnvio: number;
    criadoPor: string | null;
    criadoPorNome: string | null;
    criadoEm: string;
    atualizadoPor: string | null;
    atualizadoPorNome: string | null;
    atualizadoEm: string;
    versao: number;
}

/**
 * O registro a gravar: entradas como digitadas, fotografia dos parâmetros,
 * resultado COMPLETO (com custo e Tabela 2, calculado com incluirControle:
 * true) e os campos denormalizados. Número, autoria e datas: o banco põe.
 */
export const montarRegistroArmazenagem = (
    ident: IdentificacaoArmazenagem,
    entrada: EntradaArmazenagem,
    calculo: CalculoArmazenagem,
    parametros: ParametrosArmazenagem = PARAMETROS_ARMAZENAGEM,
) => {
    if (!calculo.controle || calculo.linhas.some(l => l.custo === undefined)) {
        throw new Error('montarRegistroArmazenagem: o cálculo gravado precisa ser o completo (incluirControle: true).');
    }
    const t = (s: string) => s.trim() || null;
    return {
        cliente: t(ident.cliente), rota: t(ident.rota), dt: t(ident.dt), ro: t(ident.ro),
        nf: t(ident.nf), motorista: t(ident.motorista), placa: t(ident.placa),
        paletes_informados: valido(entrada.paletes),
        m3_informado: valido(entrada.m3),
        frete_retorno: valido(entrada.freteRetorno),
        frete_reentrega: valido(entrada.freteReentrega),
        dias: valido(entrada.dias),
        margem_percent: calculo.margemPercent,
        imposto_percent: calculo.controle.impostoPercent,
        parametros: { ...parametros, margem: calculo.margemPercent / 100, versao: VERSAO_CALCULO_ARMAZENAGEM },
        resultado: calculo,
        versao_calculo: VERSAO_CALCULO_ARMAZENAGEM,
        paletes: calculo.paletes,
        custo_total: calculo.controle.custoTotal,
        preco_final: calculo.precoFinal,
        sugestao_envio: calculo.sugestaoEnvio,
    };
};

const numOuNull = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));
const txt = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

/** Linha do banco → formato da tela. */
export const lerRegistroArmazenagem = (r: Record<string, unknown>): CotacaoArmazenagem => ({
    id: String(r.id),
    numero: String(r.numero),
    ident: {
        cliente: txt(r.cliente), rota: txt(r.rota), dt: txt(r.dt), ro: txt(r.ro),
        nf: txt(r.nf), motorista: txt(r.motorista), placa: txt(r.placa),
    },
    entrada: {
        paletes: numOuNull(r.paletes_informados), m3: numOuNull(r.m3_informado),
        freteRetorno: numOuNull(r.frete_retorno), freteReentrega: numOuNull(r.frete_reentrega), dias: numOuNull(r.dias),
    },
    margemPercent: Number(r.margem_percent),
    impostoPercent: Number(r.imposto_percent),
    parametros: r.parametros as CotacaoArmazenagem['parametros'],
    resultado: r.resultado as CalculoArmazenagem,
    versaoCalculo: txt(r.versao_calculo),
    paletes: Number(r.paletes),
    custoTotal: Number(r.custo_total),
    precoFinal: Number(r.preco_final),
    sugestaoEnvio: Number(r.sugestao_envio),
    criadoPor: (r.criado_por as string | null) ?? null,
    criadoPorNome: (r.criado_por_nome as string | null) ?? null,
    criadoEm: txt(r.criado_em),
    atualizadoPor: (r.atualizado_por as string | null) ?? null,
    atualizadoPorNome: (r.atualizado_por_nome as string | null) ?? null,
    atualizadoEm: txt(r.atualizado_em),
    versao: Number(r.versao),
});

/** "editado por X" só quando quem editou por último não é quem criou. */
export const editadoPorOutro = (c: Pick<CotacaoArmazenagem, 'criadoPor' | 'atualizadoPor' | 'atualizadoPorNome'>): string | null =>
    c.atualizadoPor && c.atualizadoPor !== c.criadoPor ? (c.atualizadoPorNome || 'outro usuário') : null;

/** Busca no navegador: número, cliente, rota, DT, RO, NF, motorista e placa. */
export const filtrarCotacoesArmazenagem = <T extends Pick<CotacaoArmazenagem, 'numero' | 'ident'>>(lista: T[], busca: string): T[] => {
    const normal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
    const q = normal(busca);
    if (!q) return lista;
    return lista.filter(c => [c.numero, c.ident.cliente, c.ident.rota, c.ident.dt, c.ident.ro, c.ident.nf, c.ident.motorista, c.ident.placa]
        .some(v => normal(v || '').includes(q)));
};

/** Anti-duplicata: mesma cotação recém-gravada pelo mesmo autor (mesmo critério do frete). */
export const JANELA_DUPLICATA_MS = 15000;
export const ehDuplicataRecente = (
    novo: { preco_final: number; paletes: number; cliente: string | null; rota: string | null; dt: string | null },
    existente: { preco_final: number | string; paletes: number | string; cliente: string | null; rota: string | null; dt: string | null },
): boolean =>
    Math.round(Number(existente.preco_final) * 100) === Math.round(novo.preco_final * 100)
    && Number(existente.paletes) === novo.paletes
    && (existente.cliente ?? null) === novo.cliente
    && (existente.rota ?? null) === novo.rota
    && (existente.dt ?? null) === novo.dt;
