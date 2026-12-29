// Testes da CALCULADORA DE ARMAZENAGEM E REENTREGA.
// Roda: npx tsx utils/armazenagem.test.mjs
import {
    calcularArmazenagem, paletesPorM3, lerNumeroBR, PARAMETROS_ARMAZENAGEM, impostoTotal, vistaDoResultado,
    textoCopiaArmazenagem, filtrarCotacoesArmazenagem, montarRegistroArmazenagem, lerRegistroArmazenagem,
    editadoPorOutro, ehDuplicataRecente, numeroParaCampo, formatarBRL, VERSAO_CALCULO_ARMAZENAGEM,
} from './armazenagem.ts';

let pass = 0, fail = 0;
const ok = (label, cond, extra = '') => {
    console.log(`${cond ? 'OK  ' : 'FAIL'} | ${label}${cond ? '' : `  ${extra}`}`);
    cond ? pass++ : fail++;
};
const centavos = (r) => Math.round(r * 100);
const calc = (e, master = true, margemPercent) => calcularArmazenagem(
    { paletes: null, m3: null, freteRetorno: null, freteReentrega: null, dias: null, ...e },
    { incluirControle: master, margemPercent },
);
const linha = (r, id) => r.linhas.find(l => l.id === id);

console.log('--- parâmetros ---');
ok('parâmetros do pacote', PARAMETROS_ARMAZENAGEM.manuseioDescargaPorPalete === 15 && PARAMETROS_ARMAZENAGEM.manuseioCargaPorPalete === 15
    && PARAMETROS_ARMAZENAGEM.armazenagemPorPaleteDia === 4 && PARAMETROS_ARMAZENAGEM.margem === 0.15
    && PARAMETROS_ARMAZENAGEM.impostos.icms === 0.12 && PARAMETROS_ARMAZENAGEM.impostos.pis === 0.0165
    && PARAMETROS_ARMAZENAGEM.impostos.cofins === 0.076 && PARAMETROS_ARMAZENAGEM.m3PorPalete === 1.9);
ok('impostos abertos somam 21,25% exatos (12 + 1,65 + 7,60)', impostoTotal(PARAMETROS_ARMAZENAGEM.impostos) === 0.2125, String(impostoTotal(PARAMETROS_ARMAZENAGEM.impostos)));

console.log('--- conversão de m³ ---');
ok('1,9 m³ = 1 palete', paletesPorM3(1.9) === 1);
ok('5,7 m³ = 3 paletes (em float 5,7/1,9 = 3,0000000000000004)', paletesPorM3(5.7) === 3, String(paletesPorM3(5.7)));
ok('5,71 m³ = 4 paletes (teto)', paletesPorM3(5.71) === 4);
ok('0,5 m³ = 1 palete', paletesPorM3(0.5) === 1);
ok('19 m³ = 10 paletes', paletesPorM3(19) === 10);
ok('múltiplos exatos de 1,9 nunca sobem um palete (1..500)', Array.from({ length: 500 }, (_, i) => i + 1)
    .every(n => paletesPorM3(Number((n * 1.9).toFixed(3))) === n));
const soM3 = calc({ m3: 5.7, freteRetorno: 100, freteReentrega: 100, dias: 1 });
ok('só m³: usa teto(m³/1,90) e sinaliza', soM3.ok && soM3.paletes === 3 && soM3.assumido.some(a => a.includes('m³')));
const ambos = calc({ paletes: 4, m3: 20, freteRetorno: 100, freteReentrega: 100, dias: 1 });
ok('paletes E m³: paletes vencem e sinaliza', ambos.ok && ambos.paletes === 4 && ambos.assumido.some(a => a.includes('ignorado')));

