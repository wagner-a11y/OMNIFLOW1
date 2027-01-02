-- =====================================================================
-- DEVOLVE A MARCA DE E-MAIL às cotações EM- que a perderam ao serem salvas
-- pela calculadora (bug corrigido em feat/fix-marca-email).
--
-- PROPOSTA. NÃO RODAR sem ordem explícita.
--
-- O vínculo vem do gmail_intake_log, que guardou no momento da criação do
-- card o número (cotacao_numero) e a mensagem (message_id) — exatamente o
-- que a gmail-intake gravou na cotação. A confiança é a mesma variável que
-- foi para freight_calculations.gmail_confianca naquela hora.
--
-- Toca SÓ as cotações que:
--   * têm número EM-;
--   * estão hoje SEM gmail_message_id e SEM origem_entrada (as que perderam);
--   * têm no log uma linha com cotacao_criada = true e o MESMO número.
-- Nenhuma outra coluna muda (updated_at/updated_by ficam como estão: isto
-- devolve metadado, não é edição de ninguém). A tabela não tem trigger.
--
-- Trava: se o número de linhas afetadas não for exatamente 23, aborta tudo.
-- =====================================================================

BEGIN;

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
    RAISE NOTICE 'OK: % cotações receberam a marca de e-mail de volta.', v_n;
END $$;

-- CONFERÊNCIA (esperado: 0 cotações EM- sem marca)
SELECT count(*) AS em_sem_marca
  FROM public.freight_calculations
 WHERE proposal_number LIKE 'EM-%' AND gmail_message_id IS NULL;

COMMIT;
