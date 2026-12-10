-- 023: cópia do app no Google Drive (função copia-drive) — 10/12/2026.
-- SÓ ACRESCENTA: não tem drop, não tem "create or replace", não apaga nem muda dado nenhum.
-- Cria (se ainda não existir):
--   copia_config            endereço da função (um registro; muda por cliente, não fica no código; não é segredo);
--   segredo 'copia_drive_cron' no Vault (o agendador manda; a função confere com copia_confere);
--   copia_confere(segredo)  só a chave de serviço chama;
--   copia_chama()           o agendador chama a função;
--   copia_estado()          o app (só gestão) pergunta se está ligado, a última cópia e o erro, sem ver segredo;
--   horário 'copia-drive'   todo dia 02:07 UTC = 23:07 de Brasília (depois da cópia diária que o app faz de manhã).
-- A permissão do Google fica em integracoes 'google-drive' (tabela que só a chave de serviço lê, migração 009).
-- Antes desta, guarde o endereço da função:
--   insert into public.copia_config (id, url) values (1, 'https://<ref>.supabase.co/functions/v1/copia-drive')
--   on conflict (id) do update set url = excluded.url;
-- Desligar: select cron.unschedule('copia-drive');
-- Pode rodar de novo sem problema.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.copia_config (id int primary key default 1 check (id = 1), url text);
alter table public.copia_config enable row level security;
revoke all on public.copia_config from anon, authenticated;

do $$ begin
  if to_regclass('vault.secrets') is not null and not exists (select 1 from vault.secrets where name = 'copia_drive_cron') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'copia_drive_cron', 'Agendador → função copia-drive');
  end if;
end $$;

do $$ begin
  if to_regprocedure('public.copia_confere(text)') is null then
    create function public.copia_confere(segredo text) returns boolean
    language plpgsql stable security definer set search_path = public as $f$
    declare s text;
    begin
      if segredo is null or length(segredo) < 20 or to_regclass('vault.decrypted_secrets') is null then return false; end if;
      execute 'select decrypted_secret from vault.decrypted_secrets where name = ''copia_drive_cron''' into s;
      return s is not null and s = segredo;
    end $f$;
    revoke execute on function public.copia_confere(text) from public, anon, authenticated;
  end if;

  if to_regprocedure('public.copia_chama()') is null then
    create function public.copia_chama() returns void
    language plpgsql security definer set search_path = public as $f$
    declare u text; s text;
    begin
      select url into u from public.copia_config where id = 1;
      if u is null or u not like 'https://%' or to_regclass('vault.decrypted_secrets') is null then return; end if;
      execute 'select decrypted_secret from vault.decrypted_secrets where name = ''copia_drive_cron''' into s;
      if s is null then return; end if;
      execute 'select net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 150000)'
        using u, jsonb_build_object('Content-Type', 'application/json', 'x-agendador', s), '{}'::jsonb;
    end $f$;
    revoke execute on function public.copia_chama() from public, anon, authenticated;
  end if;

  if to_regprocedure('public.copia_estado()') is null then
    create function public.copia_estado() returns jsonb
    language plpgsql stable security definer set search_path = public as $f$
    declare i jsonb; seg text; agendado boolean := false;
    begin
      if not public.eh_gestao() then return null; end if;
      select info, segredo into i, seg from public.integracoes where nome = 'google-drive';
      if to_regclass('cron.job') is not null then
        execute 'select exists (select 1 from cron.job where jobname = ''copia-drive'' and active)' into agendado;
      end if;
      return jsonb_build_object(
        'ligado', coalesce(seg, '') <> '',
        'agendado', agendado,
        'conta', i->>'conta',
        'ultima_copia', i->>'ultima_copia',
        'arquivo', i->>'arquivo',
        'tamanho', i->'tamanho',
        'extras_em', i->>'extras_em',
        'erro', i->>'erro',
        'erro_em', i->>'erro_em',
        'precisa_ligar', coalesce((i->>'precisa_ligar')::boolean, false));
    end $f$;
    revoke execute on function public.copia_estado() from public, anon;
    grant execute on function public.copia_estado() to authenticated;
  end if;
end $$;

-- Sem o endereço (outro cliente, ou o ensaio de restauração): não agenda nada e só avisa.
do $$ begin
  if not exists (select 1 from public.copia_config where id = 1 and url like 'https://%') then
    raise notice 'Sem o endereço da função em copia_config: cópia no Google Drive NÃO agendada.';
    return;
  end if;
  perform cron.schedule('copia-drive', '7 2 * * *', 'select public.copia_chama()');
end $$;