console.log('--- exemplo de referência (10 paletes, 5 dias, retorno 800, reentrega 1200) ---');
const r = calc({ paletes: 10, freteRetorno: 800, freteReentrega: 1200, dias: 5 });
ok('custos por linha', r.ok && linha(r, 'descarga').custo === 150 && linha(r, 'carga').custo === 150 && linha(r, 'armazenagem').custo === 200);
ok('custo total 2.500,00', r.controle.custoTotal === 2500);
ok('preço final 3.921,57 (2500 / 0,6375 = 3921,5686…)', r.precoFinal === 3921.57, String(r.precoFinal));
ok('grossup EXATO: com 1,56863 daria 3.921,58', Math.round(2500 * 1.56863 * 100) / 100 === 3921.58 && r.precoFinal !== 3921.58);
ok('linhas: 1254,90 / 1882,35 / 235,29 / 313,73', linha(r, 'retorno').valor === 1254.90 && linha(r, 'reentrega').valor === 1882.35
    && linha(r, 'descarga').valor === 235.29 && linha(r, 'armazenagem').valor === 313.73);
ok('acerto de centavo na Carga: 235,30 (crua seria 235,29)', linha(r, 'carga').valor === 235.30, String(linha(r, 'carga').valor));
ok('soma das linhas = preço final', centavos(r.linhas.reduce((s, l) => s + l.valor, 0)) === centavos(r.precoFinal));
ok('rótulos com N', linha(r, 'descarga').rotulo === 'Descarga (10 paletes)' && linha(r, 'armazenagem').rotulo === 'Armazenagem (5 dias)' && linha(r, 'carga').rotulo === 'Carga (10 paletes)');
ok('Tabela 2: margem 588,24 (15% limpo) e imposto 833,33', r.controle.margem === 588.24 && r.controle.imposto === 833.33, JSON.stringify(r.controle));
ok('sugestão de envio 3.950,00', r.sugestaoEnvio === 3950);
ok('nada assumido com tudo informado', r.assumido.length === 0, r.assumido.join(' | '));

console.log('--- dado faltando ---');
const semVol = calc({ freteRetorno: 500, freteReentrega: 500, dias: 2 });
ok('sem paletes e sem m³: não calcula, pede o dado', !semVol.ok && semVol.faltando === 'volume');
ok('paletes 0 e m³ 0 também pede o dado', !calc({ paletes: 0, m3: 0 }).ok);
const semFrete = calc({ paletes: 2, dias: 3 });
ok('fretes ausentes: 0 e sinaliza os dois', semFrete.ok && linha(semFrete, 'retorno').custo === 0 && linha(semFrete, 'reentrega').custo === 0
    && semFrete.assumido.filter(a => a.includes('não informado')).length === 2);
const semDias = calc({ paletes: 2, freteRetorno: 100, freteReentrega: 100 });
ok('dias ausentes: 0, sem armazenagem, sinaliza', semDias.ok && semDias.dias === 0 && linha(semDias, 'armazenagem').custo === 0
    && linha(semDias, 'armazenagem').valor === 0 && semDias.assumido.some(a => a.includes('Dias')));
ok('negativo conta como ausente', calc({ paletes: 2, freteRetorno: -5, freteReentrega: 0, dias: 0 }).assumido.some(a => a.includes('retorno')));
ok('paletes fracionados sobem e sinalizam', (() => { const x = calc({ paletes: 2.5, freteRetorno: 0, freteReentrega: 0, dias: 0 }); return x.ok && x.paletes === 3 && x.assumido.some(a => a.includes('fracionados')); })());

console.log('--- só master ---');
const op = calc({ paletes: 10, freteRetorno: 800, freteReentrega: 1200, dias: 5 }, false);
ok('operador: Tabela 2 nem é calculada', op.ok && op.controle === null);
ok('operador: linhas sem custo ("a pagar")', op.linhas.every(l => !('custo' in l)));
ok('operador vê o mesmo preço', op.precoFinal === r.precoFinal);

