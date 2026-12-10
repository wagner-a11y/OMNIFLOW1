// Reserva atômica de envio: a Edge NUNCA é chamada duas vezes para a mesma
// carga e destino. Porta em memória faz o papel do banco (o UPDATE condicional
// do Postgres é atômico; aqui, o JS é single-thread entre os awaits).
import { enviarComReserva, falhaLimpa, lancarPendentes } from './envioReserva.ts';

let ok = 0, falhas = 0;
const eq = (nome, achado, esperado) => {
    const a = JSON.stringify(achado), e = JSON.stringify(esperado);
    if (a === e) { ok++; } else { falhas++; console.error(`FALHOU: ${nome}\n  esperado: ${e}\n  achado:   ${a}`); }
};
const pausa = (ms) => new Promise(r => setTimeout(r, ms));

/** Banco em memória com a MESMA regra do reservar_envio/liberar_envio. */
function bancoFalso() {
    const linhas = new Map();
    const agora = () => Date.now();
    const l = (id) => { if (!linhas.has(id)) linhas.set(id, { pipefy: {}, ramper: {} }); return linhas.get(id); };
    const porta = {
        concluirFalha: null,
        async reservar(id, d) {
            await pausa(1);
            const x = l(id)[d];
            if (x.enviadoEm) return 'ja_enviado';
            // Pipefy expira em 5 min; Ramper NÃO expira (só o master libera).
            if (x.reservadoEm && (d === 'ramper' || agora() - x.reservadoEm < 5 * 60 * 1000)) return 'em_andamento';
            x.reservadoEm = agora();
            return 'reservado';
        },
        async liberar(id, d) { const x = l(id)[d]; if (x.enviadoEm || !x.reservadoEm) return false; x.reservadoEm = null; return true; },
        async concluir(id, d, campos) {
            if (porta.concluirFalha) return porta.concluirFalha;
            const x = l(id)[d]; x.enviadoEm = agora(); x.campos = campos; x.reservadoEm = null; return null;
        },
        eventos: [],
        async registrarEvento(id, d, ref) { porta.eventos.push([id, d, ref]); },
    };
    return { porta, linha: l };
}

// ---------- 1. dois envios SIMULTÂNEOS da mesma carga: um só chama a Edge ----------
{
    const { porta } = bancoFalso();
    let chamadas = 0;
    const edge = async () => { chamadas++; await pausa(20); return { ok: true, campos: { pipefy_card_id: 'C1' } }; };
    const [a, b] = await Promise.all([
        enviarComReserva('X', 'pipefy', edge, porta),
        enviarComReserva('X', 'pipefy', edge, porta),
    ]);
    eq('simultâneos: Edge chamada 1 vez', chamadas, 1);
    eq('simultâneos: um ok, outro em andamento', [!!a.ok || !!b.ok, !!a.emAndamento || !!b.emAndamento], [true, true]);
    // 2. Reenviar depois: bloqueado como "já enviado", sem chamar a Edge.
    const c = await enviarComReserva('X', 'pipefy', edge, porta);
    eq('reenvio de carga enviada: jaEnviado e Edge não chamada', [c.jaEnviado, chamadas], [true, 1]);
    eq('evento de envio registrado uma vez', porta.eventos, [['X', 'pipefy', 'C1']]);
}

// ---------- 3. dez cliques simultâneos ----------
{
    const { porta } = bancoFalso();
    let chamadas = 0;
    const edge = async () => { chamadas++; await pausa(5); return { ok: true, campos: {} }; };
    await Promise.all(Array.from({ length: 10 }, () => enviarComReserva('Y', 'ramper', edge, porta)));
    eq('10 cliques simultâneos: 1 chamada', chamadas, 1);
}

// ---------- 4. erro LIMPO solta a reserva: reenvio imediato ----------
{
    const { porta, linha } = bancoFalso();
    let chamadas = 0;
    const r1 = await enviarComReserva('Z', 'pipefy', async () => { chamadas++; return { ok: false, erro: 'Campos obrigatórios ausentes', limpo: true }; }, porta);
    eq('limpo: erro e reserva solta', [typeof r1.erro, linha('Z').pipefy.reservadoEm], ['string', null]);
    const r2 = await enviarComReserva('Z', 'pipefy', async () => { chamadas++; return { ok: true, campos: {} }; }, porta);
    eq('limpo: reenvio imediato funciona', [r2.ok, chamadas], [true, 2]);
}

// ---------- 5. erro AMBÍGUO mantém a reserva ----------
{
    const { porta, linha } = bancoFalso();
    let chamadas = 0;
    const r1 = await enviarComReserva('W', 'pipefy', async () => { chamadas++; return { ok: false, erro: '502 timeout', limpo: false }; }, porta);
    const r2 = await enviarComReserva('W', 'pipefy', async () => { chamadas++; return { ok: true, campos: {} }; }, porta);
    eq('ambíguo: segunda tentativa bloqueada, Edge 1 vez', [!!r1.erro, !!r2.emAndamento, chamadas], [true, true, 1]);
    // Expirou (6 min): libera para nova tentativa.
    linha('W').pipefy.reservadoEm = Date.now() - 6 * 60 * 1000;
    const r3 = await enviarComReserva('W', 'pipefy', async () => { chamadas++; return { ok: true, campos: {} }; }, porta);
    eq('ambíguo: depois de 5 min pode reenviar', [r3.ok, chamadas], [true, 2]);
    // Exceção (sem resposta) também é ambígua.
    const r4 = await enviarComReserva('V', 'ramper', async () => { throw new Error('network'); }, porta);
    eq('exceção: mantém reserva', [!!r4.erro, !!linha('V').ramper.reservadoEm], [true, true]);
}

