-- =====================================================================
-- Prova por simulação — RESERVA ATÔMICA DE ENVIO (Pipefy / Ramper)
-- =====================================================================
-- Roda no SQL Editor do Supabase DEPOIS de aplicar migrations_envio_reserva.sql.
--
-- Mesmo padrão da simulação de RLS do bid: o SQL Editor só mostra o resultado
-- do ÚLTIMO comando, então o último comando é um SELECT que devolve UMA LINHA
-- POR CASO (01 a 10), mais o total. Sem tabela temporária.
--
-- NADA FICA GRAVADO: os casos rodam dentro de um bloco que termina num erro
-- proposital (SIMULACAO_DESFEITA). O PL/pgSQL desfaz a subtransação inteira —
-- a cotação de teste, os updates, as trocas de papel — e só as variáveis com o
-- resultado sobrevivem para o SELECT. A função é TEMPORÁRIA (pg_temp).
--
-- Um erro INESPERADO não é engolido: aparece no SQL Editor e, do mesmo jeito,
-- nada fica gravado.
--
-- Impersona usuários reais de profiles (1 operador, 1 master e, se houver, um
-- 2º operador) trocando request.jwt.claims + role, como o PostgREST faz.
--
-- O que NÃO dá para simular aqui: duas sessões ao mesmo tempo (o SQL Editor é
-- uma sessão só). Quem garante isso é o Postgres: o 2º UPDATE espera o 1º e
-- reavalia o WHERE com a linha já reservada — os casos 02 e 06 provam que, com
-- a linha reservada ou enviada, o WHERE não deixa reservar de novo.
-- =====================================================================
CREATE OR REPLACE FUNCTION pg_temp.envio_reserva_simulacao()
RETURNS TABLE (ordem int, resultado text)
LANGUAGE plpgsql AS $$
DECLARE
    a uuid; b uuid; m uuid;
    txt text; ok boolean; n int;
    id_teste text := 'SIM-RESERVA-' || gen_random_uuid();
    assinatura_antes text; assinatura_depois text;
    res text[] := '{}';
