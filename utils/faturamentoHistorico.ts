// =====================================================================
// HISTÓRICO DE FATURAMENTO POR MÊS — contas puras, sem rede e sem React
// =====================================================================
// Tudo aqui sai de duas tabelas do Supabase: faturamento_diario (CT-e do TMS por
// dia de emissão, BRT) e faturamento_ajuste_manual (NFS fora do TMS, por mês).
// Nenhuma chamada ao TMS. Ficam aqui, separadas da tela, para o `npm test`
// conferir os números de fechamento sem subir o app.
//
// O MÊS CORRENTE É ESPECIAL: o número grande da tela continua vindo de
// faturamento_cache (o mesmo de sempre), não da soma da série diária. Quem chama
// passa esse total em `atual`; os meses fechados usam a soma dos dias gravados.
// =====================================================================

export interface DiaFaturamento {
    dia: string;    // 'YYYY-MM-DD', data de emissão em BRT
    valor: number;
    ctes: number;
}

export interface ResumoMes {
    mes: string;              // 'YYYY-MM'
    tms: number;
    nfs: number;
    total: number;            // tms + nfs
    ctes: number;
    /** TMS ÷ CT-es. A NFS fica fora: não é CT-e. null quando não há CT-e. */
    ticket: number | null;
    /** % do total contra o mês anterior. null no mês em andamento e quando não há anterior. */
    varTotalPct: number | null;
    varTicketPct: number | null;
    emAndamento: boolean;
    diasGravados: number;
    /** Nada gravado: nem dia na série nem ajuste. */
    semDado: boolean;
}

export interface DiaDoMes {
    dia: string;
    numero: number;   // 1..31
    valor: number;
    ctes: number;
    hoje: boolean;
    futuro: boolean;
}

export interface DetalheMes {
    dias: DiaDoMes[];
    melhorDia: DiaDoMes | null;
    diasComEmissao: number;
    mediaPorDiaComEmissao: number | null;
}

export interface Ritmo {
    ateDia: number;          // dia do mês corrente até onde se compara
    ateDiaAnterior: number;  // no anterior: o mesmo dia, ou o último se o anterior é mais curto
    acumulado: number;
    acumuladoAnterior: number;
    diferenca: number;
    pct: number | null;
}

const ehMes = (s: string): boolean => /^\d{4}-\d{2}$/.test(s);

/** Dia corrente como 'YYYY-MM-DD' em America/Sao_Paulo (mesmo critério de mesCorrenteBRT). */
export const diaCorrenteBRT = (agora: Date = new Date()): string =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
        .format(agora);

/** 'YYYY-MM' do mês anterior. Aritmética em texto, sem Date, para não cair em fuso. */
export const mesAnterior = (mes: string): string => {
    const [a, m] = mes.split('-').map(Number);
    return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
};

export const mesSeguinte = (mes: string): string => {
    const [a, m] = mes.split('-').map(Number);
    return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
};

export const diasNoMes = (mes: string): number => {
    const [a, m] = mes.split('-').map(Number);
    return new Date(Date.UTC(a, m, 0)).getUTCDate();
};

/** 'novembro de 2026'. Meio do mês em UTC: nenhum fuso empurra para o mês vizinho. */
export const nomeMes = (mes: string): string => {
    const [a, m] = mes.split('-').map(Number);
    return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
        .format(new Date(Date.UTC(a, m - 1, 15)));
};

/** 'nov/26', para a tabela. */
export const nomeMesCurto = (mes: string): string => {
    const [a, m] = mes.split('-').map(Number);
    const curto = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' })
        .format(new Date(Date.UTC(a, m - 1, 15))).replace('.', '');
    return `${curto}/${String(a).slice(2)}`;
};

const pct = (atual: number, anterior: number): number | null =>
    anterior > 0 ? ((atual - anterior) / anterior) * 100 : null;

/**
 * Meses selecionáveis: do mês corrente para trás, até o mês mais antigo com dado
 * (dia gravado ou ajuste). Sem buraco na lista: um mês do meio sem nada aparece
 * e a tela diz que não há registro, em vez de pular calado.
 */
export const mesesDisponiveis = (dias: DiaFaturamento[], ajustes: Record<string, number>, mesAtual: string): string[] => {
    const candidatos = [...dias.map(d => d.dia.slice(0, 7)), ...Object.keys(ajustes)].filter(ehMes);
    const maisAntigo = candidatos.reduce((min, m) => (m < min ? m : min), mesAtual);
    const lista: string[] = [];
    for (let m = mesAtual; m >= maisAntigo; m = mesAnterior(m)) lista.push(m);
    return lista;
};

/**
 * Uma linha por mês, do mais recente para o mais antigo.
 *
 * `atual` é o faturamento_cache: no mês corrente ele manda no TMS e nos CT-es,
 * para a tabela não discordar do número grande logo acima dela. Se o cache não
 * leu (null), cai na soma da série.
 */
