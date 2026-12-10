-- 020: cofre do Conta Azul (10/12/2026). Guarda no banco tudo o que está no Conta Azul, para o sistema não depender
-- dele depois que o contrato acabar. Quem busca é a função "conta-azul-cofre" (supabase/functions/conta-azul-cofre).
-- 1) ca_registros: um registro do Conta Azul por linha (tipo + id), com a resposta inteira em "dados".
--    Lê só a gestão e o escritório; grava só o servidor (a função, com a chave de serviço).
-- 2) ca_registros_contagem(): quantos há de cada tipo e por ano, para a conferência semanal contra o Conta Azul.
-- 3) Agendador (só se o endereço da função estiver em ca_config.cofre_url; não fica no código, muda por cliente):
--    - carga completa: a cada 2 min, um pedaço por vez, até terminar (depois não chama mais);
--    - noite: às 02:50 traz o que mudou;  - conferência: domingo às 03:10 compara as contagens.
--    Antes desta:  insert into public.ca_config (id, cofre_url) values (1, 'https://<ref>.supabase.co/functions/v1/conta-azul-cofre')
--                  on conflict (id) do update set cofre_url = excluded.cofre_url;
--    Desligar: select cron.unschedule('conta-azul-cofre-carga'); select cron.unschedule('conta-azul-cofre-noite');
--              select cron.unschedule('conta-azul-cofre-conferir');
-- Usa o segredo do agendador (Vault 'conta_azul_cron', da 015) e a trava/token da 014. Pode rodar de novo sem problema.

create table if not exists public.ca_registros (
  tipo         text not null,
  id           text not null,
  dados        jsonb not null,
  data         date,          -- data principal: vencimento, emissão, data do orçamento, da transferência
  alterado_em  timestamptz,
  sincronizado timestamptz not null default now(),
  primary key (tipo, id)
);
create index if not exists ca_registros_tipo_data_idx on public.ca_registros (tipo, data);
alter table public.ca_registros enable row level security;
drop policy if exists ca_registros_ler on public.ca_registros;
create policy ca_registros_ler on public.ca_registros for select to authenticated using (public.ca_pode_buscar());
revoke all on public.ca_registros from anon;
revoke insert, update, delete, truncate on public.ca_registros from authenticated;
grant select on public.ca_registros to authenticated;

create or replace function public.ca_registros_contagem() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(tipo, jsonb_build_object('total', total, 'por_ano', por_ano)), '{}'::jsonb)
  from (
    select tipo, sum(n)::int as total,
           coalesce(jsonb_object_agg(ano::text, n) filter (where ano is not null), '{}'::jsonb) as por_ano
    from (select tipo, extract(year from data)::int as ano, count(*)::int as n from public.ca_registros group by 1, 2) x
    group by tipo
  ) y;
$$;
revoke execute on function public.ca_registros_contagem() from public, anon, authenticated;

create table if not exists public.ca_config (id int primary key default 1 check (id = 1), funcao_url text);
alter table public.ca_config add column if not exists cofre_url text;
alter table public.ca_config enable row level security;
revoke all on public.ca_config from anon, authenticated;

create or replace function public.ca_cofre_chama(modo text) returns void
language plpgsql security definer set search_path = public as $$
declare u text; s text;
begin
  select cofre_url into u from public.ca_config where id = 1;
  if u is null or u not like 'https://%' or to_regclass('vault.decrypted_secrets') is null then return; end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = ''conta_azul_cron''' into s;
  if s is null then return; end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 150000)'
    using u, jsonb_build_object('Content-Type', 'application/json', 'x-agendador', s), jsonb_build_object('modo', modo);
end $$;
revoke execute on function public.ca_cofre_chama(text) from public, anon, authenticated;

-- Carga completa em pedaços: só chama enquanto não terminou (depois o horário fica parado, sem gastar nada).
create or replace function public.ca_cofre_passo() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.integracoes where nome = 'conta-azul' and (info->'cofre'->>'carga_completa') is null) then
    perform public.ca_cofre_chama('carga');
  end if;
end $$;
revoke execute on function public.ca_cofre_passo() from public, anon, authenticated;

do $$ begin
  if not exists (select 1 from public.ca_config where id = 1 and cofre_url like 'https://%') then
    raise notice 'Sem o endereço da função em ca_config.cofre_url: agendador do cofre NÃO ligado.';
    return;
  end if;
  if to_regclass('cron.job') is null then
    raise notice 'Sem o pg_cron: agendador do cofre NÃO ligado.';
    return;
  end if;
  -- horários em UTC (Brasília = UTC-3)
  perform cron.schedule('conta-azul-cofre-carga', '*/2 * * * *', 'select public.ca_cofre_passo()');
  perform cron.schedule('conta-azul-cofre-noite', '50 5 * * *', 'select public.ca_cofre_chama(''noite'')');
  perform cron.schedule('conta-azul-cofre-conferir', '10 6 * * 0', 'select public.ca_cofre_chama(''conferir'')');
end $$;