BEGIN
    -- Assinatura das colunas de envio de TODAS as cotações reais, antes.
    SELECT md5(coalesce(string_agg(concat_ws('|', id, pipefy_card_id, pipefy_sent_at, ramper_sent_at, ramper_opportunity_id,
                                             pipefy_envio_reservado_em, ramper_envio_reservado_em), ',' ORDER BY id), ''))
      INTO assinatura_antes
      FROM public.freight_calculations WHERE id NOT LIKE 'SIM-%';

    BEGIN
        SELECT id INTO a FROM public.profiles WHERE role IS DISTINCT FROM 'master' ORDER BY created_at LIMIT 1;
        SELECT id INTO b FROM public.profiles WHERE role IS DISTINCT FROM 'master' AND id <> a ORDER BY created_at LIMIT 1;
        SELECT id INTO m FROM public.profiles WHERE role = 'master' ORDER BY created_at LIMIT 1;
        IF a IS NULL OR m IS NULL THEN
            RAISE EXCEPTION 'Simulação precisa de >=1 operador e >=1 master em profiles (a=%, m=%)', a, m;
        END IF;
        res := res || format('== atores: operadorA=%s operadorB=%s master=%s ==', a, coalesce(b::text, '(não há)'), m);

        -- Cotação de teste, criada como dono da tabela (fora das policies).
        INSERT INTO public.freight_calculations
            (id, proposal_number, origin, destination, distance_km, vehicle_type, merchandise_type,
             weight, customer_id, suggested_freight, base_freight, tolls, extra_costs, goods_value,
             insurance_percent, ad_valorem, profit_margin, icms_percent, pis_percent, cofins_percent,
             csll_percent, irpj_percent, total_freight, created_at, disponibilidade, status,
             operacao, tipo_precificacao)
        VALUES (id_teste, 'SIM-R1', 'GUARULHOS', 'SAO PAULO/SP', 0, 'Carreta Simples',
             'Papel e derivados diversos', 0, NULL, 0, 900, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1500,
             (extract(epoch from now())*1000)::bigint, 'Imediato', 'pending', 'FAST_DELIVERY', 'tabelado');

        -- ---- 01. Operador A reserva o Pipefy ----
        PERFORM set_config('request.jwt.claims', json_build_object('sub', a::text, 'role', 'authenticated')::text, true);
        SET LOCAL ROLE authenticated;
        txt := public.reservar_envio(id_teste, 'pipefy');
        RESET ROLE;
        res := res || format('01) Operador reserva o Pipefy (reservado) ............... %s [%s]',
            CASE WHEN txt = 'reservado' THEN 'PASS' ELSE 'FALHOU' END, txt);

        -- ---- 02. Segunda tentativa com a reserva ativa -> NÃO reserva ----
        PERFORM set_config('request.jwt.claims', json_build_object('sub', coalesce(b, m)::text, 'role', 'authenticated')::text, true);
        SET LOCAL ROLE authenticated;
        txt := public.reservar_envio(id_teste, 'pipefy');
        RESET ROLE;
        res := res || format('02) Segunda reserva com a 1ª ativa (em_andamento) ....... %s [%s]',
            CASE WHEN txt = 'em_andamento' THEN 'PASS (bloqueado)' ELSE 'FALHOU (duplicaria card!)' END, txt);

        -- ---- 03. Outro operador não solta reserva alheia ----
        IF b IS NOT NULL THEN
            PERFORM set_config('request.jwt.claims', json_build_object('sub', b::text, 'role', 'authenticated')::text, true);
            SET LOCAL ROLE authenticated;
            ok := public.liberar_envio(id_teste, 'pipefy');
            RESET ROLE;
            res := res || format('03) Outro operador não libera reserva alheia ........... %s',
                CASE WHEN NOT ok THEN 'PASS (bloqueado)' ELSE 'FALHOU' END);
        ELSE
            res := res || '03) Outro operador não libera reserva alheia ........... PULADO (só há 1 operador)';
        END IF;

        -- ---- 04. Erro LIMPO: quem reservou libera e reserva de novo na hora ----
        PERFORM set_config('request.jwt.claims', json_build_object('sub', a::text, 'role', 'authenticated')::text, true);
        SET LOCAL ROLE authenticated;
        ok := public.liberar_envio(id_teste, 'pipefy');
        txt := public.reservar_envio(id_teste, 'pipefy');
        RESET ROLE;
        res := res || format('04) Erro limpo: libera e reserva de novo ................. %s [%s / %s]',
            CASE WHEN ok AND txt = 'reservado' THEN 'PASS' ELSE 'FALHOU' END, ok, txt);

        -- ---- 05. Caso AMBÍGUO: reserva com mais de 5 min expira ----
        UPDATE public.freight_calculations SET pipefy_envio_reservado_em = now() - interval '6 minutes' WHERE id = id_teste;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', coalesce(b, m)::text, 'role', 'authenticated')::text, true);
        SET LOCAL ROLE authenticated;
        txt := public.reservar_envio(id_teste, 'pipefy');
        RESET ROLE;
        res := res || format('05) Pipefy: reserva com mais de 5 min expira ............ %s [%s]',
            CASE WHEN txt = 'reservado' THEN 'PASS' ELSE 'FALHOU' END, txt);

        -- ---- 06. Já enviado: ninguém reserva nem libera (nem master) ----
        UPDATE public.freight_calculations
           SET pipefy_card_id = 'card-sim', pipefy_sent_at = now(), pipefy_sent_by = a::text, pipefy_envio_reservado_em = NULL
         WHERE id = id_teste;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', m::text, 'role', 'authenticated')::text, true);
        SET LOCAL ROLE authenticated;
        txt := public.reservar_envio(id_teste, 'pipefy');
        ok := public.liberar_envio(id_teste, 'pipefy');
        RESET ROLE;
        res := res || format('06) Já enviado: não reserva nem libera (nem master) ...... %s [%s / %s]',
            CASE WHEN txt = 'ja_enviado' AND NOT ok THEN 'PASS (bloqueado)' ELSE 'FALHOU (duplicaria card!)' END, txt, ok);

        -- ---- 07. Ramper: falha ambígua NÃO expira (nem depois de 5 min) ----
        PERFORM set_config('request.jwt.claims', json_build_object('sub', a::text, 'role', 'authenticated')::text, true);
        SET LOCAL ROLE authenticated;
        txt := public.reservar_envio(id_teste, 'ramper');
        RESET ROLE;
        -- Simula a falha ambígua de 6 minutos atrás: a reserva ficou.
        UPDATE public.freight_calculations SET ramper_envio_reservado_em = now() - interval '6 minutes' WHERE id = id_teste;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', coalesce(b, m)::text, 'role', 'authenticated')::text, true);
        SET LOCAL ROLE authenticated;
        ok := (public.reservar_envio(id_teste, 'ramper') = 'em_andamento');
        RESET ROLE;
        res := res || format('07) Ramper travado não expira após 5 min ................ %s [1ª=%s]',
            CASE WHEN txt = 'reservado' AND ok THEN 'PASS (bloqueado)' ELSE 'FALHOU (duplicaria oportunidade!)' END, txt);

        -- ---- 08. Master confere no Ramper e libera; aí o envio volta ----
        PERFORM set_config('request.jwt.claims', json_build_object('sub', m::text, 'role', 'authenticated')::text, true);
        SET LOCAL ROLE authenticated;
        ok := public.liberar_envio(id_teste, 'ramper');
        RESET ROLE;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', a::text, 'role', 'authenticated')::text, true);
        SET LOCAL ROLE authenticated;
        txt := public.reservar_envio(id_teste, 'ramper');
        RESET ROLE;
        res := res || format('08) Master libera o Ramper travado; reserva volta ........ %s [%s / %s]',
            CASE WHEN ok AND txt = 'reservado' THEN 'PASS' ELSE 'FALHOU' END, ok, txt);

        -- ---- 09. Linha do tempo: operador consegue chamar ----
        PERFORM set_config('request.jwt.claims', json_build_object('sub', a::text, 'role', 'authenticated')::text, true);
        SET LOCAL ROLE authenticated;
        SELECT count(*) INTO n FROM public.linha_do_tempo_cotacao(id_teste);
        RESET ROLE;
        res := res || format('09) Operador chama a linha do tempo ...................... PASS [%s evento(s)]', n);

        -- Desfaz TUDO o que os casos gravaram. As variáveis (res) ficam.
        RAISE EXCEPTION 'SIMULACAO_DESFEITA';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'SIMULACAO_DESFEITA' THEN RAISE; END IF;
    END;
    RESET ROLE;

    -- ---- 10. Nenhuma cotação real foi alterada (e a de teste sumiu) ----
    SELECT md5(coalesce(string_agg(concat_ws('|', id, pipefy_card_id, pipefy_sent_at, ramper_sent_at, ramper_opportunity_id,
                                             pipefy_envio_reservado_em, ramper_envio_reservado_em), ',' ORDER BY id), ''))
      INTO assinatura_depois
      FROM public.freight_calculations WHERE id NOT LIKE 'SIM-%';
    SELECT count(*) INTO n FROM public.freight_calculations WHERE id = id_teste;
    res := res || format('10) Nenhuma cotação real alterada; teste desfeito ........ %s [cotação de teste restante: %s]',
        CASE WHEN assinatura_antes = assinatura_depois AND n = 0 THEN 'PASS' ELSE 'FALHOU' END, n);

    res := res || format('TOTAL: %s PASS, %s FALHOU, %s PULADO (de 10 casos)',
        (SELECT count(*) FROM unnest(res) x WHERE x ~ '^[0-9]{2}\)' AND x LIKE '%PASS%'),
        (SELECT count(*) FROM unnest(res) x WHERE x ~ '^[0-9]{2}\)' AND x LIKE '%FALHOU%' AND x NOT LIKE '%PASS%'),
        (SELECT count(*) FROM unnest(res) x WHERE x ~ '^[0-9]{2}\)' AND x LIKE '%PULADO%'));
    RETURN QUERY SELECT i::int, res[i] FROM generate_subscripts(res, 1) AS i ORDER BY i;
END $$;

SELECT * FROM pg_temp.envio_reserva_simulacao();
