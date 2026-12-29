-- =====================================================================
-- SIMULAÇÃO TRANSACIONAL — armazenagem_cotacao
-- Um único BEGIN ... ROLLBACK: a migração (migrations_armazenagem_cotacao.sql
-- verbatim, sem o BEGIN/COMMIT dela) + a bateria de casos. Nada persiste.
-- =====================================================================
BEGIN;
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

-- (BEGIN da migração removido: a simulação abre o seu)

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

-- (COMMIT da migração removido: a simulação termina em ROLLBACK)
-- =====================================================================
-- BATERIA DE CASOS — armazenagem_cotacao (roda DEPOIS da migração, na
-- mesma transação; o montador junta tudo e termina em ROLLBACK).
-- Atores reais de profiles: 1 master e 2 operadores ativos.
-- =====================================================================
CREATE TEMP TABLE sim_res (ordem int, caso text, status text, detalhe text) ON COMMIT DROP;
CREATE TEMP TABLE sim_ctx (chave text PRIMARY KEY, valor text) ON COMMIT DROP;

DO $sim$
DECLARE m uuid; o1 uuid; o2 uuid;
BEGIN
    SELECT id INTO m  FROM public.profiles WHERE role = 'master'   AND active IS DISTINCT FROM false ORDER BY created_at LIMIT 1;
    SELECT id INTO o1 FROM public.profiles WHERE role = 'operador' AND active IS DISTINCT FROM false ORDER BY created_at LIMIT 1;
    SELECT id INTO o2 FROM public.profiles WHERE role = 'operador' AND active IS DISTINCT FROM false AND id <> o1 ORDER BY created_at LIMIT 1;
    IF m IS NULL OR o1 IS NULL OR o2 IS NULL THEN RAISE EXCEPTION 'faltam atores (m=%, o1=%, o2=%)', m, o1, o2; END IF;
    INSERT INTO sim_ctx VALUES ('m', m), ('o1', o1), ('o2', o2),
        ('ano', extract(year FROM (now() AT TIME ZONE 'America/Sao_Paulo'))::int::text);
END $sim$;

-- ---- 1. numeração sequencial AR-AAAA-#### ----
DO $sim$
DECLARE o1 text := (SELECT valor FROM sim_ctx WHERE chave = 'o1'); ano text := (SELECT valor FROM sim_ctx WHERE chave = 'ano');
        n1 text; n2 text; n3 text; id1 uuid;
BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', o1, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    INSERT INTO public.armazenagem_cotacao (cliente, paletes_informados, frete_retorno, frete_reentrega, dias, margem_percent, imposto_percent, parametros, resultado, versao_calculo, paletes, custo_total, preco_final, sugestao_envio)
    VALUES ('SIM-A', 10, 800, 1200, 5, 15, 21.25, '{}', '{"linhas":[]}', 'armazenagem-v2', 10, 2500, 3921.57, 3950) RETURNING id, numero INTO id1, n1;
    INSERT INTO public.armazenagem_cotacao (cliente, m3_informado, margem_percent, imposto_percent, parametros, resultado, versao_calculo, paletes, custo_total, preco_final, sugestao_envio)
    VALUES ('SIM-B', 5.7, 15, 21.25, '{}', '{"linhas":[]}', 'armazenagem-v2', 3, 90, 141.18, 150) RETURNING numero INTO n2;
    INSERT INTO public.armazenagem_cotacao (cliente, paletes_informados, margem_percent, imposto_percent, parametros, resultado, versao_calculo, paletes, custo_total, preco_final, sugestao_envio)
    VALUES ('SIM-C', 1, 15, 21.25, '{}', '{"linhas":[]}', 'armazenagem-v2', 1, 30, 47.06, 50) RETURNING numero INTO n3;
    RESET ROLE;
    INSERT INTO sim_ctx VALUES ('rowA', id1);
    INSERT INTO sim_res VALUES (1, 'numeração sequencial (3 inserts)',
        CASE WHEN n1 = 'AR-'||ano||'-0001' AND n2 = 'AR-'||ano||'-0002' AND n3 = 'AR-'||ano||'-0003' THEN 'PASS' ELSE 'FALHOU' END,
        n1 || ', ' || n2 || ', ' || n3);
