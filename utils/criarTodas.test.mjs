import { planoCriarTodas, criarTodas, textoConfirmacao } from './criarTodas.ts';
let ok = 0, falhas = 0;
const eq = (nome, achado, esperado) => {
    const a = JSON.stringify(achado), e = JSON.stringify(esperado);
    if (a === e) { ok++; } else { falhas++; console.error(`FALHOU: ${nome}\n  esperado: ${e}\n  achado:   ${a}`); }
};
const pausa = (ms) => new Promise(r => setTimeout(r, ms));
const L = (dt, o = {}) => ({ referencia: dt, pendencias: [], valorAPagar: 500, ...o });
const linhas = [
    L('1'), L('2'),
    L('3', { pendencias: [{ motivo: 'destino' }], valorAPagar: null }),   // sem preço
    L('4', { jaLancada: 'CT-2026-0001' }),                                // já lançada
    L('5', { pendencias: [{ motivo: 'equipamento' }] }),                  // outra pendência
    L('6', { alertaVolume: { texto: 'acima de 90%' } }),                  // aviso de volume: cotável
    L('1', { repetidaNoArquivo: true }),                                  // repetida
];
const p = planoCriarTodas(linhas);
eq('plano: só novas e prontas (volume entra)', p.criar.map(l => l.referencia), ['1', '2', '6']);
eq('plano: contagens', [p.semPreco, p.outrasPendencias, p.jaLancadas], [1, 1, 2]);
eq('confirmação', textoConfirmacao(p), 'Criar 3 cotações? (1 sem preço e 1 com outra pendência serão puladas)');
eq('confirmação sem outras', textoConfirmacao(planoCriarTodas([L('9'), L('8', { pendencias: [{ motivo: 'valor' }], valorAPagar: null })])),
    'Criar 1 cotações? (1 sem preço serão puladas)');

// Banco falso: a função de UMA linha consulta a DT antes de gravar (como a real).
const banco = new Map([['2', 'CT-2026-0002']]);   // a 2 já foi criada por outra pessoa no meio tempo
let seq = 10, chamadas = 0;
const criarUma = async (l) => {
    chamadas++;
    await pausa(5);
    if (banco.has(l.referencia)) return [{ dt: l.referencia, ok: true, jaExistia: true, proposta: banco.get(l.referencia) }];
    if (l.referencia === '6' && !globalThis.__segunda) return [{ dt: '6', ok: false, erro: 'rede caiu' }];
    const prop = `CT-2026-00${++seq}`; banco.set(l.referencia, prop);
    return [{ dt: l.referencia, ok: true, proposta: prop }];
};

// Duplo clique: duas execuções ao mesmo tempo -> a segunda não faz nada.
const [r1, r2] = await Promise.all([criarTodas(p, criarUma), criarTodas(p, criarUma)]);
eq('duplo clique: segunda execução recusada', r2, null);
eq('duplo clique: 3 chamadas, não 6', chamadas, 3);
eq('resumo: 1 criada, 1 já existia, 1 sem preço, 1 erro', [r1.criadas, r1.jaExistiam, r1.semPreco, r1.erros.length], [1, 1, 1, 1]);
eq('propostas das criadas e das que já existiam', [...r1.propostas.keys()], ['1', '2']);

// Clicar de novo com o plano refeito a partir do que foi criado: não duplica.
globalThis.__segunda = true;
const p2 = planoCriarTodas(linhas, new Set(r1.propostas.keys()));
eq('replano: só a que falhou', p2.criar.map(l => l.referencia), ['6']);
const r3 = await criarTodas(p2, criarUma);
eq('segunda rodada: cria só a que faltava', [r3.criadas, r3.jaExistiam, r3.erros.length], [1, 0, 0]);
// E mesmo com o plano antigo (tela desatualizada), a checagem por DT impede duplicar.
const r4 = await criarTodas(p, criarUma);
eq('plano velho: tudo "já existia", nada criado', [r4.criadas, r4.jaExistiam], [0, 3]);
eq('banco: uma cotação por DT', [...banco.keys()].sort(), ['1', '2', '6']);

console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
