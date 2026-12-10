import { filtrarOrdenarCargas, veiculosPresentes } from './ordenarCargas.ts';
let ok = 0, falhas = 0;
const eq = (nome, achado, esperado) => {
    const a = JSON.stringify(achado), e = JSON.stringify(esperado);
    if (a === e) { ok++; } else { falhas++; console.error(`FALHOU: ${nome}\n  esperado: ${e}\n  achado:   ${a}`); }
};
const itens = [
    { id: 1, v: 'TRUCK', m: 10, d: 'Serra' },
    { id: 2, v: 'FIORINO', m: null, d: 'Vila Velha' },
    { id: 3, v: '3/4 ', m: 25, d: 'cariacica' },
    { id: 4, v: 'VAN', m: 5, d: 'Aracruz' },
    { id: 5, v: '3/4', m: 25, d: 'Viana' },
    { id: 6, v: null, m: 1, d: 'Linhares' },
];
const ac = { veiculo: t => t.v, margem: t => t.m, destino: t => t.d };
const ids = l => l.map(x => x.id);
eq('veículos em ordem de porte, sem vazio, 3/4 com espaço junta', veiculosPresentes(itens, ac.veiculo), ['FIORINO', 'VAN', '3/4', 'TRUCK']);
eq('filtro 3/4 pega "3/4 " também', ids(filtrarOrdenarCargas(itens, ac, '3/4', 'padrao')), [3, 5]);
eq('sem filtro, padrão = mesma ordem', ids(filtrarOrdenarCargas(itens, ac, '', 'padrao')), [1, 2, 3, 4, 5, 6]);
eq('ordem por veículo (porte), desconhecido no fim', ids(filtrarOrdenarCargas(itens, ac, '', 'veiculo')), [2, 4, 3, 5, 1, 6]);
eq('ordem por margem desc, nula no fim, empate estável', ids(filtrarOrdenarCargas(itens, ac, '', 'margem')), [3, 5, 1, 4, 6, 2]);
eq('ordem por destino, sem caixa', ids(filtrarOrdenarCargas(itens, ac, '', 'destino')), [4, 3, 6, 1, 5, 2]);
eq('filtro + ordem', ids(filtrarOrdenarCargas(itens, ac, 'truck', 'margem')), [1]);
eq('não muta a entrada', ids(itens), [1, 2, 3, 4, 5, 6]);
console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
