-- =====================================================================
-- RESERVA ATÔMICA DE ENVIO (Pipefy / Ramper) + QUEM ENVIOU + LINHA DO TEMPO
-- =====================================================================
-- Problema: a trava de hoje é "consulta, depois envia". Dois cliques, duas
-- abas ou um lote junto com um clique manual podem passar os dois pela
-- consulta e criar DOIS cards. A reserva abaixo é um UPDATE condicional único:
-- o Postgres trava a linha, e o segundo UPDATE reavalia o WHERE depois que o
-- primeiro termina — só UM consegue reservar. Só quem reserva chama a Edge.
--
-- Hora do SERVIDOR (now()), nunca do navegador: relógio de máquina errado não
-- pode encurtar nem esticar os 5 minutos.
--
-- EXPIRAÇÃO: Pipefy expira em 5 min. Ramper NÃO expira: uma falha ambígua
-- (5xx/timeout/sem resposta) deixa a carga travada até o master conferir no
-- Ramper e liberar (liberar_envio). Erro LIMPO libera na hora, nos dois.
--
-- ADITIVO: colunas novas, nullable, sem default (não reescreve a tabela) e
-- funções novas. Nada do que já é gravado muda.
-- =====================================================================
BEGIN;

ALTER TABLE public.freight_calculations
    ADD COLUMN IF NOT EXISTS pipefy_envio_reservado_em  timestamptz,
    ADD COLUMN IF NOT EXISTS pipefy_envio_reservado_por text,
    ADD COLUMN IF NOT EXISTS pipefy_sent_by             text,
    ADD COLUMN IF NOT EXISTS ramper_envio_reservado_em  timestamptz,
    ADD COLUMN IF NOT EXISTS ramper_envio_reservado_por text,
    ADD COLUMN IF NOT EXISTS ramper_sent_by             text;

COMMENT ON COLUMN public.freight_calculations.pipefy_envio_reservado_em IS 'Reserva atômica do envio ao Pipefy (expira em 5 min). Só quem reserva chama a Edge.';
COMMENT ON COLUMN public.freight_calculations.pipefy_envio_reservado_por IS 'auth.uid() de quem reservou o envio ao Pipefy.';
COMMENT ON COLUMN public.freight_calculations.pipefy_sent_by IS 'auth.uid() de quem enviou ao Pipefy (gravado junto com pipefy_sent_at).';
COMMENT ON COLUMN public.freight_calculations.ramper_envio_reservado_em IS 'Reserva atômica do envio ao Ramper. NÃO expira: só sai com erro limpo ou liberação do master. Só quem reserva chama a Edge.';
COMMENT ON COLUMN public.freight_calculations.ramper_envio_reservado_por IS 'auth.uid() de quem reservou o envio ao Ramper.';
COMMENT ON COLUMN public.freight_calculations.ramper_sent_by IS 'auth.uid() de quem enviou ao Ramper (gravado junto com ramper_sent_at).';

