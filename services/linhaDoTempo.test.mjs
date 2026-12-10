import { montarLinhaDoTempo } from './linhaDoTempo.ts';
let ok = 0, falhas = 0;
const eq = (nome, achado, esperado) => {
    const a = JSON.stringify(achado), e = JSON.stringify(esperado);
    if (a === e) { ok++; } else { falhas++; console.error(`FALHOU: ${nome}\n  esperado: ${e}\n  achado:   ${a}`); }
};
const base = {
    criadaEm: Date.parse('2026-12-10T10:00:00Z'), criadaPor: 'Ana', operacao: 'FAST_CARIACICA',
    atualizadaEm: '2026-12-10T12:00:00Z', atualizadaPor: 'Bia',
    pipefySentAt: '2026-12-10T11:00:00Z', pipefySentPor: 'Caio',
    ramperSentAt: null, ramperSentPor: null, trilha: null,
};
const t = (l) => l.map(e => [e.tipo, e.por]);
eq('sem RPC: entrada, envio (colunas), última edição — em ordem', t(montarLinhaDoTempo(base)),
    [['entrada', 'Ana'], ['envio_pipefy', 'Caio'], ['edicao', 'Bia']]);
eq('FAST: rótulo de entrada pela planilha', montarLinhaDoTempo(base)[0].rotulo, 'Deu entrada (importou a planilha)');
eq('cotação normal: "Criou a cotação"', montarLinhaDoTempo({ ...base, operacao: null })[0].rotulo, 'Criou a cotação');
const comTrilha = montarLinhaDoTempo({ ...base, trilha: [
    { evento: 'edicao', porNome: 'Bia', em: '2026-12-10T10:30:00Z' },
    { evento: 'envio_pipefy', porNome: 'Caio', em: '2026-12-10T11:00:00Z' },
    { evento: 'edicao', porNome: 'Bia', em: '2026-12-10T12:00:00Z' },
] });
eq('com RPC: todas as edições, envio sem duplicar', t(comTrilha),
    [['entrada', 'Ana'], ['edicao', 'Bia'], ['envio_pipefy', 'Caio'], ['edicao', 'Bia']]);
eq('envio antigo (antes da trilha) vem das colunas', t(montarLinhaDoTempo({ ...base, trilha: [], ramperSentAt: '2026-12-10T13:00:00Z', ramperSentPor: null })),
    [['entrada', 'Ana'], ['envio_pipefy', 'Caio'], ['envio_ramper', null]]);
console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
