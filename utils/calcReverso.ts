/**
 * MODO REVERSO — "margem líquida alvo".
 *
 * Dado o valor que o cliente paga e a margem LÍQUIDA que se quer manter,
 * devolve quanto dá para pagar ao motorista.
 *
 * NÃO é um motor novo. Toda conta de preço, imposto e margem continua em
 * `calcularPreco` (motorPreco.ts) e `calcularCustosOcultos` (custosOcultos.ts),
 * chamados exatamente como a tela chama. Este módulo só PROCURA:
 *
 *   - O motor, no modo Tabelado, recebe o preço final fixo e uma margem de
 *     formação, e devolve o motorista. Os Custos Ocultos tiram comissão e
 *     antecipação e dão a margem líquida — a mesma da Conferência Gerencial
 *     (bruta − comissão − antecipação).
 *   - Mais margem de formação = menos motorista = mais margem líquida. É
 *     monótono, então busca binária na margem de formação acha o ponto em que
 *     a líquida bate o alvo.
 *
 * O "a pagar" que sai daqui, digitado no modo Calcular com a margem de
 * formação devolvida, dá o mesmo valor ao cliente e a mesma margem líquida
 * (o teste confere).
 *
 * Crédito presumido de ICMS fica de FORA: é ganho gerencial, só master, e não
 * entra na margem comercial que o reverso persegue.
 */

import { calcularPreco, type EntradaPreco, type ResultadoPreco } from './motorPreco';
import { calcularCustosOcultos, type CustosOcultosResultado } from './custosOcultos';

/** Entradas do motor que o reverso NÃO controla (pedágio, extras, seguro, ICMS, federais). */
export type BaseMotorReverso = Omit<EntradaPreco, 'baseFreight' | 'profitMargin' | 'modoTabelado' | 'valorFinalTabelado'>;

export interface EntradaReverso {
    /** Valor final que o cliente paga (R$). */
    valorCliente: number;
    /** Margem líquida alvo (%), sobre o valor do cliente. */
    margemAlvoPercent: number;
    base: BaseMotorReverso;
    /** Mesmos campos que a cotação passa aos Custos Ocultos. */
    prazoDias: string;
    comissaoPercent: string;
    taxasAntecipacao?: Record<string, number>;
    comissaoPadrao?: number;
    /** Piso ANTT da rota, como a tela já tem (anttFloor). null = sem piso disponível. */
    pisoAntt: number | null;
}

export interface PontoReverso {
    /** Margem de formação (%) que, no motor, leva a este motorista. É a que se digita no Calcular. */
    margemFormacaoPercent: number;
    /** O valor pago ao motorista neste ponto. */
    aPagar: number;
    margemLiquidaPercent: number;
    preco: ResultadoPreco;
    custos: CustosOcultosResultado;
}

export type StatusReverso =
    /** Valor do cliente zerado: nada a calcular. */
    | 'sem_valor'
    /** Nem pagando R$ 0 ao motorista a margem alvo é atingida. */
    | 'inviavel_preco'
    /** Bate a margem, mas o "a pagar" fica abaixo do piso ANTT. */
    | 'abaixo_piso'
    | 'ok';

export interface ResultadoReverso {
    status: StatusReverso;
    /** O ponto que bate a margem alvo. null quando inviável ou sem valor. */
    alvo: PontoReverso | null;
    /** Margem líquida pagando R$ 0 ao motorista: o teto teórico deste preço. */
    margemMaximaPercent: number | null;
    /** false quando a tela não tem piso: a conta sai, o alerta de piso é pulado. */
    pisoAvaliado: boolean;
    pisoAntt: number | null;
    /** O ponto pagando exatamente o piso. null sem piso. */
    noPiso: PontoReverso | null;
    /**
     * O que o "Aplicar no Calcular" leva para a tela: o a pagar ARREDONDADO ao
     * centavo (é o que cabe no campo Preço Base) e a margem de formação
     * recalculada para ESSE valor, para o Calcular reproduzir o valor do
     * cliente no centavo. A margem líquida dele difere do alvo só pelo
     * arredondamento (menos de 0,01 ponto). null quando não há ponto alvo.
     */
    aplicar: { baseFreight: number; margemFormacaoPercent: number; margemLiquidaPercent: number } | null;
}

