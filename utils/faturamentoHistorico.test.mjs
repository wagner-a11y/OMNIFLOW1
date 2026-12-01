import {
    resumirMeses, detalharMes, calcularRitmo, mesesDisponiveis,
    mesAnterior, mesSeguinte, diasNoMes, diaCorrenteBRT, nomeMes, nomeMesCurto,
} from './faturamentoHistorico.ts';

let ok = 0, falhas = 0;
const eq = (nome, achado, esperado) => {
    const a = JSON.stringify(achado), e = JSON.stringify(esperado);
    if (a === e) { ok++; } else { falhas++; console.error(`FALHOU: ${nome}\n  esperado: ${e}\n  achado:   ${a}`); }
};
const r2 = (n) => (n === null ? null : Math.round(n * 100) / 100);
const r1 = (n) => (n === null ? null : Math.round(n * 10) / 10);

// Série sintética com os MESMOS totais do diagnóstico de 01/12/2026 (SQL Editor).
// Cada mês: todos os dias gravados, valor repartido em centavos inteiros, a sobra
// no último dia. O que importa para a conferência é a soma, não a forma.
const gerarMes = (mes, totalCentavos, ctes, nDias) => {
    const base = Math.floor(totalCentavos / nDias), baseCtes = Math.floor(ctes / nDias);
    return Array.from({ length: nDias }, (_, i) => {
        const ultimo = i === nDias - 1;
        return {
            dia: `${mes}-${String(i + 1).padStart(2, '0')}`,
            valor: (ultimo ? totalCentavos - base * (nDias - 1) : base) / 100,
            ctes: ultimo ? ctes - baseCtes * (nDias - 1) : baseCtes,
        };
    });
};
const dias = [
    ...gerarMes('2026-09', 281745988, 2067, 30),
    ...gerarMes('2026-10', 270583416, 2161, 31),
    ...gerarMes('2026-11', 252056860, 2148, 30),
    ...gerarMes('2026-12', 2341348, 24, 1),
];
const ajustes = { '2026-09': 36167.49, '2026-10': 30311.23, '2026-11': 41580.84 };
const cache = { total: 23413.48, ctes: 24 };

// ---------- números de conferência ----------
const meses = resumirMeses(dias, ajustes, '2026-12', cache);
const por = Object.fromEntries(meses.map(m => [m.mes, m]));
eq('ordem: mais recente primeiro', meses.map(m => m.mes), ['2026-12', '2026-11', '2026-10', '2026-09']);

eq('set total', r2(por['2026-09'].total), 2853627.37);
eq('set ticket', r2(por['2026-09'].ticket), 1363.07);
eq('set sem anterior -> sem variação', por['2026-09'].varTotalPct, null);

eq('out total', r2(por['2026-10'].total), 2736145.39);
eq('out ticket', r2(por['2026-10'].ticket), 1252.12);
eq('out variação total', r1(por['2026-10'].varTotalPct), -4.1);

eq('nov total = soma dos dias + ajuste', r2(por['2026-11'].total), 2562149.44);
eq('nov TMS', r2(por['2026-11'].tms), 2520568.60);
eq('nov NFS', por['2026-11'].nfs, 41580.84);
eq('nov CT-es', por['2026-11'].ctes, 2148);
eq('nov ticket', r2(por['2026-11'].ticket), 1173.45);
eq('nov variação total', r1(por['2026-11'].varTotalPct), -6.4);
eq('nov variação ticket', r1(por['2026-11'].varTicketPct), -6.3);
eq('nov dias gravados', por['2026-11'].diasGravados, 30);

// ---------- mês corrente ----------
eq('dez em andamento', por['2026-12'].emAndamento, true);
eq('dez não mostra variação (queda falsa)', [por['2026-12'].varTotalPct, por['2026-12'].varTicketPct], [null, null]);
eq('dez sem ajuste -> NFS 0', por['2026-12'].nfs, 0);
// O número do mês corrente é o do cache, igual ao de hoje — não a soma da série.
const cacheDiferente = resumirMeses(dias, ajustes, '2026-12', { total: 25000, ctes: 30 });
eq('dez usa o cache (tela idêntica à de hoje)', [cacheDiferente[0].tms, cacheDiferente[0].ctes], [25000, 30]);
const semCache = resumirMeses(dias, ajustes, '2026-12', null);
eq('dez sem cache -> soma da série', r2(semCache[0].tms), 23413.48);
eq('NFS fica fora do ticket', r2(por['2026-12'].ticket), r2(23413.48 / 24));

