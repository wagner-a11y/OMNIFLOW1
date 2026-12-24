// Testes do MODO REVERSO (margem líquida alvo).
// Roda: npx tsx utils/calcReverso.test.mjs
//
// O que precisa valer:
//   1. O "a pagar" devolvido, rodado PRA FRENTE no motor normal (modo Calcular,
//      com a margem de formação devolvida) + Custos Ocultos, dá o valor do
//      cliente e EXATAMENTE a margem líquida alvo.
//   2. Alerta de piso: a pagar < piso → 'abaixo_piso'; ≥ piso → 'ok'.
//   3. Margem máxima no piso = margem líquida pagando exatamente o piso.
//   4. Preço baixo demais (nem R$ 0 ao motorista bate a margem) → 'inviavel_preco'.
//   5. Sem piso disponível: faz a conta e não avalia o alerta.
//   6. A margem líquida é a mesma da Conferência Gerencial (montarFechamento).
import { calcularReverso } from './calcReverso.ts';
import { calcularPreco } from './motorPreco.ts';
import { calcularCustosOcultos } from './custosOcultos.ts';
import { montarFechamento } from './conferenciaGerencial.ts';

let pass = 0, fail = 0;
const ok = (label, cond, extra = '') => {
    console.log(`${cond ? 'OK  ' : 'FAIL'} | ${label}${cond ? '' : `  ${extra}`}`);
    cond ? pass++ : fail++;
};
const perto = (a, b, tol) => Math.abs(a - b) <= tol;
const cent = (n) => Math.round(n * 100) / 100;

const TRIB = { pis: 0.65, cofins: 3.0, csll: 1.08, irpj: 1.2, insurancePolicyRate: 0.035 };
const TAXAS = { '0': 0, '15': 1.5, '30': 2.8, '45': 4.0, '60': 5.2 };
const BASE = {
    tolls: 850, extraCosts: 120, otherCosts: [{ id: 'x', label: 'Escolta', value: 300 }],
    goodsValue: 250000, insurancePercent: 0.1, icmsPercent: 12, fedTaxes: TRIB,
};
const ent = (over = {}) => ({
    valorCliente: 15000, margemAlvoPercent: 8, base: BASE,
    prazoDias: '30', comissaoPercent: '2', taxasAntecipacao: TAXAS, comissaoPadrao: 0,
    pisoAntt: null, ...over,
});

// Roda o motor NORMAL (Calcular) com o a pagar e a margem de formação devolvidos.
const praFrente = (r, e) => {
    const p = calcularPreco({
        ...e.base, baseFreight: r.alvo.aPagar, profitMargin: r.alvo.margemFormacaoPercent,
        modoTabelado: false, valorFinalTabelado: 0,
    });
    const c = calcularCustosOcultos({
        receita: p.finalFreight, custoTerceiro: p.bfEfetivo, margemBrutaRS: p.realProfitAmount,
        prazoDias: e.prazoDias, comissaoPercent: e.comissaoPercent,
        taxasAntecipacao: e.taxasAntecipacao, comissaoPadrao: e.comissaoPadrao,
    });
    return { p, c };
};