EXCEPTION WHEN OTHERS THEN RESET ROLE; INSERT INTO sim_res VALUES (1, 'numeração sequencial', 'FALHOU', SQLERRM);
END $sim$;

-- ---- 2. contador por ano: um número de 2025 não empurra o de 2026 ----
DO $sim$
DECLARE o1 text := (SELECT valor FROM sim_ctx WHERE chave = 'o1'); ano text := (SELECT valor FROM sim_ctx WHERE chave = 'ano'); n text;
BEGIN
    ALTER TABLE public.armazenagem_cotacao DISABLE TRIGGER armazenagem_cotacao_antes_gravar;
    INSERT INTO public.armazenagem_cotacao (numero, cliente, paletes_informados, margem_percent, imposto_percent, parametros, resultado, versao_calculo, paletes, custo_total, preco_final, sugestao_envio)
    VALUES ('AR-' || (ano::int - 1) || '-0950', 'SIM-ANO-ANTERIOR', 1, 15, 21.25, '{}', '{"linhas":[]}', 'armazenagem-v2', 1, 30, 47.06, 50);
    ALTER TABLE public.armazenagem_cotacao ENABLE TRIGGER armazenagem_cotacao_antes_gravar;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', o1, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    INSERT INTO public.armazenagem_cotacao (cliente, paletes_informados, margem_percent, imposto_percent, parametros, resultado, versao_calculo, paletes, custo_total, preco_final, sugestao_envio)
    VALUES ('SIM-D', 1, 15, 21.25, '{}', '{"linhas":[]}', 'armazenagem-v2', 1, 30, 47.06, 50) RETURNING numero INTO n;
    RESET ROLE;
    INSERT INTO sim_res VALUES (2, 'contador reinicia por ano (AR-' || (ano::int - 1) || '-0950 existe)',
        CASE WHEN n = 'AR-'||ano||'-0004' THEN 'PASS' ELSE 'FALHOU' END, 'novo = ' || n);
EXCEPTION WHEN OTHERS THEN RESET ROLE; INSERT INTO sim_res VALUES (2, 'contador por ano', 'FALHOU', SQLERRM);
END $sim$;

-- ---- 3. concorrência: o insert segura o lock da numeração até o fim da transação ----
DO $sim$
DECLARE tem boolean;
BEGIN
    -- O lock é de TRANSAÇÃO: um segundo salvamento em paralelo espera este
    -- commitar e então enxerga o max atualizado.
    SELECT EXISTS (
        SELECT 1 FROM pg_locks
         WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted AND mode = 'ExclusiveLock'
           AND objid = (hashtext('armazenagem_cotacao_numero')::bigint & 4294967295)::oid
    ) INTO tem;
    INSERT INTO sim_res VALUES (3, 'concorrência (a): lock exclusivo da numeração preso à transação',
        CASE WHEN tem THEN 'PASS' ELSE 'FALHOU' END, 'advisory lock em pg_locks = ' || tem);
EXCEPTION WHEN OTHERS THEN INSERT INTO sim_res VALUES (3, 'concorrência (a)', 'FALHOU', SQLERRM);
END $sim$;

DO $sim$
DECLARE ano text := (SELECT valor FROM sim_ctx WHERE chave = 'ano'); st text := 'FALHOU'; det text := 'duplicado ENTROU';
BEGIN
    ALTER TABLE public.armazenagem_cotacao DISABLE TRIGGER armazenagem_cotacao_antes_gravar;
    BEGIN
        INSERT INTO public.armazenagem_cotacao (numero, cliente, paletes_informados, margem_percent, imposto_percent, parametros, resultado, versao_calculo, paletes, custo_total, preco_final, sugestao_envio)
        VALUES ('AR-'||ano||'-0001', 'SIM-DUP', 1, 15, 21.25, '{}', '{"linhas":[]}', 'armazenagem-v2', 1, 30, 47.06, 50);
    EXCEPTION WHEN unique_violation THEN st := 'PASS'; det := 'unique_violation (23505)';
    END;
    ALTER TABLE public.armazenagem_cotacao ENABLE TRIGGER armazenagem_cotacao_antes_gravar;
    INSERT INTO sim_res VALUES (4, 'concorrência (b): UNIQUE barra número repetido mesmo sem o trigger', st, det);
