-- Conferência Gerencial (SÓ MASTER): % do ICMS do frete recuperado como
-- crédito presumido. Visão interna — não entra no preço ao cliente.
-- Aditivo: uma coluna nova em system_config, padrão 20.
-- A escrita já é só de master pela policy sc_update (is_master()).
-- Enquanto esta migration não rodar, o app usa 20% e o campo de edição
-- avisa que não conseguiu gravar.

alter table public.system_config
    add column if not exists credito_presumido_icms_percent numeric not null default 20
    check (credito_presumido_icms_percent >= 0 and credito_presumido_icms_percent <= 100);

comment on column public.system_config.credito_presumido_icms_percent is
    'Conferência Gerencial (master): % do ICMS do frete recuperado como crédito presumido. Visão interna, não altera o preço ao cliente.';

-- Conferência
select id, credito_presumido_icms_percent, commission_percent from public.system_config;