export const resumirMeses = (
    dias: DiaFaturamento[],
    ajustes: Record<string, number>,
    mesAtual: string,
    atual: { total: number | null; ctes: number | null } | null,
): ResumoMes[] => {
    const porMes = new Map<string, { tms: number; ctes: number; dias: number }>();
    for (const d of dias) {
        const mes = d.dia.slice(0, 7);
        const acc = porMes.get(mes) ?? { tms: 0, ctes: 0, dias: 0 };
        acc.tms += d.valor;
        acc.ctes += d.ctes;
        acc.dias += 1;
        porMes.set(mes, acc);
    }

    const meses = mesesDisponiveis(dias, ajustes, mesAtual);
    // Monta do mais antigo para o mais novo: a variação precisa do anterior pronto.
    const crescente: ResumoMes[] = [];
    for (const mes of [...meses].reverse()) {
        const serie = porMes.get(mes);
        const emAndamento = mes === mesAtual;
        let tms = serie?.tms ?? 0;
        let ctes = serie?.ctes ?? 0;
        if (emAndamento && atual?.total != null) {
            tms = atual.total;
            ctes = atual.ctes ?? ctes;
        }
        const nfs = ajustes[mes] ?? 0;
        const total = tms + nfs;
        const ticket = ctes > 0 ? tms / ctes : null;
        const ant = crescente.length ? crescente[crescente.length - 1] : null;
        const comparavel = !emAndamento && ant !== null && !ant.semDado;
        crescente.push({
            mes, tms, nfs, total, ctes, ticket,
            varTotalPct: comparavel ? pct(total, ant.total) : null,
            varTicketPct: comparavel && ticket !== null && ant.ticket !== null ? pct(ticket, ant.ticket) : null,
            emAndamento,
            diasGravados: serie?.dias ?? 0,
            semDado: !serie && !nfs && !(emAndamento && atual?.total != null),
        });
    }
    return crescente.reverse();
};

/**
 * Todos os dias do mês, com zero onde não houve emissão. No mês corrente os dias
 * depois de hoje vêm marcados como futuros (barra tracejada, como na TV).
 */
export const detalharMes = (mes: string, dias: DiaFaturamento[], hoje: string): DetalheMes => {
    const doMes = new Map(dias.filter(d => d.dia.startsWith(`${mes}-`)).map(d => [d.dia, d]));
    const lista: DiaDoMes[] = [];
    for (let n = 1; n <= diasNoMes(mes); n++) {
        const dia = `${mes}-${String(n).padStart(2, '0')}`;
        const reg = doMes.get(dia);
        lista.push({ dia, numero: n, valor: reg?.valor ?? 0, ctes: reg?.ctes ?? 0, hoje: dia === hoje, futuro: dia > hoje });
    }
    const comEmissao = lista.filter(d => d.valor > 0);
    const melhorDia = comEmissao.reduce<DiaDoMes | null>((m, d) => (m === null || d.valor > m.valor ? d : m), null);
    const soma = comEmissao.reduce((a, d) => a + d.valor, 0);
    return {
        dias: lista,
        melhorDia,
        diasComEmissao: comEmissao.length,
        mediaPorDiaComEmissao: comEmissao.length ? soma / comEmissao.length : null,
    };
};

/**
 * Ritmo do mês corrente: acumulado de CT-e até hoje contra o acumulado do mês
 * anterior até o mesmo dia. Só série diária dos dois lados, e sem NFS: o ajuste é
 * um total de mês sem data, não dá para saber quanto dele "já tinha" no dia 10.
 * null quando o mês anterior não tem nenhum dia gravado.
 */
export const calcularRitmo = (mesAtual: string, hoje: string, dias: DiaFaturamento[]): Ritmo | null => {
    const ant = mesAnterior(mesAtual);
    const doAnterior = dias.filter(d => d.dia.startsWith(`${ant}-`));
    if (!doAnterior.length) return null;
    const ateDia = Number(hoje.slice(8, 10));
    const ateDiaAnterior = Math.min(ateDia, diasNoMes(ant));
    const limiteAtual = `${mesAtual}-${String(ateDia).padStart(2, '0')}`;
    const limiteAnt = `${ant}-${String(ateDiaAnterior).padStart(2, '0')}`;
    const acumulado = dias.filter(d => d.dia.startsWith(`${mesAtual}-`) && d.dia <= limiteAtual).reduce((a, d) => a + d.valor, 0);
    const acumuladoAnterior = doAnterior.filter(d => d.dia <= limiteAnt).reduce((a, d) => a + d.valor, 0);
    return {
        ateDia, ateDiaAnterior, acumulado, acumuladoAnterior,
        diferenca: acumulado - acumuladoAnterior,
        pct: pct(acumulado, acumuladoAnterior),
    };
};