-- ---------------------------------------------------------------------
-- reservar_envio(cotação, 'pipefy' | 'ramper') -> 'reservado' | 'ja_enviado'
--                                               | 'em_andamento' | 'nao_encontrada'
-- SECURITY INVOKER: roda com as permissões de quem chama (RLS fc_update).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reservar_envio(p_id text, p_destino text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
    n int;
    r record;
BEGIN
    IF p_destino = 'pipefy' THEN
        UPDATE public.freight_calculations
           SET pipefy_envio_reservado_em = now(), pipefy_envio_reservado_por = auth.uid()::text
         WHERE id = p_id
           AND pipefy_sent_at IS NULL AND pipefy_card_id IS NULL
           AND (pipefy_envio_reservado_em IS NULL OR pipefy_envio_reservado_em < now() - interval '5 minutes');
    ELSIF p_destino = 'ramper' THEN
        UPDATE public.freight_calculations
           SET ramper_envio_reservado_em = now(), ramper_envio_reservado_por = auth.uid()::text
         WHERE id = p_id
           AND ramper_sent_at IS NULL AND ramper_opportunity_id IS NULL
           -- Ramper: reserva NÃO expira. A Edge pode dar 5xx/timeout tendo
           -- criado a oportunidade, e o Ramper não tem consulta de duplicata
           -- confiável aqui. Fica travada até o master conferir e liberar.
           AND ramper_envio_reservado_em IS NULL;
    ELSE
        RAISE EXCEPTION 'destino inválido: %', p_destino;
    END IF;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n = 1 THEN RETURN 'reservado'; END IF;

    -- Não reservou: diz por quê, para a tela avisar certo.
    SELECT pipefy_sent_at, pipefy_card_id, ramper_sent_at, ramper_opportunity_id
      INTO r FROM public.freight_calculations WHERE id = p_id;
    IF NOT FOUND THEN RETURN 'nao_encontrada'; END IF;
    IF p_destino = 'pipefy' AND (r.pipefy_sent_at IS NOT NULL OR r.pipefy_card_id IS NOT NULL) THEN RETURN 'ja_enviado'; END IF;
    IF p_destino = 'ramper' AND (r.ramper_sent_at IS NOT NULL OR r.ramper_opportunity_id IS NOT NULL) THEN RETURN 'ja_enviado'; END IF;
    RETURN 'em_andamento';
END;
$$;

-- ---------------------------------------------------------------------
-- liberar_envio(cotação, destino): solta a reserva SEM ter enviado.
--   * quem reservou: depois de um erro LIMPO da Edge (não criou card);
--   * master: força a liberação de uma reserva presa (caso ambíguo).
-- Nunca solta o que já foi enviado. Devolve true se liberou.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.liberar_envio(p_id text, p_destino text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE n int;
BEGIN
    IF p_destino = 'pipefy' THEN
        UPDATE public.freight_calculations
           SET pipefy_envio_reservado_em = NULL, pipefy_envio_reservado_por = NULL
         WHERE id = p_id AND pipefy_sent_at IS NULL AND pipefy_card_id IS NULL
           AND pipefy_envio_reservado_em IS NOT NULL
           AND (pipefy_envio_reservado_por = auth.uid()::text OR public.is_master());
    ELSIF p_destino = 'ramper' THEN
        UPDATE public.freight_calculations
           SET ramper_envio_reservado_em = NULL, ramper_envio_reservado_por = NULL
         WHERE id = p_id AND ramper_sent_at IS NULL AND ramper_opportunity_id IS NULL
           AND ramper_envio_reservado_em IS NOT NULL
           AND (ramper_envio_reservado_por = auth.uid()::text OR public.is_master());
    ELSE
        RAISE EXCEPTION 'destino inválido: %', p_destino;
    END IF;
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n = 1;
END;
$$;

-- ---------------------------------------------------------------------
-- linha_do_tempo_cotacao(cotação): as AÇÕES, visíveis a todos.
-- cotacao_alteracao continua SÓ master (o detalhe campo a campo). Esta
-- função devolve só QUEM e QUANDO de cada registro, sem o conteúdo das
-- mudanças — por isso é SECURITY DEFINER, com a saída limitada a isto.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.linha_do_tempo_cotacao(p_id text)
RETURNS TABLE (evento text, por_nome text, em timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT CASE
             WHEN a.mudancas @> '[{"campo":"envio_pipefy"}]'::jsonb THEN 'envio_pipefy'
             WHEN a.mudancas @> '[{"campo":"envio_ramper"}]'::jsonb THEN 'envio_ramper'
             ELSE 'edicao'
           END,
           a.alterado_por_nome,
           a.alterado_em
      FROM public.cotacao_alteracao a
     WHERE a.cotacao_id = p_id
       AND auth.role() = 'authenticated'
     ORDER BY a.alterado_em;
$$;
REVOKE ALL ON FUNCTION public.linha_do_tempo_cotacao(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.linha_do_tempo_cotacao(text) TO authenticated;
REVOKE ALL ON FUNCTION public.reservar_envio(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reservar_envio(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.liberar_envio(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.liberar_envio(text, text) TO authenticated;

COMMIT;

-- Conferência
SELECT column_name FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'freight_calculations'
   AND column_name LIKE ANY (ARRAY['%reservado%', '%sent_by']) ORDER BY 1;