console.log('--- PROVA 1: pra frente no motor normal dá a margem alvo ---');
for (const [valor, alvo, icms, prazo, com] of [
    [15000, 8, 12, '30', '2'], [15000, 0, 12, '30', '2'], [4200, 12.5, 7, '', ''],
    [98000, 3, 0, '60', '5'], [15000, -5, 12, '15', '1'], [2500, 20, 4, '0', '0'],
]) {
    const e = ent({ valorCliente: valor, margemAlvoPercent: alvo, base: { ...BASE, icmsPercent: icms }, prazoDias: prazo, comissaoPercent: com });
    const r = calcularReverso(e);
    if (!r.alvo) { ok(`v=${valor} alvo=${alvo}% tem solucao`, false, `status=${r.status}`); continue; }
    const { p, c } = praFrente(r, e);
    ok(`v=${valor} alvo=${alvo}% icms=${icms}%: preco volta ao valor do cliente`, perto(p.finalFreight, valor, 1e-6), `${p.finalFreight}`);
    ok(`v=${valor} alvo=${alvo}%: margem liquida = alvo (1e-6 pp)`, perto(c.margemLiquidaPercent, alvo, 1e-6), `${c.margemLiquidaPercent}`);
    // Arredondado ao centavo (como aparece na tela) a margem ainda fecha no centésimo de ponto.
    const pr = calcularPreco({ ...e.base, baseFreight: cent(r.alvo.aPagar), profitMargin: r.alvo.margemFormacaoPercent, modoTabelado: false, valorFinalTabelado: 0 });
    const cr = calcularCustosOcultos({ receita: pr.finalFreight, custoTerceiro: pr.bfEfetivo, margemBrutaRS: pr.realProfitAmount, prazoDias: prazo, comissaoPercent: com, taxasAntecipacao: TAXAS, comissaoPadrao: 0 });
    ok(`v=${valor} alvo=${alvo}%: a pagar em centavos fecha em 0,01 pp`, perto(cr.margemLiquidaPercent, alvo, 0.01), `${cr.margemLiquidaPercent}`);
}

console.log('--- PROVA 2: mais margem alvo = menos a pagar ---');
{
    const a = calcularReverso(ent({ margemAlvoPercent: 5 })).alvo.aPagar;
    const b = calcularReverso(ent({ margemAlvoPercent: 10 })).alvo.aPagar;
    ok('a pagar(5%) > a pagar(10%)', a > b, `${a} vs ${b}`);
}

console.log('--- PROVA 3: alerta de piso ---');
{
    const sem = calcularReverso(ent());
    const aPagar = sem.alvo.aPagar;
    ok('sem piso: status ok e piso nao avaliado', sem.status === 'ok' && sem.pisoAvaliado === false && sem.noPiso === null);

    const acima = calcularReverso(ent({ pisoAntt: aPagar - 100 }));
    ok('piso abaixo do a pagar: ok', acima.status === 'ok' && acima.pisoAvaliado);

    const abaixo = calcularReverso(ent({ pisoAntt: aPagar + 100 }));
    ok('piso acima do a pagar: abaixo_piso', abaixo.status === 'abaixo_piso', abaixo.status);
    ok('a pagar continua sendo o da margem alvo', perto(abaixo.alvo.aPagar, aPagar, 1e-6));

    // Margem máxima no piso: pagando exatamente o piso.
    ok('noPiso paga o piso', perto(abaixo.noPiso.aPagar, aPagar + 100, 1e-6), `${abaixo.noPiso.aPagar}`);
    ok('margem no piso < margem alvo', abaixo.noPiso.margemLiquidaPercent < 8);
    // Confere pelo motor normal: piso + margem de formação devolvida.
    const p = calcularPreco({ ...BASE, baseFreight: abaixo.noPiso.aPagar, profitMargin: abaixo.noPiso.margemFormacaoPercent, modoTabelado: false, valorFinalTabelado: 0 });
    const c = calcularCustosOcultos({ receita: p.finalFreight, custoTerceiro: p.bfEfetivo, margemBrutaRS: p.realProfitAmount, prazoDias: '30', comissaoPercent: '2', taxasAntecipacao: TAXAS, comissaoPadrao: 0 });
    ok('margem no piso confere no motor normal', perto(c.margemLiquidaPercent, abaixo.noPiso.margemLiquidaPercent, 1e-6));

    const igual = calcularReverso(ent({ pisoAntt: cent(aPagar) }));
    ok('piso = a pagar (centavo): nao alerta', igual.status === 'ok', igual.status);
}

