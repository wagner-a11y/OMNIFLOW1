-- =====================================================================
-- SIMULAÇÃO da reserva atômica de envio — RODAR DEPOIS de migrations_envio_reserva.sql.
-- Tudo dentro de BEGIN ... ROLLBACK: nada fica gravado.
--   - A cotação de teste usa id 'SIM-RESERVA-1', que não colide com id real.
--   - Nenhum UPDATE mira linha real: todos filtram por esse id.
-- O SQL Editor mostra só o resultado da última query: a tabela de vereditos.
--
-- O que NÃO dá para simular aqui: duas sessões ao mesmo tempo (o SQL Editor é
-- uma sessão só). Quem garante isso é o próprio Postgres: o 2º UPDATE espera o
-- 1º e reavalia o WHERE com a linha já reservada — os casos 2 e 6 provam que,
-- com a linha reservada/enviada, o WHERE não deixa reservar de novo.
-- =====================================================================
BEGIN;

CREATE TEMP TABLE _r (n int, caso text, esperado text, obtido text, veredito text) ON COMMIT DROP;
CREATE TEMP TABLE _antes ON COMMIT DROP AS
    SELECT id, pipefy_card_id, pipefy_sent_at, ramper_sent_at, ramper_opportunity_id,
           pipefy_envio_reservado_em, ramper_envio_reservado_em
      FROM public.freight_calculations WHERE id NOT LIKE 'SIM-%';

DO $do$
DECLARE
    a uuid; b uuid; m uuid; txt text; ok boolean; n int;
    como_op  text; como_b text; como_m text;