// ---------- mês sem dado ----------
const comBuraco = resumirMeses(dias.filter(d => !d.dia.startsWith('2026-10')), { '2026-09': 1 }, '2026-12', cache);
const out = comBuraco.find(m => m.mes === '2026-10');
eq('mês do meio sem nada aparece na lista', !!out, true);
eq('mês do meio sem nada -> semDado', out.semDado, true);
eq('mês depois do buraco não compara com o vazio', comBuraco.find(m => m.mes === '2026-11').varTotalPct, null);
eq('lista vazia -> só o mês corrente', mesesDisponiveis([], {}, '2026-12'), ['2026-12']);
const vazio = resumirMeses([], {}, '2026-12', null);
eq('sem série nem cache -> mês corrente semDado', vazio[0].semDado, true);
eq('ajuste sozinho também conta como dado', mesesDisponiveis([], { '2026-08': 5 }, '2026-10'), ['2026-10', '2026-09', '2026-08']);

// ---------- detalhe do mês ----------
const diasNov = [
    { dia: '2026-11-03', valor: 100, ctes: 1 },
    { dia: '2026-11-04', valor: 300, ctes: 2 },
    { dia: '2026-11-10', valor: 200, ctes: 1 },
];
const det = detalharMes('2026-11', diasNov, '2026-12-01');
eq('todos os dias do mês, inclusive sem emissão', det.dias.length, 30);
eq('dia sem registro vira zero', det.dias[0].valor, 0);
eq('melhor dia', det.melhorDia?.dia, '2026-11-04');
eq('dias com emissão', det.diasComEmissao, 3);
eq('média só dos dias com emissão', det.mediaPorDiaComEmissao, 200);
eq('mês passado não tem futuro nem hoje', det.dias.some(d => d.futuro || d.hoje), false);
const detDez = detalharMes('2026-12', [{ dia: '2026-12-01', valor: 10, ctes: 1 }], '2026-12-01');
eq('mês corrente: hoje marcado', detDez.dias[0].hoje, true);
eq('mês corrente: resto futuro', detDez.dias.filter(d => d.futuro).length, 30);
eq('mês sem nada: sem melhor dia nem média', [detalharMes('2026-08', [], '2026-12-01').melhorDia, detalharMes('2026-08', [], '2026-12-01').mediaPorDiaComEmissao], [null, null]);

// ---------- ritmo ----------
const rt = calcularRitmo('2026-12', '2026-12-01', dias);
eq('ritmo: até o dia 1 nos dois meses', [rt.ateDia, rt.ateDiaAnterior], [1, 1]);
eq('ritmo: acumulado dez', r2(rt.acumulado), 23413.48);
eq('ritmo: acumulado nov até dia 1', r2(rt.acumuladoAnterior), r2(Math.floor(252056860 / 30) / 100));
const rtMar = calcularRitmo('2027-03', '2027-03-31', [{ dia: '2027-02-28', valor: 50, ctes: 1 }, { dia: '2027-03-31', valor: 75, ctes: 1 }]);
eq('ritmo: anterior mais curto compara com o último dia dele', [rtMar.ateDiaAnterior, rtMar.diferenca, rtMar.pct], [28, 25, 50]);
eq('ritmo: sem mês anterior -> null', calcularRitmo('2026-09', '2026-09-15', dias), null);

// ---------- datas ----------
eq('mês anterior na virada do ano', mesAnterior('2027-01'), '2026-12');
eq('mês seguinte na virada do ano', mesSeguinte('2026-12'), '2027-01');
eq('fevereiro bissexto', [diasNoMes('2028-02'), diasNoMes('2027-02')], [29, 28]);
eq('dia BRT: 01/12 00:30 UTC ainda é 30/11 em SP', diaCorrenteBRT(new Date('2026-12-01T00:30:00Z')), '2026-11-30');
eq('nome do mês', nomeMes('2026-11'), 'novembro de 2026');
eq('nome curto', nomeMesCurto('2026-11'), 'nov/26');

console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
