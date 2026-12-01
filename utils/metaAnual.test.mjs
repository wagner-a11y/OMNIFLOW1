// A conta mora em supabase/functions/_shared/metaAnual.ts porque a Edge Function
// (Deno) usa a mesma. O teste fica aqui para entrar no `npm test`.
import {
    lerMetaAnualConfig, calcularMetaAnual, diasUteisRestantesNoMes, GANCHO_PADRAO,
} from '../supabase/functions/_shared/metaAnual.ts';

let ok = 0, falhas = 0;
const eq = (nome, achado, esperado) => {
    const a = JSON.stringify(achado), e = JSON.stringify(esperado);
    if (a === e) { ok++; } else { falhas++; console.error(`FALHOU: ${nome}\n  esperado: ${e}\n  achado:   ${a}`); }
};
const r2 = (n) => Math.round(n * 100) / 100;

// Linha de system_config como a migration grava.
const linha = {
    meta_anual_ativa: true,
    meta_anual_valor: '24000000',   // numeric chega como texto pelo PostgREST
    meta_anual_meses_fixos: {
        '2026-01': 1303689.49, '2026-02': 992467.40, '2026-03': 1525376.90, '2026-04': 2132082.94,
        '2026-05': 1541884.96, '2026-06': 1704356.35, '2026-07': 1796509.26, '2026-08': 2418356.60,
        '2026-09': 2857617.07, '2026-10': 2758866.99, '2026-11': 2562149.44,
    },
    meta_anual_gancho: 'Se dezembro repetir novembro, a meta vira.',
};
const cfg = lerMetaAnualConfig(linha);

// ---------- 1. números de conferência ----------
const inicio = calcularMetaAnual(cfg, '2026-12', '2026-12-01', 0);
eq('acumulado jan-nov', r2(inicio.acumuladoFixos), 21593357.40);
eq('falta no início de dez', r2(inicio.falta), 2406642.60);
eq('percentual', r2(inicio.percentual), 89.97);
eq('dezembro entra ao vivo', inicio.mesAoVivo, '2026-12');

// ---------- 2. dezembro ao vivo reduz o falta na mesma medida ----------
const dez1 = calcularMetaAnual(cfg, '2026-12', '2026-12-01', 23413.48);
const dez2 = calcularMetaAnual(cfg, '2026-12', '2026-12-01', 23413.48 + 150000);
eq('dez ao vivo entra no acumulado', r2(dez1.acumulado), r2(21593357.40 + 23413.48));
eq('falta cai exatamente o que dezembro subiu', r2(dez1.falta - dez2.falta), 150000);
eq('falta com dez ao vivo', r2(dez1.falta), r2(2406642.60 - 23413.48));
// Mês corrente já fixado pelo master: não soma duas vezes.
const fixado = lerMetaAnualConfig({ ...linha, meta_anual_meses_fixos: { ...linha.meta_anual_meses_fixos, '2026-12': 100 } });
eq('mês nos fixos não entra ao vivo', [calcularMetaAnual(fixado, '2026-12', '2026-12-10', 999999).mesAoVivo, r2(calcularMetaAnual(fixado, '2026-12', '2026-12-10', 999999).acumulado)], [null, r2(21593357.40 + 100)]);
// Virou o ano: janeiro de 2027 não é desta meta.
eq('outro ano não entra ao vivo', calcularMetaAnual(cfg, '2027-01', '2027-01-05', 500000).valorAoVivo, 0);

// ---------- 3. dias úteis de dez/2026 ----------
// 01/12/2026 é terça. Seg-sex de 01 a 31 = 23; menos 25/12 (sexta, Natal) = 22.
eq('dias úteis a partir de 01/12', diasUteisRestantesNoMes('2026-12-01'), 22);
eq('dias úteis a partir de 24/12 (24, 28, 29, 30, 31)', diasUteisRestantesNoMes('2026-12-24'), 5);
eq('sábado 26/12 -> 28 a 31', diasUteisRestantesNoMes('2026-12-26'), 4);
eq('31/12 (quinta) conta o próprio dia', diasUteisRestantesNoMes('2026-12-31'), 1);
eq('R$ por dia útil no dia 1', r2(inicio.porDiaUtil), r2(2406642.60 / 22));
eq('dias úteis no cálculo', inicio.diasUteisRestantes, 22);

// ---------- 4. desligado ----------
eq('ativa=false é lido como desligado', lerMetaAnualConfig({ ...linha, meta_anual_ativa: false }).ativa, false);
eq('coluna ausente (migration não rodou) -> null', lerMetaAnualConfig({ pis: 0.65 }), null);
eq('linha nula -> null', lerMetaAnualConfig(null), null);
eq('meta zero -> null', lerMetaAnualConfig({ ...linha, meta_anual_valor: 0 }), null);
eq('ativa só com true de verdade', lerMetaAnualConfig({ ...linha, meta_anual_ativa: 'true' }).ativa, false);

// ---------- 5. meta batida ----------
const batida = calcularMetaAnual(cfg, '2026-12', '2026-12-20', 2406642.60 + 312345.67);
eq('batida', batida.batida, true);
eq('excedente', r2(batida.excedente), 312345.67);
eq('falta zera, nunca negativo', batida.falta, 0);
eq('R$ por dia útil vira 0', batida.porDiaUtil, 0);
eq('percentual passa de 100', batida.percentual > 100, true);
const exata = calcularMetaAnual(cfg, '2026-12', '2026-12-20', r2(24000000 - 21593357.40));
eq('bater no centavo conta como batida', [exata.batida, r2(exata.excedente)], [true, 0]);

// ---------- leitura tolerante ----------
eq('gancho vazio -> padrão', lerMetaAnualConfig({ ...linha, meta_anual_gancho: '  ' }).gancho, GANCHO_PADRAO);
eq('chave torta nos fixos é ignorada', Object.keys(lerMetaAnualConfig({ ...linha, meta_anual_meses_fixos: { '2026-13': 5, 'nov': 1, '2026-11': 'x', '2026-10': '10.5' } }).mesesFixos), ['2026-10']);
eq('fixos que não são objeto -> vazio', lerMetaAnualConfig({ ...linha, meta_anual_meses_fixos: [1, 2] }).mesesFixos, {});

console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
