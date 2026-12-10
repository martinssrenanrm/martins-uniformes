-- 022: recarga completa mensal do cofre do Conta Azul (10/12/2026). SÓ ACRESCENTA um horário no pg_cron.
-- Dia 1 de cada mês às 03:30 (06:30 UTC) começa outra carga do zero; o horário "conta-azul-cofre-carga" (021) continua
-- os pedaços até terminar. Recupera o que a leitura em páginas perdeu quando um cadastro mudou no meio (não duplica).
-- Desligar: select cron.unschedule('conta-azul-cofre-recarga');  Pode rodar de novo.
do $$ begin
  if not exists (select 1 from public.ca_config where id = 1 and cofre_url like 'https://%') then
    raise notice 'Sem o endereço da função em ca_config.cofre_url: recarga mensal NÃO ligada.';
    return;
  end if;
  perform cron.schedule('conta-azul-cofre-recarga', '30 6 1 * *', 'select public.ca_cofre_chama(''recarga'')');
end $$;