console.log('--- invariantes (2.000 casos aleatórios) ---');
let semente = 42;
const rnd = () => (semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648;
let quebras = 0, maxAcerto = 0;
for (let i = 0; i < 2000; i++) {
    const e = { paletes: Math.floor(rnd() * 60) + 1, freteRetorno: Math.round(rnd() * 900000) / 100, freteReentrega: Math.round(rnd() * 900000) / 100, dias: Math.floor(rnd() * 90) };
    const x = calc(e);
    const soma = x.linhas.reduce((s, l) => s + centavos(l.valor), 0);
    const custo = x.linhas.reduce((s, l) => s + centavos(l.custo), 0);
    const precoExato = Math.round(custo / 0.6375);
    const cargaCrua = Math.round(centavos(linha(x, 'carga').custo) / 0.6375);
    maxAcerto = Math.max(maxAcerto, Math.abs(centavos(linha(x, 'carga').valor) - cargaCrua));
    const c = x.controle;
    if (soma !== centavos(x.precoFinal) || centavos(x.precoFinal) !== precoExato
        || centavos(c.custoTotal) + centavos(c.margem) + centavos(c.imposto) !== centavos(c.precoFinal)
        || centavos(c.margem) !== Math.round(centavos(c.precoFinal) * 0.15)
        || x.sugestaoEnvio < x.precoFinal || x.sugestaoEnvio - x.precoFinal >= 50 || x.sugestaoEnvio % 50 !== 0) quebras++;
}
ok('linhas fecham no preço, preço = custo/0,6375, Tabela 2 fecha, sugestão é o próximo múltiplo de 50', quebras === 0, `${quebras} quebras`);
ok('acerto na Carga nunca passa de 2 centavos', maxAcerto <= 2, String(maxAcerto));


console.log('--- Tabela 2: impostos abertos ---');
const imp = r.controle.impostos;
ok('ICMS 12% = 470,59 e PIS 1,65% = 64,71 (arredonda(preço × alíquota))', imp[0].valor === 470.59 && imp[1].valor === 64.71, JSON.stringify(imp));
ok('COFINS absorve o centavo: 298,03 (crua seria 298,04)', imp[2].valor === 298.03, String(imp[2].valor));
ok('ICMS + PIS + COFINS = imposto (833,33)', centavos(imp.reduce((s, i) => s + i.valor, 0)) === centavos(r.controle.imposto));
ok('rótulos e percentuais', imp.map(i => `${i.rotulo} ${i.percent}`).join(', ') === 'ICMS 12, PIS 1.65, COFINS 7.6');

console.log('--- margem editável ---');
const m20 = calc({ paletes: 10, freteRetorno: 800, freteReentrega: 1200, dias: 5 }, true, 20);
ok('margem 20%: preço = 2500 / (1 − 0,20 − 0,2125) = 4.255,32', m20.ok && m20.precoFinal === 4255.32, String(m20.precoFinal));
ok('margem 20%: margem R$ = arredonda(4255,32 × 0,20) = 851,06', m20.controle.margem === 851.06 && m20.controle.margemPercent === 20);
ok('margem alterada aparece no Assumido', m20.assumido.some(a => a.includes('Margem alterada')));
ok('margem 15 digitada = padrão (nada assumido)', calc({ paletes: 10, freteRetorno: 800, freteReentrega: 1200, dias: 5 }, true, 15).assumido.length === 0);
ok('margem 0% é válida', calc({ paletes: 1, freteRetorno: 0, freteReentrega: 0, dias: 0 }, true, 0).ok);
ok('margem + impostos ≥ 100%: não calcula', (() => { const x = calc({ paletes: 1 }, true, 78.75); return !x.ok && x.faltando === 'margem'; })());
ok('margem negativa: não calcula', !calc({ paletes: 1 }, true, -1).ok);
let quebrasM = 0;
for (const mg of [0, 5, 10, 12.5, 15, 18, 25, 33.33, 50, 70]) for (let i = 0; i < 100; i++) {
    const x = calc({ paletes: (i % 40) + 1, freteRetorno: (i * 137.11) % 5000, freteReentrega: (i * 91.7) % 3000, dias: i % 30 }, true, mg);
    const k = x.controle;
    if (centavos(x.linhas.reduce((s, l) => s + l.valor, 0)) !== centavos(x.precoFinal)
        || centavos(k.custoTotal) + centavos(k.margem) + centavos(k.imposto) !== centavos(k.precoFinal)
        || centavos(k.impostos.reduce((s, i2) => s + i2.valor, 0)) !== centavos(k.imposto)) quebrasM++;
}
ok('1.000 casos com 10 margens: linhas, Tabela 2 e impostos abertos fecham', quebrasM === 0, `${quebrasM} quebras`);

console.log('--- vista por papel ---');
const vOp = vistaDoResultado(r, false);
ok('operador: vista sem custo e sem Tabela 2', vOp.controle === null && vOp.linhas.every(l => !('custo' in l)));
ok('operador: mesmo "a cobrar" e total', vOp.linhas.every((l, i) => l.valor === r.linhas[i].valor) && vOp.precoFinal === r.precoFinal && vOp.sugestaoEnvio === r.sugestaoEnvio);
ok('master: vista completa', vistaDoResultado(r, true) === r);

console.log('--- copiar texto ---');
const ID = { cliente: 'Suzano', rota: 'Guarulhos → Cajamar', dt: '9009817', ro: 'RO-55', nf: '123456', motorista: 'João', placa: 'ABC1D23' };
const txt = textoCopiaArmazenagem(ID, r, 'AR-2026-0001');
ok('cabeçalho com o número', txt.startsWith('Segue cotação de armazenagem e reentrega (AR-2026-0001):'));
ok('cliente, rota e DT | NF', txt.includes('Cliente: Suzano') && txt.includes('Rota: Guarulhos → Cajamar') && txt.includes('DT: 9009817 | NF: 123456'));
ok('linhas do a cobrar + total', txt.includes('• Frete retorno: R$ 1.254,90') && txt.includes('• Carga (10 paletes): R$ 235,30') && txt.includes('• Total: R$ 3.921,57'));
ok('NUNCA a Tabela 2 nem o custo', !/margem|imposto|icms|pis|cofins|custo|a pagar|controle/i.test(txt)
    && !txt.includes('2.500,00') && !txt.includes('588,24') && !txt.includes('833,33') && !txt.includes('R$ 800,00'), txt);
ok('o texto do master é igual ao do operador', txt === textoCopiaArmazenagem(ID, vOp, 'AR-2026-0001'));
ok('sem identificação: só a composição', textoCopiaArmazenagem({ cliente: '', rota: '', dt: '', ro: '', nf: '', motorista: '', placa: '' }, r).split('\n')[2] === 'Composição do valor:');
ok('RO, motorista e placa não vão para o cliente', !txt.includes('RO-55') && !txt.includes('João') && !txt.includes('ABC1D23'));
ok('formatarBRL', formatarBRL(1234567.8) === 'R$ 1.234.567,80' && formatarBRL(0) === 'R$ 0,00' && formatarBRL(0.05) === 'R$ 0,05');

console.log('--- registro (salvar / reabrir) ---');
const ENT = { paletes: 10, m3: null, freteRetorno: 800, freteReentrega: 1200, dias: 5 };
const { ok: _o, ...calcCompleto } = r;
const reg = montarRegistroArmazenagem(ID, ENT, calcCompleto);
ok('registro: entradas como digitadas (null fica null)', reg.paletes_informados === 10 && reg.m3_informado === null && reg.frete_retorno === 800 && reg.dias === 5);
ok('registro: margem e imposto usados', reg.margem_percent === 15 && reg.imposto_percent === 21.25);
ok('registro: denormalizados', reg.paletes === 10 && reg.custo_total === 2500 && reg.preco_final === 3921.57 && reg.sugestao_envio === 3950);
ok('registro: fotografia dos parâmetros + versão', reg.parametros.impostos.cofins === 0.076 && reg.parametros.margem === 0.15 && reg.versao_calculo === VERSAO_CALCULO_ARMAZENAGEM);
ok('registro: NÃO manda número nem autoria (é do banco)', !['numero', 'criado_por', 'criado_por_nome', 'criado_em', 'atualizado_por', 'versao', 'deleted_at'].some(k => k in reg));
ok('registro: identificação vazia vira null', montarRegistroArmazenagem({ ...ID, ro: '  ' }, ENT, calcCompleto).ro === null);
let recusou = false;
try { const { ok: _x, ...semCusto } = op; montarRegistroArmazenagem(ID, ENT, semCusto); } catch { recusou = true; }
ok('registro: recusa gravar o cálculo do operador (sem custo)', recusou);

// Volta do banco: JSON + numeric como string, como o PostgREST devolve.
const linhaBanco = JSON.parse(JSON.stringify({
    ...reg, id: 'u1', numero: 'AR-2026-0001', paletes_informados: '10.000', frete_retorno: '800.00', margem_percent: '15.000',
    imposto_percent: '21.250', preco_final: '3921.57', custo_total: '2500.00', criado_por: 'A', criado_por_nome: 'Ana',
    criado_em: '2026-12-29T13:00:00Z', atualizado_por: 'A', atualizado_por_nome: 'Ana', atualizado_em: '2026-12-29T13:00:00Z', versao: 1,
}));
const lida = lerRegistroArmazenagem(linhaBanco);
ok('reabrir: resultado congelado idêntico ao salvo', JSON.stringify(lida.resultado) === JSON.stringify(calcCompleto));
ok('reabrir: números do banco (string) viram number', lida.entrada.paletes === 10 && lida.entrada.freteRetorno === 800 && lida.margemPercent === 15 && lida.precoFinal === 3921.57);
ok('reabrir: m³ não informado continua null', lida.entrada.m3 === null);
ok('reabrir → editar: campos voltam para a tela e são lidos iguais', lerNumeroBR(numeroParaCampo(lida.entrada.freteRetorno)) === 800
    && lerNumeroBR(numeroParaCampo(1234.56)) === 1234.56 && lerNumeroBR(numeroParaCampo(5.7)) === 5.7 && numeroParaCampo(null) === '');
ok('"editado por" só quando outro editou', editadoPorOutro(lida) === null
    && editadoPorOutro({ ...lida, atualizadoPor: 'B', atualizadoPorNome: 'Bruno' }) === 'Bruno');

console.log('--- busca ---');
const L = [
    { numero: 'AR-2026-0001', ident: { ...ID } },
    { numero: 'AR-2026-0002', ident: { cliente: 'Klabin', rota: 'São Paulo → Jundiaí', dt: '777', ro: '', nf: '999', motorista: 'Márcia', placa: 'XYZ9K87' } },
];
const achou = (q) => filtrarCotacoesArmazenagem(L, q).map(c => c.numero).join(',');
ok('vazio devolve tudo', achou('  ') === 'AR-2026-0001,AR-2026-0002');
ok('por número', achou('0002') === 'AR-2026-0002');
ok('por cliente, sem maiúscula', achou('suza') === 'AR-2026-0001');
ok('por rota, sem acento', achou('sao paulo') === 'AR-2026-0002');
ok('por DT, RO, NF', achou('9009817') === 'AR-2026-0001' && achou('ro-55') === 'AR-2026-0001' && achou('999') === 'AR-2026-0002');
ok('por motorista (sem acento) e placa', achou('marcia') === 'AR-2026-0002' && achou('abc1d') === 'AR-2026-0001');
ok('nada encontrado', achou('inexistente') === '');

console.log('--- anti-duplicata ---');
const base = { preco_final: 3921.57, paletes: 10, cliente: 'Suzano', rota: 'R', dt: '1' };
ok('mesma cotação (preço vindo do banco como string) = duplicata', ehDuplicataRecente(base, { ...base, preco_final: '3921.57', paletes: '10' }));
ok('preço diferente não é duplicata', !ehDuplicataRecente(base, { ...base, preco_final: 3921.58 }));
ok('outro DT não é duplicata', !ehDuplicataRecente(base, { ...base, dt: '2' }));

console.log('--- leitura de número pt-BR ---');
ok('"1.234,56" = 1234.56', lerNumeroBR('1.234,56') === 1234.56);
ok('"R$ 800" = 800', lerNumeroBR('R$ 800') === 800);
ok('"5.7" = 5.7 e "5,7" = 5.7', lerNumeroBR('5.7') === 5.7 && lerNumeroBR('5,7') === 5.7);
ok('"1.200" = 1200 e "12.500.000" = 12500000 (milhar sem vírgula)', lerNumeroBR('1.200') === 1200 && lerNumeroBR('12.500.000') === 12500000);
ok('vazio e lixo = null', lerNumeroBR('') === null && lerNumeroBR('abc') === null);

console.log(`\n${pass} ok, ${fail} falhas`);
process.exit(fail ? 1 : 0);
