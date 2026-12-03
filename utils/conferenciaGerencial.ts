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