BEGIN
    SELECT id INTO a FROM public.profiles WHERE role IS DISTINCT FROM 'master' ORDER BY created_at LIMIT 1;
    SELECT id INTO b FROM public.profiles WHERE role IS DISTINCT FROM 'master' AND id <> a ORDER BY created_at LIMIT 1;
    SELECT id INTO m FROM public.profiles WHERE role = 'master' ORDER BY created_at LIMIT 1;
    IF a IS NULL OR m IS NULL THEN RAISE EXCEPTION 'Precisa de >=1 operador e >=1 master em public.profiles'; END IF;
    como_op := json_build_object('sub', a::text, 'role', 'authenticated')::text;
    como_b  := json_build_object('sub', coalesce(b, m)::text, 'role', 'authenticated')::text;
    como_m  := json_build_object('sub', m::text, 'role', 'authenticated')::text;

    INSERT INTO public.freight_calculations
        (id, proposal_number, origin, destination, distance_km, vehicle_type, merchandise_type,
         weight, customer_id, suggested_freight, base_freight, tolls, extra_costs, goods_value,
         insurance_percent, ad_valorem, profit_margin, icms_percent, pis_percent, cofins_percent,
         csll_percent, irpj_percent, total_freight, created_at, disponibilidade, status,
         operacao, tipo_precificacao)
    VALUES ('SIM-RESERVA-1', 'SIM-R1', 'GUARULHOS', 'SAO PAULO/SP', 0, 'Carreta Simples',
         'Papel e derivados diversos', 0, NULL, 0, 900, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1500,
         (extract(epoch from now())*1000)::bigint, 'Imediato', 'pending', 'FAST_DELIVERY', 'tabelado');

    -- 1. Operador reserva o Pipefy.
    PERFORM set_config('request.jwt.claims', como_op, true); SET LOCAL ROLE authenticated;
    txt := public.reservar_envio('SIM-RESERVA-1', 'pipefy'); RESET ROLE;
    INSERT INTO _r VALUES (1, 'operador reserva o Pipefy', 'reservado', txt, CASE WHEN txt = 'reservado' THEN 'PASS' ELSE 'FALHOU' END);

    -- 2. Segunda tentativa (outra aba / outro usuário / o lote): NÃO reserva.
    PERFORM set_config('request.jwt.claims', como_b, true); SET LOCAL ROLE authenticated;
    txt := public.reservar_envio('SIM-RESERVA-1', 'pipefy'); RESET ROLE;
    INSERT INTO _r VALUES (2, 'segunda reserva com a primeira ativa', 'em_andamento', txt, CASE WHEN txt = 'em_andamento' THEN 'PASS' ELSE 'FALHOU (duplicaria card!)' END);

    -- 3. Outro usuário não-master não solta reserva alheia.
    IF b IS NOT NULL THEN
        PERFORM set_config('request.jwt.claims', como_b, true); SET LOCAL ROLE authenticated;
        ok := public.liberar_envio('SIM-RESERVA-1', 'pipefy'); RESET ROLE;
        INSERT INTO _r VALUES (3, 'outro operador tenta liberar reserva alheia', 'false', ok::text, CASE WHEN NOT ok THEN 'PASS' ELSE 'FALHOU' END);
    ELSE
        INSERT INTO _r VALUES (3, 'outro operador tenta liberar reserva alheia', 'false', 'só há 1 operador', 'PULADO');
    END IF;

    -- 4. Erro LIMPO da Edge: quem reservou libera na hora e pode reenviar.
    PERFORM set_config('request.jwt.claims', como_op, true); SET LOCAL ROLE authenticated;
    ok := public.liberar_envio('SIM-RESERVA-1', 'pipefy');
    txt := public.reservar_envio('SIM-RESERVA-1', 'pipefy'); RESET ROLE;
    INSERT INTO _r VALUES (4, 'erro limpo: libera e reserva de novo', 'true / reservado', ok::text || ' / ' || txt,
        CASE WHEN ok AND txt = 'reservado' THEN 'PASS' ELSE 'FALHOU' END);

    -- 5. Caso AMBÍGUO: a reserva fica; depois de 5 min expira e outro pode reservar.
    UPDATE public.freight_calculations SET pipefy_envio_reservado_em = now() - interval '6 minutes' WHERE id = 'SIM-RESERVA-1';
    PERFORM set_config('request.jwt.claims', como_b, true); SET LOCAL ROLE authenticated;
    txt := public.reservar_envio('SIM-RESERVA-1', 'pipefy'); RESET ROLE;
    INSERT INTO _r VALUES (5, 'reserva com mais de 5 min expira', 'reservado', txt, CASE WHEN txt = 'reservado' THEN 'PASS' ELSE 'FALHOU' END);

    -- 6. Enviado: ninguém reserva de novo e ninguém solta.
    UPDATE public.freight_calculations SET pipefy_card_id = 'card-sim', pipefy_sent_at = now(), pipefy_sent_by = a::text,
           pipefy_envio_reservado_em = NULL WHERE id = 'SIM-RESERVA-1';
    PERFORM set_config('request.jwt.claims', como_m, true); SET LOCAL ROLE authenticated;
    txt := public.reservar_envio('SIM-RESERVA-1', 'pipefy');
    ok := public.liberar_envio('SIM-RESERVA-1', 'pipefy'); RESET ROLE;
    INSERT INTO _r VALUES (6, 'já enviado: não reserva nem libera (nem master)', 'ja_enviado / false', txt || ' / ' || ok::text,
        CASE WHEN txt = 'ja_enviado' AND NOT ok THEN 'PASS' ELSE 'FALHOU (duplicaria card!)' END);

    -- 7. Master força a liberação de uma reserva presa (Ramper).
    PERFORM set_config('request.jwt.claims', como_op, true); SET LOCAL ROLE authenticated;
    txt := public.reservar_envio('SIM-RESERVA-1', 'ramper'); RESET ROLE;
    PERFORM set_config('request.jwt.claims', como_m, true); SET LOCAL ROLE authenticated;
    ok := public.liberar_envio('SIM-RESERVA-1', 'ramper'); RESET ROLE;
    INSERT INTO _r VALUES (7, 'Ramper: operador reserva, master força liberação', 'reservado / true', txt || ' / ' || ok::text,
        CASE WHEN txt = 'reservado' AND ok THEN 'PASS' ELSE 'FALHOU' END);

    -- 8. Linha do tempo: authenticated lê (sem o conteúdo das mudanças).
    PERFORM set_config('request.jwt.claims', como_op, true); SET LOCAL ROLE authenticated;
    SELECT count(*) INTO n FROM public.linha_do_tempo_cotacao('SIM-RESERVA-1'); RESET ROLE;
    INSERT INTO _r VALUES (8, 'operador chama a linha do tempo', 'sem erro', n || ' evento(s)', 'PASS');

    -- 9. Nenhuma cotação real foi alterada.
    SELECT count(*) INTO n FROM _antes x JOIN public.freight_calculations f USING (id)
     WHERE (x.pipefy_card_id, x.pipefy_sent_at, x.ramper_sent_at, x.ramper_opportunity_id, x.pipefy_envio_reservado_em, x.ramper_envio_reservado_em)
           IS DISTINCT FROM (f.pipefy_card_id, f.pipefy_sent_at, f.ramper_sent_at, f.ramper_opportunity_id, f.pipefy_envio_reservado_em, f.ramper_envio_reservado_em);
    INSERT INTO _r VALUES (9, 'nenhuma cotação real foi alterada', '0 divergência(s)', n || ' divergência(s)', CASE WHEN n = 0 THEN 'PASS' ELSE 'FALHOU' END);
END;
$do$;

SELECT n AS "#", caso, esperado, obtido, veredito FROM _r ORDER BY n;

ROLLBACK;
