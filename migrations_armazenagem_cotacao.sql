-- =====================================================================
-- CALCULADORA DE ARMAZENAGEM E REENTREGA — v2: cotações salvas
-- NÃO RODAR sem ordem explícita (simulação: armazenagem_cotacao_simulacao.sql).
--
-- Uma tabela NOVA. Nenhuma tabela existente é alterada.
--
-- Guarda as ENTRADAS (para reabrir e editar) e o RESULTADO calculado
-- completo (para reabrir CONGELADO, sem recalcular, mesmo que os
-- parâmetros mudem depois). Colunas soltas só para o que a lista e a
-- busca usam; o resto mora em jsonb.
--
-- GARANTIDO NO BANCO (trigger), não só na tela:
--   * número AR-AAAA-#### dado pelo banco, por ano, sem colisão (lock);
--   * autoria e datas vêm de auth.uid()/now(); o cliente não forja;
--   * número, criador e data de criação não mudam no UPDATE;
--   * editar: só o criador ou o master (policy);
--   * lixeira (deleted_at): só o criador ou o master; DELETE físico não
--     existe (sem policy, privilégio revogado);
--   * versao +1 a cada UPDATE: a tela grava com .eq('versao', v) e, se
--     outra pessoa salvou antes, não sobrescreve.
-- =====================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.armazenagem_cotacao (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    numero              text NOT NULL UNIQUE,          -- AR-2026-0001 (trigger)

    -- Identificação (não entra no cálculo; colunas porque a busca usa)
    cliente             text,
    rota                text,
    dt                  text,
    ro                  text,
    nf                  text,
    motorista           text,
    placa               text,

    -- ENTRADAS como digitadas. NULL = não informado (é o que gera o "Assumido").
    paletes_informados  numeric(10,3) CHECK (paletes_informados IS NULL OR paletes_informados >= 0),
    m3_informado        numeric(12,3) CHECK (m3_informado IS NULL OR m3_informado >= 0),
    frete_retorno       numeric(12,2) CHECK (frete_retorno IS NULL OR frete_retorno >= 0),
    frete_reentrega     numeric(12,2) CHECK (frete_reentrega IS NULL OR frete_reentrega >= 0),
    dias                numeric(8,2)  CHECK (dias IS NULL OR dias >= 0),
    margem_percent      numeric(6,3) NOT NULL,         -- margem USADA (editável), ex.: 15.000
    imposto_percent     numeric(6,3) NOT NULL,         -- total usado, ex.: 21.250

    -- Fotografia dos parâmetros usados (manuseio, R$/palete/dia, m³/palete,
    -- impostos detalhados...). Reabrir usa ESTES, não os atuais.
    parametros          jsonb NOT NULL,
    -- Resultado completo: paletes, dias, linhas [{id, rotulo, custo, valor}],
    -- preço, sugestão, assumido[], controle {custo, margem, imposto, preço}.
    resultado           jsonb NOT NULL,
    versao_calculo      text NOT NULL,                 -- ex.: 'armazenagem-v2'

    -- Copiado do resultado para a lista/busca/ordenação
    paletes             integer NOT NULL CHECK (paletes >= 1),
    custo_total         numeric(12,2) NOT NULL CHECK (custo_total >= 0),
    preco_final         numeric(12,2) NOT NULL CHECK (preco_final >= 0),
    sugestao_envio      numeric(12,2) NOT NULL,

    -- Autoria (trigger)
    criado_por          uuid REFERENCES auth.users(id),
    criado_por_nome     text,
    criado_em           timestamptz NOT NULL DEFAULT now(),
    atualizado_por      uuid REFERENCES auth.users(id),
    atualizado_por_nome text,
    atualizado_em       timestamptz NOT NULL DEFAULT now(),
    versao              bigint NOT NULL DEFAULT 1,
    deleted_at          timestamptz,
    deleted_by          uuid REFERENCES auth.users(id),

    CONSTRAINT ac_tem_volume CHECK (coalesce(paletes_informados, 0) > 0 OR coalesce(m3_informado, 0) > 0),
    CONSTRAINT ac_faixas CHECK (margem_percent >= 0 AND imposto_percent >= 0 AND margem_percent + imposto_percent < 100),
    CONSTRAINT ac_resultado_forma CHECK (resultado ? 'linhas' AND jsonb_typeof(resultado->'linhas') = 'array'),
    CONSTRAINT ac_numero_forma CHECK (numero ~ '^AR-\d{4}-\d{4,}$')
);