/** Tolerância de centavo para comparar "a pagar" com o piso. */
const CENTAVO = 0.005;

/**
 * Acha x em (-∞, 100] com medir(x) = alvo, sendo medir CRESCENTE em x.
 * Começa em [0, 100] e abre o limite de baixo dobrando a distância até 100
 * (margens de formação negativas existem: preço alto e margem alvo baixa).
 */
const resolver = (alvo: number, medir: (x: number) => number): number => {
    let hi = 100;
    let lo = 0;
    for (let i = 0; i < 80 && medir(lo) > alvo; i++) lo = 100 - (100 - lo) * 2;
    for (let i = 0; i < 200; i++) {
        const meio = (lo + hi) / 2;
        if (meio === lo || meio === hi) break;
        if (medir(meio) < alvo) lo = meio; else hi = meio;
    }
    return (lo + hi) / 2;
};

export const calcularReverso = (e: EntradaReverso): ResultadoReverso => {
    const valor = Number(e.valorCliente) || 0;
    const pisoAntt = e.pisoAntt !== null && Number.isFinite(e.pisoAntt) && e.pisoAntt > 0 ? e.pisoAntt : null;
    const pisoAvaliado = pisoAntt !== null;

    if (valor <= 0) {
        return { status: 'sem_valor', alvo: null, margemMaximaPercent: null, pisoAvaliado, pisoAntt, noPiso: null, aplicar: null };
    }

    // Um ponto do motor: preço fixo no valor do cliente, margem de formação variando.
    const avaliar = (margemFormacaoPercent: number): PontoReverso => {
        const preco = calcularPreco({
            ...e.base,
            baseFreight: 0, // ignorado no Tabelado: o motorista sai da equação
            profitMargin: margemFormacaoPercent,
            modoTabelado: true,
            valorFinalTabelado: valor,
        });
        const custos = calcularCustosOcultos({
            receita: preco.finalFreight,
            custoTerceiro: preco.bfEfetivo,
            margemBrutaRS: preco.realProfitAmount,
            prazoDias: e.prazoDias,
            comissaoPercent: e.comissaoPercent,
            taxasAntecipacao: e.taxasAntecipacao,
            comissaoPadrao: e.comissaoPadrao,
        });
        return { margemFormacaoPercent, aPagar: preco.bfEfetivo, margemLiquidaPercent: custos.margemLiquidaPercent, preco, custos };
    };

    // Motorista cai quando a margem de formação sobe: medir = −motorista é crescente.
    const pontoComMotorista = (motorista: number): PontoReverso =>
        avaliar(resolver(-motorista, x => -avaliar(x).aPagar));

    const zero = pontoComMotorista(0);
    const margemMaximaPercent = zero.margemLiquidaPercent;
    const noPiso = pisoAntt !== null ? pontoComMotorista(pisoAntt) : null;

    // Margem alvo acima do teto (folga mínima para o resíduo numérico da busca).
    if (e.margemAlvoPercent > margemMaximaPercent + 1e-6) {
        return { status: 'inviavel_preco', alvo: null, margemMaximaPercent, pisoAvaliado, pisoAntt, noPiso, aplicar: null };
    }

    const alvo = avaliar(resolver(e.margemAlvoPercent, x => avaliar(x).margemLiquidaPercent));
    const abaixoPiso = pisoAntt !== null && alvo.aPagar < pisoAntt - CENTAVO;
    const centavos = Math.max(0, Math.round(alvo.aPagar * 100) / 100);
    const pontoAplicar = pontoComMotorista(centavos);
    const aplicar = {
        baseFreight: centavos,
        margemFormacaoPercent: pontoAplicar.margemFormacaoPercent,
        margemLiquidaPercent: pontoAplicar.margemLiquidaPercent,
    };

    return {
        status: abaixoPiso ? 'abaixo_piso' : 'ok',
        alvo,
        margemMaximaPercent,
        pisoAvaliado,
        pisoAntt,
        noPiso,
        aplicar,
    };
};
