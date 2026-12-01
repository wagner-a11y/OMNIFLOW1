-- =====================================================================
-- META ANUAL 2026 — painel inverso ("quanto falta"), campanha de dezembro
-- =====================================================================
-- Colunas novas em system_config (linha id = 'default'). Tabela nova NÃO:
-- é configuração, e system_config já é onde o master edita configuração.
--
-- RLS: nada a fazer. As policies de system_config (migrations_rls_stage_d.sql)
-- valem para a linha inteira: SELECT para authenticated, INSERT/UPDATE só
-- is_master(). Colunas novas herdam isso. A TV lê pela get-faturamento-publico
-- (service_role atrás do token), nunca direto.
--
-- O painel nasce DESLIGADO. O master liga em Configurações, sem deploy.
--
-- meta_anual_meses_fixos: jan-nov/2026 FECHADOS, números do financeiro.
-- Dezembro NÃO entra aqui: ele é somado ao vivo (TMS + NFS do mês).
-- Se o master um dia gravar '2026-12' aqui, o app para de somar o ao vivo
-- (para não contar duas vezes) — é o jeito de "congelar" dezembro no fechamento.
--
-- Idempotente: seguro rodar mais de uma vez. O UPDATE só preenche o que está
-- vazio, então rodar de novo não desfaz o que o master já editou.
-- =====================================================================

ALTER TABLE public.system_config
    ADD COLUMN IF NOT EXISTS meta_anual_ativa       boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS meta_anual_valor       numeric,
    ADD COLUMN IF NOT EXISTS meta_anual_meses_fixos jsonb,
    ADD COLUMN IF NOT EXISTS meta_anual_gancho      text;

COMMENT ON COLUMN public.system_config.meta_anual_ativa IS
    'Liga/desliga o painel da meta anual no Dashboard e no Painel TV, sem deploy.';
COMMENT ON COLUMN public.system_config.meta_anual_valor IS
    'Meta anual de faturamento (R$). Painel inverso: mostra quanto falta.';
COMMENT ON COLUMN public.system_config.meta_anual_meses_fixos IS
    'Meses fechados {"YYYY-MM": valor}. O mes corrente NAO entra: e somado ao vivo (TMS + NFS).';
COMMENT ON COLUMN public.system_config.meta_anual_gancho IS
    'Frase de campanha exibida no painel. Vazio = texto padrao.';

UPDATE public.system_config
   SET meta_anual_valor = 24000000
 WHERE id = 'default' AND meta_anual_valor IS NULL;

UPDATE public.system_config
   SET meta_anual_meses_fixos = '{
        "2026-01": 1303689.49, "2026-02":  992467.40, "2026-03": 1525376.90,
        "2026-04": 2132082.94, "2026-05": 1541884.96, "2026-06": 1704356.35,
        "2026-07": 1796509.26, "2026-08": 2418356.60, "2026-09": 2857617.07,
        "2026-10": 2758866.99, "2026-11": 2562149.44
       }'::jsonb
 WHERE id = 'default' AND meta_anual_meses_fixos IS NULL;

UPDATE public.system_config
   SET meta_anual_gancho = 'Se dezembro repetir novembro, a meta vira.'
 WHERE id = 'default' AND meta_anual_gancho IS NULL;

-- =====================================================================
-- CONFERÊNCIA — rode junto e confira.
-- ESPERADO: ativa = false, valor = 24000000, meses = 11,
--           acumulado = 21593357.40, falta = 2406642.60, pct = 89.97
-- =====================================================================
SELECT meta_anual_ativa AS ativa,
       meta_anual_valor AS valor,
       (SELECT count(*) FROM jsonb_each(meta_anual_meses_fixos)) AS meses,
       (SELECT sum(value::numeric) FROM jsonb_each_text(meta_anual_meses_fixos)) AS acumulado,
       meta_anual_valor - (SELECT sum(value::numeric) FROM jsonb_each_text(meta_anual_meses_fixos)) AS falta,
       round((SELECT sum(value::numeric) FROM jsonb_each_text(meta_anual_meses_fixos)) / meta_anual_valor * 100, 2) AS pct
  FROM public.system_config
 WHERE id = 'default';