CREATE INDEX IF NOT EXISTS ac_lista ON public.armazenagem_cotacao (criado_em DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS ac_lixeira ON public.armazenagem_cotacao (deleted_at DESC) WHERE deleted_at IS NOT NULL;

-- ---------------------------------------------------------------------
-- Trigger: número, autoria, versão, lixeira
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.armazenagem_cotacao_antes_gravar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_ano  int := extract(year FROM (now() AT TIME ZONE 'America/Sao_Paulo'))::int;
    v_seq  int;
    v_nome text;
BEGIN
    SELECT name INTO v_nome FROM public.profiles WHERE id = auth.uid();

    IF TG_OP = 'INSERT' THEN
        -- Um número por vez: sem isso, dois salvamentos simultâneos pegariam o mesmo max+1.
        PERFORM pg_advisory_xact_lock(hashtext('armazenagem_cotacao_numero'));
        SELECT coalesce(max(substring(numero FROM '^AR-\d{4}-(\d+)$')::int), 0) + 1 INTO v_seq
          FROM public.armazenagem_cotacao
         WHERE numero LIKE 'AR-' || v_ano || '-%';
        NEW.numero := 'AR-' || v_ano || '-' || lpad(v_seq::text, 4, '0');
        NEW.criado_por := auth.uid();
        NEW.criado_por_nome := v_nome;
        NEW.criado_em := now();
        NEW.versao := 1;
        NEW.deleted_at := NULL;
        NEW.deleted_by := NULL;
    ELSE
        NEW.numero := OLD.numero;
        NEW.criado_por := OLD.criado_por;
        NEW.criado_por_nome := OLD.criado_por_nome;
        NEW.criado_em := OLD.criado_em;
        NEW.versao := OLD.versao + 1;
        IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
            IF NOT (public.is_master() OR OLD.criado_por = auth.uid()) THEN
                RAISE EXCEPTION 'SO_DONO_OU_MASTER: só quem criou ou o master manda para a lixeira ou restaura.';
            END IF;
            NEW.deleted_by := CASE WHEN NEW.deleted_at IS NULL THEN NULL ELSE auth.uid() END;
        ELSE
            NEW.deleted_by := OLD.deleted_by;
        END IF;
    END IF;
    NEW.atualizado_por := auth.uid();
    NEW.atualizado_por_nome := v_nome;
    NEW.atualizado_em := now();
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS armazenagem_cotacao_antes_gravar ON public.armazenagem_cotacao;
CREATE TRIGGER armazenagem_cotacao_antes_gravar BEFORE INSERT OR UPDATE ON public.armazenagem_cotacao
    FOR EACH ROW EXECUTE FUNCTION public.armazenagem_cotacao_antes_gravar();

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
ALTER TABLE public.armazenagem_cotacao ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ac_sel ON public.armazenagem_cotacao;
DROP POLICY IF EXISTS ac_ins ON public.armazenagem_cotacao;
DROP POLICY IF EXISTS ac_upd ON public.armazenagem_cotacao;

-- Todos leem (igual a freight_calculations: o histórico é do time).
CREATE POLICY ac_sel ON public.armazenagem_cotacao FOR SELECT TO authenticated USING (true);
-- Qualquer autenticado cria; a autoria é forçada pelo trigger.
CREATE POLICY ac_ins ON public.armazenagem_cotacao FOR INSERT TO authenticated WITH CHECK (true);
-- Edita só quem criou ou o master.
CREATE POLICY ac_upd ON public.armazenagem_cotacao FOR UPDATE TO authenticated
    USING (criado_por = auth.uid() OR public.is_master())
    WITH CHECK (criado_por = auth.uid() OR public.is_master());
-- Sem policy de DELETE: apagar é lixeira (deleted_at).

REVOKE ALL ON public.armazenagem_cotacao FROM anon;
REVOKE DELETE, TRUNCATE ON public.armazenagem_cotacao FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.armazenagem_cotacao TO authenticated;
REVOKE ALL ON FUNCTION public.armazenagem_cotacao_antes_gravar() FROM PUBLIC, anon, authenticated;

COMMIT;