EXCEPTION WHEN OTHERS THEN INSERT INTO sim_res VALUES (4, 'concorrência (b)', 'FALHOU', SQLERRM);
END $sim$;

-- ---- 5. autoria vem do banco, não do navegador ----
DO $sim$
DECLARE o1 text := (SELECT valor FROM sim_ctx WHERE chave = 'o1'); m text := (SELECT valor FROM sim_ctx WHERE chave = 'm');
        ano text := (SELECT valor FROM sim_ctx WHERE chave = 'ano'); r record; nome text;
BEGIN
    SELECT name INTO nome FROM public.profiles WHERE id = o1::uuid;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', o1, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    INSERT INTO public.armazenagem_cotacao (numero, criado_por, criado_por_nome, criado_em, atualizado_por, atualizado_por_nome, atualizado_em, versao, deleted_at, deleted_by,
        cliente, paletes_informados, margem_percent, imposto_percent, parametros, resultado, versao_calculo, paletes, custo_total, preco_final, sugestao_envio)
    VALUES ('AR-1999-0001', m::uuid, 'FORJADO', '2000-01-01', m::uuid, 'FORJADO', '2000-01-01', 99, now(), m::uuid,
        'SIM-FORJA', 1, 15, 21.25, '{}', '{"linhas":[]}', 'armazenagem-v2', 1, 30, 47.06, 50)
    RETURNING * INTO r;
    RESET ROLE;
    INSERT INTO sim_res VALUES (5, 'autoria forjada pelo navegador é sobrescrita',
        CASE WHEN r.criado_por = o1::uuid AND r.criado_por_nome = nome AND r.criado_em = now() AND r.atualizado_por = o1::uuid
                  AND r.versao = 1 AND r.deleted_at IS NULL AND r.deleted_by IS NULL AND r.numero LIKE 'AR-'||ano||'-%' THEN 'PASS' ELSE 'FALHOU' END,
        format('numero=%s criado_por=operador1:%s nome_ok=%s criado_em=now:%s versao=%s deleted_at=%s',
               r.numero, r.criado_por = o1::uuid, r.criado_por_nome = nome, r.criado_em = now(), r.versao, coalesce(r.deleted_at::text, 'null')));
EXCEPTION WHEN OTHERS THEN RESET ROLE; INSERT INTO sim_res VALUES (5, 'autoria', 'FALHOU', SQLERRM);
END $sim$;

-- ---- 6. UPDATE não muda número/criador/criado_em; versão sobe; editor muda ----
DO $sim$
DECLARE o1 text := (SELECT valor FROM sim_ctx WHERE chave = 'o1'); m text := (SELECT valor FROM sim_ctx WHERE chave = 'm');
        a uuid := (SELECT valor FROM sim_ctx WHERE chave = 'rowA')::uuid; antes record; d1 record; d2 record; nm text;
