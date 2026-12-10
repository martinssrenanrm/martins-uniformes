-- 021: LIGA o agendador do cofre do Conta Azul (10/12/2026). Precisa da 020 e da 015 (segredo do agendador no Vault).
-- SÓ ACRESCENTA horários no pg_cron; não apaga nem muda dado nenhum. Horários em UTC (Brasília = UTC-3):
--   conta-azul-cofre-carga     a cada 2 min: continua a carga completa; depois que ela termina, não chama mais nada;
--   conta-azul-cofre-noite     02:50: traz o que mudou nos últimos 3 dias;
--   conta-azul-cofre-conferir  domingo 03:10: compara as contagens do Conta Azul com as do banco (e anota o tamanho do banco).
-- Antes desta, guarde o endereço da função (muda por cliente; não fica no código; não é segredo):
--   insert into public.ca_config (id, cofre_url) values (1, 'https://<ref>.supabase.co/functions/v1/conta-azul-cofre')
--   on conflict (id) do update set cofre_url = excluded.cofre_url;
-- Desligar: select cron.unschedule('conta-azul-cofre-carga'); select cron.unschedule('conta-azul-cofre-noite');
--           select cron.unschedule('conta-azul-cofre-conferir');
-- Pode rodar de novo (recria os horários com o mesmo nome).
do $$ begin
  if not exists (select 1 from public.ca_config where id = 1 and cofre_url like 'https://%') then
    raise notice 'Sem o endereço da função em ca_config.cofre_url: agendador do cofre NÃO ligado.';
    return;
  end if;
  perform cron.schedule('conta-azul-cofre-carga', '*/2 * * * *', 'select public.ca_cofre_passo()');
  perform cron.schedule('conta-azul-cofre-noite', '50 5 * * *', 'select public.ca_cofre_chama(''noite'')');
  perform cron.schedule('conta-azul-cofre-conferir', '10 6 * * 0', 'select public.ca_cofre_chama(''conferir'')');
end $$;
