// Conferência gerencial: o crédito presumido soma só na margem gerencial e
// não toca o preço ao cliente nem as margens Real/Líquida.
import { calcularConferenciaGerencial, normalizarCreditoPresumido, CREDITO_PRESUMIDO_PADRAO, montarFechamento } from './conferenciaGerencial.ts';
import { calcularPreco } from './motorPreco.ts';
import { calcularCustosOcultos } from './custosOcultos.ts';

let ok = 0, falhas = 0;
const eq = (nome, achado, esperado) => {
    const a = JSON.stringify(achado), e = JSON.stringify(esperado);
    if (a === e) { ok++; } else { falhas++; console.error(`FALHOU: ${nome}\n  esperado: ${e}\n  achado:   ${a}`); }
};
const r2 = (n) => Math.round(n * 100) / 100;

// ---------- conta direta ----------
const c = calcularConferenciaGerencial({ receita: 10000, icmsRS: 1200, lucroLiquidoRS: 1530, creditoPresumidoPercent: 20 });
eq('ganho = 20% do ICMS', r2(c.ganhoCreditoRS), 240);
eq('lucro gerencial = líquido + ganho', r2(c.lucroGerencialRS), 1770);
eq('margem comercial = líquida', r2(c.margemComercialPercent), 15.3);
eq('margem gerencial', r2(c.margemGerencialPercent), 17.7);
eq('rota isenta: ganho zero', calcularConferenciaGerencial({ receita: 10000, icmsRS: 0, lucroLiquidoRS: 1530, creditoPresumidoPercent: 20 }).ganhoCreditoRS, 0);
eq('receita zero não divide', calcularConferenciaGerencial({ receita: 0, icmsRS: 0, lucroLiquidoRS: 0, creditoPresumidoPercent: 20 }).margemGerencialPercent, 0);
eq('crédito 0% = gerencial igual à comercial', (() => { const z = calcularConferenciaGerencial({ receita: 10000, icmsRS: 1200, lucroLiquidoRS: 1530, creditoPresumidoPercent: 0 }); return z.margemGerencialPercent === z.margemComercialPercent; })(), true);

// ---------- parâmetro ----------
eq('padrão 20', CREDITO_PRESUMIDO_PADRAO, 20);
eq('texto numérico aceito', normalizarCreditoPresumido('15'), 15);
eq('nulo cai no padrão', normalizarCreditoPresumido(null), 20);
eq('negativo cai no padrão', normalizarCreditoPresumido(-5), 20);
eq('acima de 100 cai no padrão', normalizarCreditoPresumido(150), 20);

// ---------- ponta a ponta com o motor real: o preço não muda ----------
const fedTaxes = { pis: 0.65, cofins: 3, csll: 1.08, irpj: 1.2, insurancePolicyRate: 0.03, commissionPercent: 1, anticipationRates: { '30': 1.5 } };
const entrada = {
    baseFreight: 6000, tolls: 350, extraCosts: 0, otherCosts: [], goodsValue: 200000,
    insurancePercent: 0.1, profitMargin: 20, icmsPercent: 12, fedTaxes, modoTabelado: false, valorFinalTabelado: 0,
};
const preco = calcularPreco(entrada);
const precoDeNovo = calcularPreco(entrada);
const ocultos = calcularCustosOcultos({
    receita: preco.finalFreight, custoTerceiro: preco.bfEfetivo, margemBrutaRS: preco.realProfitAmount,
    prazoDias: '30', comissaoPercent: '1', taxasAntecipacao: fedTaxes.anticipationRates, comissaoPadrao: 1,
});
const g = calcularConferenciaGerencial({ receita: preco.finalFreight, icmsRS: preco.icmsAmount, lucroLiquidoRS: ocultos.lucroLiquido, creditoPresumidoPercent: 20 });
eq('preço ao cliente idêntico (motor não lê o crédito)', precoDeNovo.finalFreight, preco.finalFreight);
eq('ganho = 20% × frete final × alíquota', r2(g.ganhoCreditoRS), r2(preco.finalFreight * 0.12 * 0.2));
eq('comercial = líquida dos Custos Ocultos', r2(g.margemComercialPercent), r2(ocultos.margemLiquidaPercent));
eq('gerencial > comercial quando há ICMS', g.margemGerencialPercent > g.margemComercialPercent, true);