// ---------- 5b. RAMPER ambíguo: NÃO expira; só o master libera ----------
{
    const { porta, linha } = bancoFalso();
    let chamadas = 0;
    const r1 = await enviarComReserva('R', 'ramper', async () => { chamadas++; return { ok: false, erro: 'fetch failed', limpo: false }; }, porta);
    eq('Ramper ambíguo: mensagem manda o master conferir', /TRAVADO até o master/.test(r1.erro ?? ''), true);
    linha('R').ramper.reservadoEm = Date.now() - 6 * 60 * 1000;   // passou de 5 min
    const r2 = await enviarComReserva('R', 'ramper', async () => { chamadas++; return { ok: true, campos: {} }; }, porta);
    eq('Ramper ambíguo depois de 6 min: continua travado, Edge 1 vez', [!!r2.emAndamento, chamadas], [true, 1]);
    const lote = await lancarPendentes([{ id: 'R', pipefyEnviado: true, ramperEnviado: false }],
        (id, d) => enviarComReserva(id, d, async () => { chamadas++; return { ok: true, campos: {} }; }, porta));
    eq('Ramper travado: o lote também não reenvia', [lote.enviadas, lote.erros.length, chamadas], [0, 1, 1]);
    // Master confere no Ramper e libera -> aí sim pode enviar.
    eq('master libera', await porta.liberar('R', 'ramper'), true);
    const r3 = await enviarComReserva('R', 'ramper', async () => { chamadas++; return { ok: true, campos: {} }; }, porta);
    eq('depois da liberação do master: envia', [r3.ok, chamadas], [true, 2]);
    // Erro LIMPO do Ramper continua liberando na hora.
    const r4 = await enviarComReserva('R2', 'ramper', async () => { chamadas++; return { ok: false, erro: 'Ramper /opportunities 422: {}', limpo: true }; }, porta);
    eq('Ramper erro limpo: libera na hora', [!!r4.erro, linha('R2').ramper.reservadoEm], [true, null]);
}

// ---------- 6. card criado mas gravação falhou: avisa e NÃO solta ----------
{
    const { porta, linha } = bancoFalso();
    porta.concluirFalha = 'rede caiu';
    const r = await enviarComReserva('K', 'pipefy', async () => ({ ok: true, campos: {} }), porta);
    eq('gravação falhou: aviso de não reenviar', /NÃO mande de novo/.test(r.erro ?? ''), true);
    eq('gravação falhou: reserva mantida', !!linha('K').pipefy.reservadoEm, true);
}

// ---------- 7. classificação limpo x ambíguo ----------
eq('Pipefy 422 = limpo', falhaLimpa('pipefy', 422, 'Campos obrigatórios'), true);
eq('Pipefy 502 = ambíguo', falhaLimpa('pipefy', 502, 'x'), false);
eq('Pipefy sem status = ambíguo', falhaLimpa('pipefy', undefined, 'x'), false);
eq('Ramper 500 com 4xx do Ramper = limpo', falhaLimpa('ramper', 500, 'Ramper /opportunities 422: {}'), true);
eq('Ramper 500 genérico = ambíguo', falhaLimpa('ramper', 500, 'fetch failed'), false);

// ---------- 8. lançar pendentes: só o que falta, nunca reenvia ----------
{
    const { porta } = bancoFalso();
    const chamadas = [];
    const enviar = (id, d) => enviarComReserva(id, d, async () => { chamadas.push(`${id}:${d}`); return { ok: true, campos: {} }; }, porta);
    // B já saiu no Pipefy pelo banco, mas a lista ainda acha pendente.
    await enviar('B', 'pipefy');
    chamadas.length = 0;
    const resumo = await lancarPendentes([
        { id: 'A', pipefyEnviado: false, ramperEnviado: false },
        { id: 'B', pipefyEnviado: false, ramperEnviado: true },
        { id: 'C', pipefyEnviado: true, ramperEnviado: true },
    ], enviar);
    eq('lote: chamadas só das pendentes de verdade', chamadas, ['A:pipefy', 'A:ramper']);
    eq('lote: resumo', [resumo.enviadas, resumo.jaEstavam, resumo.erros.length], [2, 4, 0]);
    const denovo = await lancarPendentes([{ id: 'A', pipefyEnviado: false, ramperEnviado: false }], enviar);
    eq('lote repetido: zero envio, tudo "já estava"', [denovo.enviadas, denovo.jaEstavam, chamadas.length], [0, 2, 2]);
}

console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