console.log('--- PROVA 4: preco baixo demais ---');
{
    // Pedágio + extras + escolta + seguro + impostos já comem quase tudo de R$ 2.000.
    const r = calcularReverso(ent({ valorCliente: 2000, margemAlvoPercent: 30 }));
    ok('inviavel_preco', r.status === 'inviavel_preco', r.status);
    ok('sem ponto alvo', r.alvo === null);
    ok('margem maxima < alvo', r.margemMaximaPercent !== null && r.margemMaximaPercent < 30);
    // A máxima é a margem pagando R$ 0.
    const z = calcularReverso(ent({ valorCliente: 2000, margemAlvoPercent: r.margemMaximaPercent }));
    ok('alvo = maxima -> a pagar ~ 0', z.alvo && perto(z.alvo.aPagar, 0, 0.01), z.alvo && `${z.alvo.aPagar}`);
}

console.log('--- PROVA 5: valor zerado ---');
{
    const r = calcularReverso(ent({ valorCliente: 0 }));
    ok('sem_valor', r.status === 'sem_valor' && r.alvo === null);
}

console.log('--- PROVA 6: mesma liquida da Conferencia Gerencial ---');
{
    const r = calcularReverso(ent());
    const { preco: p, custos: c } = r.alvo;
    const f = montarFechamento({
        receita: p.finalFreight, custoTerceiro: p.bfEfetivo, pedagio: BASE.tolls,
        outrosCustos: BASE.extraCosts + 300, seguroCobrado: p.adValoremSelling, seguroApolice: p.adValoremCost,
        icms: p.icmsAmount, federais: p.fedTaxesAmount, comissao: c.custoComissao, antecipacao: c.custoAntecipacao,
        creditoPresumido: 0,
    });
    ok('fechamento.margemLiquida = lucro liquido do reverso', perto(f.margemLiquida, c.lucroLiquido, 1e-6), `${f.margemLiquida} vs ${c.lucroLiquido}`);
    ok('liquida % = alvo', perto((f.margemLiquida / p.finalFreight) * 100, 8, 1e-6));
}

console.log('--- PROVA 7: Aplicar no Calcular reproduz o valor do cliente no centavo ---');
// Reproduz o que a tela grava: Preço Base em centavos e margem com 6 casas.
const margemNoCampo = (pm) => String(Number(pm.toFixed(6)));
for (const [valor, alvo, icms, prazo, com] of [
    [15000, 8, 12, '30', '2'], [4200, 12.5, 7, '', ''], [98000, 3, 0, '60', '5'], [2500, 20, 4, '0', '0'], [15000, -5, 12, '15', '1'],
]) {
    const e = ent({ valorCliente: valor, margemAlvoPercent: alvo, base: { ...BASE, icmsPercent: icms }, prazoDias: prazo, comissaoPercent: com });
    const r = calcularReverso(e);
    ok(`v=${valor} alvo=${alvo}%: tem aplicar`, r.aplicar !== null);
    if (!r.aplicar) continue;
    ok(`v=${valor}: base em centavos`, r.aplicar.baseFreight === cent(r.alvo.aPagar));
    const p = calcularPreco({
        ...e.base, baseFreight: r.aplicar.baseFreight, profitMargin: parseFloat(margemNoCampo(r.aplicar.margemFormacaoPercent)),
        modoTabelado: false, valorFinalTabelado: 0,
    });
    const c = calcularCustosOcultos({ receita: p.finalFreight, custoTerceiro: p.bfEfetivo, margemBrutaRS: p.realProfitAmount, prazoDias: prazo, comissaoPercent: com, taxasAntecipacao: TAXAS, comissaoPadrao: 0 });
    ok(`v=${valor}: Calcular da o valor do cliente no centavo`, cent(p.finalFreight) === cent(valor), `${p.finalFreight}`);
    ok(`v=${valor}: margem liquida a menos de 0,01 pp do alvo`, perto(c.margemLiquidaPercent, alvo, 0.01), `${c.margemLiquidaPercent}`);
}
{
    const r = calcularReverso(ent({ valorCliente: 2000, margemAlvoPercent: 30 }));
    ok('inviavel: sem aplicar', r.aplicar === null);
    ok('sem valor: sem aplicar', calcularReverso(ent({ valorCliente: 0 })).aplicar === null);
}

console.log(`\n${pass} ok, ${fail} falhas`);
process.exit(fail ? 1 : 0);
