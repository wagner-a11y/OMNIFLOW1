/**
 * CONFERÊNCIA GERENCIAL — visão interna, SÓ MASTER.
 *
 * Crédito presumido de ICMS: a empresa recupera uma fração (padrão 20%) do
 * ICMS destacado no frete. É GANHO interno: não muda o preço ao cliente, o PDF,
 * o Pipefy/Ramper nem a margem que o comercial vê (Real e Líquida ficam como
 * estão). Este módulo só LÊ o que o motor de preço e os Custos Ocultos já
 * calcularam — não existe caminho de volta.
 *
 *   ICMS do frete      = frete final × alíquota (calcData.icmsAmount)
 *   Ganho do crédito   = ICMS do frete × crédito%   (rota isenta → 0)
 *   Lucro gerencial    = lucro líquido + ganho
 *   Margem gerencial % = lucro gerencial ÷ frete final
 */

export const CREDITO_PRESUMIDO_PADRAO = 20;

export interface ConferenciaGerencialEntrada {
    /** Frete final ao cliente (calcData.finalFreight). */
    receita: number;
    /** ICMS do frete em R$ (calcData.icmsAmount). */
    icmsRS: number;
    /** Lucro líquido em R$ (custosOcultos.lucroLiquido). */
    lucroLiquidoRS: number;
    /** % do ICMS recuperado como crédito presumido. */
    creditoPresumidoPercent: number;
}

export interface ConferenciaGerencialResultado {
    creditoPresumidoPercent: number;
    ganhoCreditoRS: number;
    lucroGerencialRS: number;
    margemComercialPercent: number;
    margemGerencialPercent: number;
}

/** Percentual saneado: número finito entre 0 e 100; fora disso cai no padrão. */
export const normalizarCreditoPresumido = (v: unknown): number => {
    if (v === null || v === undefined || v === '') return CREDITO_PRESUMIDO_PADRAO;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : CREDITO_PRESUMIDO_PADRAO;
};

export const calcularConferenciaGerencial = (e: ConferenciaGerencialEntrada): ConferenciaGerencialResultado => {
    const receita = Number(e.receita) || 0;
    const icms = Math.max(0, Number(e.icmsRS) || 0);
    const liquido = Number(e.lucroLiquidoRS) || 0;
    const pct = normalizarCreditoPresumido(e.creditoPresumidoPercent);
    const ganhoCreditoRS = icms * (pct / 100);
    const lucroGerencialRS = liquido + ganhoCreditoRS;
    return {
        creditoPresumidoPercent: pct,
        ganhoCreditoRS,
        lucroGerencialRS,
        margemComercialPercent: receita > 0 ? (liquido / receita) * 100 : 0,
        margemGerencialPercent: receita > 0 ? (lucroGerencialRS / receita) * 100 : 0,
    };
};

// ---------------------------------------------------------------------
// FECHAMENTO: do frete final até a margem gerencial, linha a linha.
// Só reorganiza números que o motor e os Custos Ocultos já calcularam — a
// soma das linhas tem que bater com a margem bruta do motor (o teste confere),
// então nenhum item de receita ou custo fica escondido.
// ---------------------------------------------------------------------

export interface FechamentoEntrada {
    receita: number;          // calcData.finalFreight
    custoTerceiro: number;    // calcData.bfEfetivo
    pedagio: number;
    outrosCustos: number;     // extras + outros custos
    seguroCobrado: number;    // calcData.adValoremSelling (está dentro do preço)
    seguroApolice: number;    // calcData.adValoremCost (o que a margem já desconta)
    icms: number;             // calcData.icmsAmount
    federais: number;         // calcData.fedTaxesAmount
    comissao: number;         // custosOcultos.custoComissao
    antecipacao: number;      // custosOcultos.custoAntecipacao
    creditoPresumido: number; // conferência: ganhoCreditoRS
}

export type TipoLinhaFechamento = 'receita' | 'custo' | 'ganho' | 'subtotal';

export interface LinhaFechamento {
    label: string;
    valor: number;
    tipo: TipoLinhaFechamento;
}

export interface Fechamento {
    linhas: LinhaFechamento[];
    margemBruta: number;
    margemLiquida: number;
    margemGerencial: number;
    /** Cobrado do cliente − custo da apólice. */
    ganhoSeguro: number;
}

export const montarFechamento = (e: FechamentoEntrada): Fechamento => {
    const margemBruta = e.receita - e.custoTerceiro - e.pedagio - e.outrosCustos - e.seguroApolice - e.icms - e.federais;
    const margemLiquida = margemBruta - e.comissao - e.antecipacao;
    const margemGerencial = margemLiquida + e.creditoPresumido;
    const linhas: LinhaFechamento[] = [
        { label: 'Frete final ao cliente', valor: e.receita, tipo: 'receita' },
        { label: 'Pago ao terceiro (motorista)', valor: e.custoTerceiro, tipo: 'custo' },
        { label: 'Pedágio', valor: e.pedagio, tipo: 'custo' },
        { label: 'Outros custos e extras', valor: e.outrosCustos, tipo: 'custo' },
        { label: 'Custo do seguro (apólice)', valor: e.seguroApolice, tipo: 'custo' },
        { label: 'ICMS', valor: e.icms, tipo: 'custo' },
        { label: 'Impostos federais', valor: e.federais, tipo: 'custo' },
        { label: 'Margem bruta', valor: margemBruta, tipo: 'subtotal' },
        { label: 'Comissão', valor: e.comissao, tipo: 'custo' },
        { label: 'Antecipação', valor: e.antecipacao, tipo: 'custo' },
        { label: 'Margem líquida (comercial)', valor: margemLiquida, tipo: 'subtotal' },
        { label: 'Crédito presumido ICMS', valor: e.creditoPresumido, tipo: 'ganho' },
        { label: 'Margem gerencial', valor: margemGerencial, tipo: 'subtotal' },
    ];
    return { linhas, margemBruta, margemLiquida, margemGerencial, ganhoSeguro: e.seguroCobrado - e.seguroApolice };
};