BEGIN
    SELECT * INTO antes FROM public.armazenagem_cotacao WHERE id = a;
    SELECT name INTO nm FROM public.profiles WHERE id = m::uuid;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', o1, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    UPDATE public.armazenagem_cotacao SET numero = 'AR-2026-9999', criado_por = m::uuid, criado_por_nome = 'X', criado_em = '2000-01-01', versao = 50, margem_percent = 18
     WHERE id = a RETURNING * INTO d1;
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    UPDATE public.armazenagem_cotacao SET margem_percent = 20 WHERE id = a RETURNING * INTO d2;
    RESET ROLE;
    INSERT INTO sim_res VALUES (6, 'UPDATE preserva número/criador/criado_em; versão 1→2→3; quem editou por último',
        CASE WHEN d1.numero = antes.numero AND d1.criado_por = antes.criado_por AND d1.criado_por_nome = antes.criado_por_nome
                  AND d1.criado_em = antes.criado_em AND d1.versao = 2 AND d1.margem_percent = 18
                  AND d2.versao = 3 AND d2.criado_por = antes.criado_por AND d2.atualizado_por = m::uuid AND d2.atualizado_por_nome = nm
             THEN 'PASS' ELSE 'FALHOU' END,
        format('numero %s→%s, versao %s→%s→%s, margem→%s, atualizado_por_nome=master:%s', antes.numero, d1.numero, antes.versao, d1.versao, d2.versao, d2.margem_percent, d2.atualizado_por_nome = nm));
EXCEPTION WHEN OTHERS THEN RESET ROLE; INSERT INTO sim_res VALUES (6, 'UPDATE', 'FALHOU', SQLERRM);
END $sim$;

-- ---- 7. outro operador não edita nem manda pra lixeira (RLS: 0 linhas) ----
DO $sim$
DECLARE o2 text := (SELECT valor FROM sim_ctx WHERE chave = 'o2'); a uuid := (SELECT valor FROM sim_ctx WHERE chave = 'rowA')::uuid;
        n1 int; n2 int; del timestamptz; mg numeric;
BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', o2, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    UPDATE public.armazenagem_cotacao SET deleted_at = now() WHERE id = a; GET DIAGNOSTICS n1 = ROW_COUNT;
    UPDATE public.armazenagem_cotacao SET margem_percent = 1 WHERE id = a; GET DIAGNOSTICS n2 = ROW_COUNT;
    RESET ROLE;
    SELECT deleted_at, margem_percent INTO del, mg FROM public.armazenagem_cotacao WHERE id = a;
    INSERT INTO sim_res VALUES (7, 'outro operador: lixeira e edição barradas (RLS)',
        CASE WHEN n1 = 0 AND n2 = 0 AND del IS NULL AND mg = 20 THEN 'PASS' ELSE 'FALHOU' END,
        format('linhas afetadas: lixeira=%s edição=%s; deleted_at=%s margem=%s', n1, n2, coalesce(del::text, 'null'), mg));
EXCEPTION WHEN OTHERS THEN RESET ROLE; INSERT INTO sim_res VALUES (7, 'outro operador', 'FALHOU', SQLERRM);
END $sim$;

-- ---- 8. o trigger também barra (mesmo se a RLS deixasse passar) ----
DO $sim$
DECLARE o2 text := (SELECT valor FROM sim_ctx WHERE chave = 'o2'); a uuid := (SELECT valor FROM sim_ctx WHERE chave = 'rowA')::uuid;
        st text := 'FALHOU'; det text := 'passou';
BEGIN
    -- Sem SET ROLE: roda como dono da tabela (ignora a RLS), mas com o JWT do operador 2.
    PERFORM set_config('request.jwt.claims', json_build_object('sub', o2, 'role', 'authenticated')::text, true);
    BEGIN
        UPDATE public.armazenagem_cotacao SET deleted_at = now() WHERE id = a;
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM LIKE 'SO_DONO_OU_MASTER%' THEN st := 'PASS'; END IF; det := SQLERRM;
    END;
    INSERT INTO sim_res VALUES (8, 'segunda camada: trigger SO_DONO_OU_MASTER sem a RLS', st, det);
EXCEPTION WHEN OTHERS THEN INSERT INTO sim_res VALUES (8, 'trigger lixeira', 'FALHOU', SQLERRM);
END $sim$;

-- ---- 9. criador manda pra lixeira e restaura; master manda a de outro ----
DO $sim$
DECLARE o1 text := (SELECT valor FROM sim_ctx WHERE chave = 'o1'); o2 text := (SELECT valor FROM sim_ctx WHERE chave = 'o2'); m text := (SELECT valor FROM sim_ctx WHERE chave = 'm');
        a uuid := (SELECT valor FROM sim_ctx WHERE chave = 'rowA')::uuid; b uuid;
        d1 record; d2 record; d3 record;
BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', o1, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    UPDATE public.armazenagem_cotacao SET deleted_at = now(), deleted_by = m::uuid WHERE id = a RETURNING * INTO d1;
    UPDATE public.armazenagem_cotacao SET deleted_at = NULL WHERE id = a RETURNING * INTO d2;
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', o2, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    INSERT INTO public.armazenagem_cotacao (cliente, paletes_informados, margem_percent, imposto_percent, parametros, resultado, versao_calculo, paletes, custo_total, preco_final, sugestao_envio)
    VALUES ('SIM-O2', 1, 15, 21.25, '{}', '{"linhas":[]}', 'armazenagem-v2', 1, 30, 47.06, 50) RETURNING id INTO b;
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    UPDATE public.armazenagem_cotacao SET deleted_at = now() WHERE id = b RETURNING * INTO d3;
    RESET ROLE;
    INSERT INTO sim_res VALUES (9, 'criador: lixeira e restaura; master: lixeira da cotação de outro',
        CASE WHEN d1.deleted_at IS NOT NULL AND d1.deleted_by = o1::uuid AND d2.deleted_at IS NULL AND d2.deleted_by IS NULL
                  AND d3.deleted_at IS NOT NULL AND d3.deleted_by = m::uuid THEN 'PASS' ELSE 'FALHOU' END,
        format('criador: deleted_by=criador:%s (forjado ignorado), restaurado=%s; master: deleted_by=master:%s',
               d1.deleted_by = o1::uuid, d2.deleted_at IS NULL, d3.deleted_by = m::uuid));
EXCEPTION WHEN OTHERS THEN RESET ROLE; INSERT INTO sim_res VALUES (9, 'lixeira permitida', 'FALHOU', SQLERRM);
END $sim$;

-- ---- 10. DELETE físico bloqueado (criador e master); anon não lê ----
DO $sim$
DECLARE o1 text := (SELECT valor FROM sim_ctx WHERE chave = 'o1'); m text := (SELECT valor FROM sim_ctx WHERE chave = 'm');
        a uuid := (SELECT valor FROM sim_ctx WHERE chave = 'rowA')::uuid; e1 text := 'APAGOU'; e2 text := 'APAGOU'; e3 text := 'LEU'; n int;
BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', o1, 'role', 'authenticated')::text, true);
    BEGIN SET LOCAL ROLE authenticated; DELETE FROM public.armazenagem_cotacao WHERE id = a; RESET ROLE;
    EXCEPTION WHEN insufficient_privilege THEN e1 := SQLSTATE; END;
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
    BEGIN SET LOCAL ROLE authenticated; DELETE FROM public.armazenagem_cotacao WHERE id = a; RESET ROLE;
    EXCEPTION WHEN insufficient_privilege THEN e2 := SQLSTATE; END;
    RESET ROLE;
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    BEGIN SET LOCAL ROLE anon; PERFORM count(*) FROM public.armazenagem_cotacao; RESET ROLE;
    EXCEPTION WHEN insufficient_privilege THEN e3 := SQLSTATE; END;
    RESET ROLE;
    SELECT count(*) INTO n FROM public.armazenagem_cotacao WHERE id = a;
    INSERT INTO sim_res VALUES (10, 'DELETE físico bloqueado (criador e master); anon não lê',
        CASE WHEN e1 = '42501' AND e2 = '42501' AND e3 = '42501' AND n = 1 THEN 'PASS' ELSE 'FALHOU' END,
        format('criador=%s master=%s anon=%s; linha continua=%s', e1, e2, e3, n = 1));
EXCEPTION WHEN OTHERS THEN RESET ROLE; INSERT INTO sim_res VALUES (10, 'DELETE', 'FALHOU', SQLERRM);
END $sim$;

