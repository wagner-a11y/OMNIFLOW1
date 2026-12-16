/**
 * Relatório do frete que vai na NOTA da oportunidade do Ramper (campo history).
 *
 * É gerado no momento do ENVIO, a partir da cotação e da configuração daquele
 * instante, e gravado como TEXTO pronto: a nota é o snapshot. Não há coluna
 * nova — se a configuração mudar depois, a nota continua dizendo o que valia
 * quando a carga foi para o Ramper, que é o que a análise de perda precisa.
 *
 * FORA DE PROPÓSITO: crédito presumido de ICMS e margem gerencial. São só do
 * master e o Ramper é visto pelo comercial inteiro.
 */

/** ANTT = cotado pelo piso/Qualp (veículo pesado). TABELADO = tabela, utilitário ou FAST. */
export type ModoCotacao = 'ANTT' | 'TABELADO';

export interface DadosRelatorioFrete {
    origem: string;
    destino: string;
    veiculo: string;
    modo: ModoCotacao;
    precoCliente: number;
    /** A pagar ao terceiro. */
    custoCompra: number;
    /** Só conta quando modo = ANTT. null = não calculado. */
    pisoAntt: number | null;
    pedagio: number;
    seguro: number;
    /** Margem líquida em R$ (já descontados impostos, comissão e antecipação). */
    margemLiquida: number;
    /**
     * true = o número acima é o SPREAD BRUTO (preço − custo), como no FAST e nas
     * Demais Plantas, que não gravam impostos. Só troca o rótulo; o valor é o mesmo.
     */
    margemEhSpread?: boolean;
    /** epoch ms, ISO ou Date. */
    dataCotacao: number | string | Date;
}

const brl = (v: number): string =>
    `R$ ${(Number.isFinite(v) ? v : 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const pct = (v: number): string =>
    `${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

/** dd/mm/aaaa no fuso de São Paulo, igual em qualquer máquina. */
export function dataBr(d: number | string | Date): string {
    const dt = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dt.getTime())) return '—';
    return new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric',
    }).format(dt);
}

export function textoRelatorioFrete(d: DadosRelatorioFrete): string {
    const antt = d.modo === 'ANTT';
    const linhaPiso = !antt
        ? 'Tabelado — sem piso ANTT'
        : d.pisoAntt !== null && d.pisoAntt > 0
            ? `Piso ANTT: ${brl(d.pisoAntt)}`
            : 'Piso ANTT: não calculado';
    // Custo vs piso: só com piso de verdade (ANTT). Usa os MESMOS números da
    // nota. Abaixo do piso leva ⚠: pagar abaixo do piso ANTT é irregular.
    const temPiso = antt && d.pisoAntt !== null && d.pisoAntt > 0;
    const linhaCustoVsPiso = (() => {
        if (!temPiso || d.pisoAntt === null) return null;
        const p = ((d.custoCompra - d.pisoAntt) / d.pisoAntt) * 100;
        return p >= 0
            ? `Custo vs piso ANTT: +${pct(p)} acima`
            : `Custo vs piso ANTT: −${pct(-p)} abaixo ⚠`;
    })();
    const margemPct = d.precoCliente > 0 ? ` (${pct((d.margemLiquida / d.precoCliente) * 100)})` : '';
    return [
        'RELATÓRIO DO FRETE',
        `Rota: ${d.origem || '—'} → ${d.destino || '—'} | Veículo: ${d.veiculo || '—'}`,
        `Como cotamos: ${antt ? 'ANTT/Qualp' : 'Tabelado'}`,
        `Preço ao cliente: ${brl(d.precoCliente)}`,
        `Custo de compra (a pagar): ${brl(d.custoCompra)}`,
        linhaPiso,
        ...(linhaCustoVsPiso ? [linhaCustoVsPiso] : []),
        `Pedágio: ${brl(d.pedagio)}`,
        `Seguro: ${brl(d.seguro)}`,
        `${d.margemEhSpread ? 'Margem (spread tabelado, sem impostos)' : 'Margem líquida'}: ${brl(d.margemLiquida)}${margemPct}`,
        `Data da cotação: ${dataBr(d.dataCotacao)}`,
    ].join('\n');
}
