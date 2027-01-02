-- SIMULAÇÃO de fix_marca_email_23.sql. Termina em RAISE EXCEPTION: nada grava.
BEGIN;

-- Fotografia da tabela INTEIRA antes.
CREATE TEMP TABLE sim_antes ON COMMIT DROP AS
SELECT id, to_jsonb(f) AS linha FROM public.freight_calculations f;

CREATE TEMP TABLE sim_alvos ON COMMIT DROP AS
SELECT f.id FROM public.freight_calculations f
  JOIN public.gmail_intake_log l ON l.cotacao_criada AND l.cotacao_numero = f.proposal_number
 WHERE f.proposal_number LIKE 'EM-%' AND f.gmail_message_id IS NULL AND f.origem_entrada IS NULL;

-- ===== o UPDATE, verbatim da proposta =====
DO $$
DECLARE
    v_n int;
BEGIN
    UPDATE public.freight_calculations f
       SET origem_entrada   = 'email',
           gmail_message_id = l.message_id,
           gmail_confianca  = l.confianca
      FROM public.gmail_intake_log l
     WHERE l.cotacao_criada = true
       AND l.cotacao_numero = f.proposal_number
       AND f.proposal_number LIKE 'EM-%'
       AND f.gmail_message_id IS NULL
       AND f.origem_entrada IS NULL;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 23 THEN
        RAISE EXCEPTION 'ABORTADO: esperava 23 cotações, o UPDATE tocaria %. Nada foi gravado.', v_n;
    END IF;
END $$;

DO $$
DECLARE r jsonb;
BEGIN
    SELECT jsonb_build_object(
        'linhas_na_tabela', (SELECT count(*) FROM sim_antes),
        'alvos', (SELECT count(*) FROM sim_alvos),
        -- Quais linhas mudaram, comparando a tabela inteira com a fotografia.
        'linhas_alteradas', (SELECT count(*) FROM public.freight_calculations f JOIN sim_antes a USING (id) WHERE to_jsonb(f) IS DISTINCT FROM a.linha),
        'alteradas_fora_dos_alvos', (SELECT count(*) FROM public.freight_calculations f JOIN sim_antes a USING (id) WHERE to_jsonb(f) IS DISTINCT FROM a.linha AND f.id NOT IN (SELECT id FROM sim_alvos)),
        'linhas_sumidas_ou_novas', (SELECT count(*) FROM sim_antes a FULL JOIN public.freight_calculations f USING (id) WHERE a.id IS NULL OR f.id IS NULL),
        -- Nos alvos, só as três colunas podem ter mudado.
        'alvos_com_outra_coluna_mudada', (SELECT count(*) FROM public.freight_calculations f JOIN sim_antes a USING (id)
            WHERE f.id IN (SELECT id FROM sim_alvos)
              AND (to_jsonb(f) - 'origem_entrada' - 'gmail_message_id' - 'gmail_confianca')
                  IS DISTINCT FROM (a.linha - 'origem_entrada' - 'gmail_message_id' - 'gmail_confianca')),
        'em_sem_marca_depois', (SELECT count(*) FROM public.freight_calculations WHERE proposal_number LIKE 'EM-%' AND gmail_message_id IS NULL),
        'indice_unico_ok', (SELECT count(*) = count(DISTINCT gmail_message_id) FROM public.freight_calculations WHERE gmail_message_id IS NOT NULL),
        'antes_depois', (SELECT jsonb_agg(jsonb_build_object(
                'numero', f.proposal_number, 'status', f.status,
                'antes', jsonb_build_object('origem', a.linha->'origem_entrada', 'msg', a.linha->'gmail_message_id', 'conf', a.linha->'gmail_confianca'),
                'depois', jsonb_build_object('origem', f.origem_entrada, 'msg', f.gmail_message_id, 'conf', f.gmail_confianca))
                ORDER BY f.proposal_number)
            FROM public.freight_calculations f JOIN sim_antes a USING (id) WHERE f.id IN (SELECT id FROM sim_alvos))
    ) INTO r;
    RAISE EXCEPTION 'SIMULACAO_DESFEITA %', r::text;
END $$;

ROLLBACK;
