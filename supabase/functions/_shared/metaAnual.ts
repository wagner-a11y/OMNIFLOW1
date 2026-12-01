// =====================================================================
// META ANUAL — conta pura, a MESMA no Dashboard, no Painel TV e no teste
// =====================================================================
// Sem import, sem I/O, sem Deno e sem DOM: este arquivo é importado pelo app
// (Vite), pela Edge Function get-faturamento-publico (Deno) e pelo `npm test`.
// Um lugar só para a conta é o que garante que a parede e o Dashboard mostram o
// mesmo "falta".
//
// DE ONDE VEM CADA PARTE
//   * meses fechados: system_config.meta_anual_meses_fixos, digitados pelo
//     master ({"2026-01": 1303689.49, ...}). Número do financeiro, não do TMS.
//   * mês corrente AO VIVO: o mesmo total do painel do mês (TMS do cache + NFS
//     do mês). Entra só se o mês corrente NÃO estiver nos fixos (senão contaria
//     duas vezes) e for do mesmo ano da meta (em janeiro do ano seguinte o mês
//     ao vivo seria de outra meta).
//
// DATAS SÃO RÓTULOS 'YYYY-MM-DD' / 'YYYY-MM' em BRT, vindos de quem chama.
// Aritmética com Date.UTC é calendário, não fuso — mesmo método da semana.ts.
// =====================================================================

export interface MetaAnualConfig {
    ativa: boolean;
    valor: number;
    /** 'YYYY-MM' -> faturamento fechado daquele mês. */
    mesesFixos: Record<string, number>;
    gancho: string;
}

export interface MetaAnualCalculo {
    valor: number;
    acumuladoFixos: number;
    /** Mês somado ao vivo ('YYYY-MM') ou null quando nenhum entra. */
    mesAoVivo: string | null;
    valorAoVivo: number;
    acumulado: number;
    /** Quanto falta. Nunca negativo: passou da meta, vira `excedente`. */
    falta: number;
    excedente: number;
    /** acumulado ÷ meta × 100, sem teto (passa de 100 quando bate). */
    percentual: number;
    batida: boolean;
    diasUteisRestantes: number;
    /** falta ÷ dias úteis restantes; 0 quando não sobra dia útil ou não falta nada. */
    porDiaUtil: number;
    gancho: string;
}

export const GANCHO_PADRAO = 'Se dezembro repetir novembro, a meta vira.';

export const PREMIOS: ReadonlyArray<{ emoji: string; nome: string }> = [
    { emoji: '📺', nome: 'TV 50"' },
    { emoji: '🚲', nome: 'Bicicleta elétrica' },
    { emoji: '🏖️', nome: 'Viagem pro Nordeste' },
];

/**
 * Feriados nacionais de data fixa ('MM-DD'). Os móveis (Carnaval, Sexta-feira
 * Santa, Corpus Christi) não caem em dezembro, que é o mês desta campanha; se a
 * meta virar recorrente, entram aqui por ano.
 */
const FERIADOS_FIXOS = new Set(['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']);

const ehMes = (s: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/**
 * Lê as colunas meta_anual_* de uma linha de system_config. Tolerante de
 * propósito: coluna ausente (migration não rodou), valor torto ou meta <= 0
 * devolvem null, e quem chama trata como "painel desligado" — nunca quebra.
 */
export const lerMetaAnualConfig = (linha: Record<string, unknown> | null | undefined): MetaAnualConfig | null => {
    if (!linha) return null;
    const valor = Number(linha.meta_anual_valor);
    if (!Number.isFinite(valor) || valor <= 0) return null;
    const bruto = linha.meta_anual_meses_fixos;
    const mesesFixos: Record<string, number> = {};
    if (bruto && typeof bruto === 'object' && !Array.isArray(bruto)) {
        for (const [mes, v] of Object.entries(bruto as Record<string, unknown>)) {
            const n = Number(v);
            if (ehMes(mes) && Number.isFinite(n)) mesesFixos[mes] = n;
        }
    }
    const gancho = typeof linha.meta_anual_gancho === 'string' && linha.meta_anual_gancho.trim()
        ? linha.meta_anual_gancho.trim()
        : GANCHO_PADRAO;
    return { ativa: linha.meta_anual_ativa === true, valor, mesesFixos, gancho };
};

const partes = (ymd: string): [number, number, number] => {
    const [a, m, d] = ymd.split('-').map(Number);
    return [a, m, d];
};

/**
 * Dias úteis de HOJE (inclusive) até o fim do mês: segunda a sexta, fora os
 * feriados nacionais fixos. Hoje conta porque o faturamento de hoje ainda está
 * entrando no "acumulado" ao vivo.
 */
export const diasUteisRestantesNoMes = (hoje: string): number => {
    const [a, m, d] = partes(hoje);
    const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
    let n = 0;
    for (let dia = d; dia <= ultimo; dia++) {
        const dow = new Date(Date.UTC(a, m - 1, dia)).getUTCDay();
        const mmdd = `${String(m).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
        if (dow !== 0 && dow !== 6 && !FERIADOS_FIXOS.has(mmdd)) n++;
    }
    return n;
};

/**
 * @param faturamentoMesAtual o MESMO número do painel do mês: TMS + NFS do mês corrente.
 * @param mesAtual 'YYYY-MM' (BRT)
 * @param hoje 'YYYY-MM-DD' (BRT)
 */
export const calcularMetaAnual = (
    cfg: MetaAnualConfig,
    mesAtual: string,
    hoje: string,
    faturamentoMesAtual: number,
): MetaAnualCalculo => {
    const fixos = Object.entries(cfg.mesesFixos);
    const acumuladoFixos = fixos.reduce((s, [, v]) => s + v, 0);
    // Ano da meta = ano dos meses fixos (o mais recente, se houver mais de um).
    const anoMeta = fixos.reduce((ano, [mes]) => (mes.slice(0, 4) > ano ? mes.slice(0, 4) : ano), '');
    const mesmoAno = anoMeta === '' || mesAtual.slice(0, 4) === anoMeta;
    const entraAoVivo = mesmoAno && !(mesAtual in cfg.mesesFixos);
    const valorAoVivo = entraAoVivo && Number.isFinite(faturamentoMesAtual) ? faturamentoMesAtual : 0;
    const acumulado = acumuladoFixos + valorAoVivo;
    const falta = Math.max(0, cfg.valor - acumulado);
    const diasUteisRestantes = entraAoVivo ? diasUteisRestantesNoMes(hoje) : 0;
    return {
        valor: cfg.valor,
        acumuladoFixos,
        mesAoVivo: entraAoVivo ? mesAtual : null,
        valorAoVivo,
        acumulado,
        falta,
        excedente: Math.max(0, acumulado - cfg.valor),
        percentual: (acumulado / cfg.valor) * 100,
        batida: acumulado >= cfg.valor,
        diasUteisRestantes,
        porDiaUtil: diasUteisRestantes > 0 && falta > 0 ? falta / diasUteisRestantes : 0,
        gancho: cfg.gancho,
    };
};
