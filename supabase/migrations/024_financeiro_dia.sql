-- 024: Financeiro do dia (só leitura) — 10/12/2026. Precisa da 020 (ca_registros, a cópia do Conta Azul).
-- SÓ ACRESCENTA duas funções de leitura; não cria tabela, não apaga nem muda dado nenhum.
--   fin_resumo(hoje)              a receber e a pagar em aberto: vencido, vence hoje, resto do mês, depois; clientes atrasados.
--   fin_lista(tipo, faixa, hoje)  as contas de uma faixa (até 300) ou, com faixa 'por_pessoa', os vencidos somados por cliente/fornecedor.
-- Só a gestão (eh_gestao). As contas são calculadas no banco: o app recebe só o resumo ou a lista pedida (tráfego pequeno).
-- Em aberto = situação diferente de recebida/paga, perdida ou cancelada, e com valor a pagar (nao_pago) maior que zero.
-- A baixa continua no Conta Azul até a troca; a cópia é atualizada toda madrugada (função conta-azul-cofre).
-- Pode rodar de novo sem problema (só cria se ainda não existir).

do $$ begin
  if to_regclass('public.ca_registros') is null then
    raise notice 'Sem ca_registros (migração 020): financeiro do dia NÃO criado.';
    return;
  end if;

  if to_regprocedure('public.fin_resumo(date)') is null then
    create function public.fin_resumo(hoje date default null) returns jsonb
    language plpgsql stable security definer set search_path = public as $f$
    declare h date := coalesce(hoje, (now() at time zone 'America/Sao_Paulo')::date);
            fm date := (date_trunc('month', coalesce(hoje, (now() at time zone 'America/Sao_Paulo')::date)) + interval '1 month - 1 day')::date;
            r jsonb := '{}'::jsonb; t text;
    begin
      if not public.eh_gestao() then return null; end if;
      foreach t in array array['contas_a_receber', 'contas_a_pagar'] loop
        r := r || jsonb_build_object(t, (
          with ab as (
            select data, (dados->>'nao_pago')::numeric v,
                   coalesce(dados->'cliente'->>'id', dados->'fornecedor'->>'id', dados->'cliente'->>'nome', dados->'fornecedor'->>'nome', '(sem cadastro)') p
            from public.ca_registros
            where tipo = t and data is not null
              and coalesce(dados->>'status', '') not in ('ACQUITTED', 'LOST', 'CANCELED', 'CANCELLED')
              and coalesce((dados->>'nao_pago')::numeric, 0) > 0)
          select jsonb_build_object(
            'vencido', jsonb_build_object('n', count(*) filter (where data < h), 'v', coalesce(sum(v) filter (where data < h), 0)),
            'hoje',    jsonb_build_object('n', count(*) filter (where data = h), 'v', coalesce(sum(v) filter (where data = h), 0)),
            'mes',     jsonb_build_object('n', count(*) filter (where data > h and data <= fm), 'v', coalesce(sum(v) filter (where data > h and data <= fm), 0)),
            'depois',  jsonb_build_object('n', count(*) filter (where data > fm), 'v', coalesce(sum(v) filter (where data > fm), 0)),
            'pessoas_atrasadas', count(distinct p) filter (where data < h))
          from ab));
      end loop;
      return jsonb_build_object(
        'hoje', h, 'fim_mes', fm,
        'atualizado', (select max(sincronizado) from public.ca_registros where tipo in ('contas_a_receber', 'contas_a_pagar')),
        'receber', r->'contas_a_receber', 'pagar', r->'contas_a_pagar');
    end $f$;
    revoke execute on function public.fin_resumo(date) from public, anon;
    grant execute on function public.fin_resumo(date) to authenticated;
  end if;

  if to_regprocedure('public.fin_lista(text,text,date)') is null then
    create function public.fin_lista(qual text, faixa text, hoje date default null) returns jsonb
    language plpgsql stable security definer set search_path = public as $f$
    declare h date := coalesce(hoje, (now() at time zone 'America/Sao_Paulo')::date);
            fm date := (date_trunc('month', coalesce(hoje, (now() at time zone 'America/Sao_Paulo')::date)) + interval '1 month - 1 day')::date;
            t text := case qual when 'receber' then 'contas_a_receber' when 'pagar' then 'contas_a_pagar' end;
            out jsonb;
    begin
      if not public.eh_gestao() then return null; end if;
      if t is null or faixa not in ('vencido', 'hoje', 'mes', 'depois', 'por_pessoa') then return '[]'::jsonb; end if;
      with ab as (
        select id, data, (dados->>'nao_pago')::numeric v, (dados->>'total')::numeric total,
               coalesce(dados->>'descricao', '') descr,
               coalesce(dados->'cliente'->>'nome', dados->'fornecedor'->>'nome', '') pessoa,
               coalesce(dados->'cliente'->>'id', dados->'fornecedor'->>'id', dados->'cliente'->>'nome', dados->'fornecedor'->>'nome', '') pid,
               coalesce(dados->'categorias'->0->>'nome', '') cat
        from public.ca_registros
        where tipo = t and data is not null
          and coalesce(dados->>'status', '') not in ('ACQUITTED', 'LOST', 'CANCELED', 'CANCELLED')
          and coalesce((dados->>'nao_pago')::numeric, 0) > 0)
      select case when faixa = 'por_pessoa' then
        (select coalesce(jsonb_agg(x order by x.v desc), '[]'::jsonb) from (
           select max(pessoa) pessoa, count(*) n, sum(v) v, min(data) desde
           from ab where data < h group by pid order by sum(v) desc limit 300) x)
      else
        (select coalesce(jsonb_agg(x order by case when faixa = 'vencido' then -(x.venc - h) else (x.venc - h) end, x.pessoa), '[]'::jsonb) from (
           select id, data venc, v aberto, total, descr, pessoa, cat from ab
           where case faixa when 'vencido' then data < h when 'hoje' then data = h when 'mes' then data > h and data <= fm else data > fm end
           order by case when faixa = 'vencido' then -(data - h) else (data - h) end, pessoa limit 300) x)
      end into out;
      return out;
    end $f$;
    revoke execute on function public.fin_lista(text, text, date) from public, anon;
    grant execute on function public.fin_lista(text, text, date) to authenticated;
  end if;
end $$;
