-- 020: cofre do Conta Azul (10/12/2026). SÓ ACRESCENTA: cria uma tabela nova, duas funções do agendador, a contagem,
-- o tamanho do banco e uma coluna nova (vazia) em ca_config. Não apaga, não substitui e não altera nada que já existe.
-- Quem preenche a tabela é a função "conta-azul-cofre" (supabase/functions/conta-azul-cofre).
-- O agendador NÃO é ligado aqui (fica para a 021, depois de conferir a primeira carga).
-- Pode rodar de novo: cada parte confere se já existe e, se existir, não mexe.

-- 1) Tabela nova: um registro do Conta Azul por linha (tipo + id), com a resposta inteira em "dados".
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
-- Lê só a gestão e o escritório (mesma regra do botão "Buscar vendas agora"); ninguém do app grava.
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ca_registros' and policyname = 'ca_registros_ler') then
    create policy ca_registros_ler on public.ca_registros for select to authenticated using (public.ca_pode_buscar());
  end if;
end $$;
-- Tabela nova nasce com permissões padrão do Supabase para o app; aqui ficam só as de leitura.
revoke all on public.ca_registros from anon;
revoke insert, update, delete, truncate on public.ca_registros from authenticated;
grant select on public.ca_registros to authenticated;

-- 2) Contagem por tipo e por ano, para a conferência semanal (só o servidor chama).
do $$ begin
  if to_regprocedure('public.ca_registros_contagem()') is null then
    create function public.ca_registros_contagem() returns jsonb
    language sql stable security definer set search_path = public as $f$
      select coalesce(jsonb_object_agg(tipo, jsonb_build_object('total', total, 'por_ano', por_ano)), '{}'::jsonb)
      from (
        select tipo, sum(n)::int as total,
               coalesce(jsonb_object_agg(ano::text, n) filter (where ano is not null), '{}'::jsonb) as por_ano
        from (select tipo, extract(year from data)::int as ano, count(*)::int as n from public.ca_registros group by 1, 2) x
        group by tipo
      ) y;
    $f$;
    revoke execute on function public.ca_registros_contagem() from public, anon, authenticated;
  end if;
end $$;

-- 2b) Tamanho do banco em MB: a importação para sozinha perto do limite do plano (só o servidor chama).
do $$ begin
  if to_regprocedure('public.ca_banco_mb()') is null then
    create function public.ca_banco_mb() returns int
    language sql stable security definer set search_path = public as $f$
      select (pg_database_size(current_database()) / 1048576)::int;
    $f$;
    revoke execute on function public.ca_banco_mb() from public, anon, authenticated;
  end if;
end $$;

-- 3) Coluna nova e vazia em ca_config para o endereço da função (preenchida só quando ligar o agendador).
alter table public.ca_config add column if not exists cofre_url text;

-- 4) Funções que o agendador vai usar (não fazem nada enquanto cofre_url estiver vazio).
do $$ begin
  if to_regprocedure('public.ca_cofre_chama(text)') is null then
    create function public.ca_cofre_chama(modo text) returns void
    language plpgsql security definer set search_path = public as $f$
    declare u text; s text;
    begin
      select cofre_url into u from public.ca_config where id = 1;
      if u is null or u not like 'https://%' or to_regclass('vault.decrypted_secrets') is null then return; end if;
      execute 'select decrypted_secret from vault.decrypted_secrets where name = ''conta_azul_cron''' into s;
      if s is null then return; end if;
      execute 'select net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 150000)'
        using u, jsonb_build_object('Content-Type', 'application/json', 'x-agendador', s), jsonb_build_object('modo', modo);
    end $f$;
    revoke execute on function public.ca_cofre_chama(text) from public, anon, authenticated;
  end if;
  -- Carga completa em pedaços: só chama enquanto não terminou.
  if to_regprocedure('public.ca_cofre_passo()') is null then
    create function public.ca_cofre_passo() returns void
    language plpgsql security definer set search_path = public as $f$
    begin
      if exists (select 1 from public.integracoes where nome = 'conta-azul' and (info->'cofre'->>'carga_completa') is null) then
        perform public.ca_cofre_chama('carga');
      end if;
    end $f$;
    revoke execute on function public.ca_cofre_passo() from public, anon, authenticated;
  end if;
end $$;