// Prazo e comissão mexem na comercial (e, por tabela, na gerencial).
const semCusto = calcularCustosOcultos({
    receita: preco.finalFreight, custoTerceiro: preco.bfEfetivo, margemBrutaRS: preco.realProfitAmount,
    prazoDias: '', comissaoPercent: '0', taxasAntecipacao: fedTaxes.anticipationRates, comissaoPadrao: 1,
});
eq('sem prazo e comissão 0: líquida = real', r2(semCusto.margemLiquidaPercent), r2(preco.realMarginPercent));
eq('comissão 1% tira 1 p.p.', r2(calcularCustosOcultos({
    receita: preco.finalFreight, custoTerceiro: preco.bfEfetivo, margemBrutaRS: preco.realProfitAmount,
    prazoDias: '', comissaoPercent: '1', taxasAntecipacao: fedTaxes.anticipationRates, comissaoPadrao: 1,
}).margemLiquidaPercent), r2(preco.realMarginPercent - 1));

// ---------- fechamento: a lista fecha com o motor, sem item escondido ----------
for (const [nome, extra] of [['calcular', {}], ['com extras e outros custos', { extraCosts: 180, otherCosts: [{ id: 'a', label: 'Escolta', value: 420 }] }], ['tabelado', { modoTabelado: true, valorFinalTabelado: 11000 }], ['rota isenta', { icmsPercent: 0 }]]) {
    const ent = { ...entrada, ...extra };
    const p = calcularPreco(ent);
    const o = calcularCustosOcultos({ receita: p.finalFreight, custoTerceiro: p.bfEfetivo, margemBrutaRS: p.realProfitAmount, prazoDias: '30', comissaoPercent: '1', taxasAntecipacao: fedTaxes.anticipationRates, comissaoPadrao: 1 });
    const cg = calcularConferenciaGerencial({ receita: p.finalFreight, icmsRS: p.icmsAmount, lucroLiquidoRS: o.lucroLiquido, creditoPresumidoPercent: 20 });
    const f = montarFechamento({
        receita: p.finalFreight, custoTerceiro: p.bfEfetivo, pedagio: ent.tolls,
        outrosCustos: ent.extraCosts + ent.otherCosts.reduce((a, c) => a + c.value, 0),
        seguroCobrado: p.adValoremSelling, seguroApolice: p.adValoremCost, icms: p.icmsAmount, federais: p.fedTaxesAmount,
        comissao: o.custoComissao, antecipacao: o.custoAntecipacao, creditoPresumido: cg.ganhoCreditoRS,
    });
    eq(`${nome}: bruta do fechamento = margem real do motor`, r2(f.margemBruta), r2(p.realProfitAmount));
    eq(`${nome}: líquida do fechamento = Custos Ocultos`, r2(f.margemLiquida), r2(o.lucroLiquido));
    eq(`${nome}: gerencial do fechamento = conferência`, r2(f.margemGerencial), r2(cg.lucroGerencialRS));
    eq(`${nome}: ganho no seguro = cobrado − apólice`, r2(f.ganhoSeguro), r2(p.adValoremSelling - p.adValoremCost));
}
// Exemplo do pedido: R$ 400 de ad valorem cobrado (200 mil × 0,2%), apólice a 0,03%.
const ex = calcularPreco({ ...entrada, insurancePercent: 0.2 });
eq('ad valorem cobrado = 400', r2(ex.adValoremSelling), 400);
eq('apólice = 60', r2(ex.adValoremCost), 60);

console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