-- ---- 11. CHECKs ----
DO $sim$
DECLARE o1 text := (SELECT valor FROM sim_ctx WHERE chave = 'o1'); c1 text := '-'; c2 text := '-'; c3 text := '-'; c4 text := '-';
BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', o1, 'role', 'authenticated')::text, true);
    BEGIN SET LOCAL ROLE authenticated;
        INSERT INTO public.armazenagem_cotacao (cliente, margem_percent, imposto_percent, parametros, resultado, versao_calculo, paletes, custo_total, preco_final, sugestao_envio)
        VALUES ('SIM-SEM-VOLUME', 15, 21.25, '{}', '{"linhas":[]}', 'armazenagem-v2', 1, 30, 47.06, 50);
    EXCEPTION WHEN check_violation THEN GET STACKED DIAGNOSTICS c1 = CONSTRAINT_NAME; END;
    RESET ROLE;
    BEGIN SET LOCAL ROLE authenticated;
        INSERT INTO public.armazenagem_cotacao (cliente, paletes_informados, margem_percent, imposto_percent, parametros, resultado, versao_calculo, paletes, custo_total, preco_final, sugestao_envio)
        VALUES ('SIM-FAIXA', 1, 78.75, 21.25, '{}', '{"linhas":[]}', 'armazenagem-v2', 1, 30, 47.06, 50);
    EXCEPTION WHEN check_violation THEN GET STACKED DIAGNOSTICS c2 = CONSTRAINT_NAME; END;
    RESET ROLE;
    BEGIN SET LOCAL ROLE authenticated;
        INSERT INTO public.armazenagem_cotacao (cliente, paletes_informados, margem_percent, imposto_percent, parametros, resultado, versao_calculo, paletes, custo_total, preco_final, sugestao_envio)
        VALUES ('SIM-SEM-LINHAS', 1, 15, 21.25, '{}', '{"preco":47.06}', 'armazenagem-v2', 1, 30, 47.06, 50);
    EXCEPTION WHEN check_violation THEN GET STACKED DIAGNOSTICS c3 = CONSTRAINT_NAME; END;
    RESET ROLE;
    ALTER TABLE public.armazenagem_cotacao DISABLE TRIGGER armazenagem_cotacao_antes_gravar;
    BEGIN
        INSERT INTO public.armazenagem_cotacao (numero, cliente, paletes_informados, margem_percent, imposto_percent, parametros, resultado, versao_calculo, paletes, custo_total, preco_final, sugestao_envio)
        VALUES ('CT-2026-0001', 'SIM-NUMERO', 1, 15, 21.25, '{}', '{"linhas":[]}', 'armazenagem-v2', 1, 30, 47.06, 50);
    EXCEPTION WHEN check_violation THEN GET STACKED DIAGNOSTICS c4 = CONSTRAINT_NAME; END;
    ALTER TABLE public.armazenagem_cotacao ENABLE TRIGGER armazenagem_cotacao_antes_gravar;
    INSERT INTO sim_res VALUES (11, 'CHECKs: sem volume / margem+imposto=100 / resultado sem linhas / número fora do formato',
        CASE WHEN c1 = 'ac_tem_volume' AND c2 = 'ac_faixas' AND c3 = 'ac_resultado_forma' AND c4 = 'ac_numero_forma' THEN 'PASS' ELSE 'FALHOU' END,
        format('%s / %s / %s / %s', c1, c2, c3, c4));
EXCEPTION WHEN OTHERS THEN RESET ROLE; INSERT INTO sim_res VALUES (11, 'CHECKs', 'FALHOU', SQLERRM);
END $sim$;

-- ---- resultado: aborta a transação levando o placar na mensagem ----
DO $sim$
DECLARE t text;
BEGIN
    SELECT string_agg(format('%s. [%s] %s — %s', ordem, status, caso, detalhe), E'\n' ORDER BY ordem) INTO t FROM sim_res;
    RAISE EXCEPTION E'SIMULACAO_DESFEITA (nada persiste)\n%', t;
END $sim$;

ROLLBACK;
