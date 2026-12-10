-- 026: Caixa realizado (o dinheiro que entrou e saiu) — 10/12/2026. Precisa da 020 e da 025 (pagamentos de cada parcela).
-- SÓ ACRESCENTA duas funções de leitura; não cria tabela, não apaga nem muda dado nenhum.
--   fin_caixa(de, ate)                         entrou, saiu e resultado no período; por conta (com transferências); por dia.
--   fin_caixa_lista(de, ate, conta, sentido)   os pagamentos e transferências do período (até 300), de uma conta e/ou só entradas ou saídas.
-- Entrada/saída = cada baixa das parcelas (ca_registros tipo 'parcelas'), na data do pagamento e pelo valor líquido
-- (já sem a tarifa do boleto). Transferência entre contas muda o saldo de cada conta, mas não o total da empresa.
-- Só a gestão (eh_gestao). Enquanto a busca dos pagamentos não termina, "faltam" diz quantas contas pagas ainda não vieram.
-- Pode rodar de novo sem problema (só cria se ainda não existir).
do $$ begin
  if to_regclass('public.ca_registros') is null then
    raise notice 'Sem ca_registros (migração 020): caixa NÃO criado.';
    return;
  end if;

  -- Movimentos de um período: uma linha por baixa e duas por transferência (sai de uma conta, entra na outra).
  if to_regprocedure('public.fin_caixa_mov(date,date)') is null then
    create function public.fin_caixa_mov(de date, ate date)
    returns table (dia date, v numeric, cid text, cnome text, pid text, transf boolean, descr text, pessoa text, cat text, metodo text)
    language sql stable security definer set search_path = public as $f$
      select left(b->>'data_pagamento', 10)::date,
             case when coalesce(b->>'tipo_evento_financeiro', case p.dados->>'de' when 'receber' then 'RECEITA' else 'DESPESA' end) = 'RECEITA' then 1 else -1 end
               * coalesce((b->'valor_composicao'->>'valor_liquido')::numeric, (b->'valor_composicao'->>'valor_bruto')::numeric, 0),
             coalesce(b->'conta_financeira'->>'id', p.dados->'conta_financeira'->>'id', ''),
             coalesce(b->'conta_financeira'->>'nome', p.dados->'conta_financeira'->>'nome', '(sem conta)'),
             p.id, false,
             coalesce(nullif(c.dados->>'descricao', ''), p.dados->>'descricao', ''),
             coalesce(c.dados->'cliente'->>'nome', c.dados->'fornecedor'->>'nome', ''),
             coalesce(c.dados->'categorias'->0->>'nome', ''),
             coalesce(b->>'metodo_pagamento', p.dados->>'metodo_pagamento', '')
      from public.ca_registros p
      cross join lateral jsonb_array_elements(case jsonb_typeof(p.dados->'baixas') when 'array' then p.dados->'baixas' else '[]'::jsonb end) b
      left join public.ca_registros c on c.tipo = case p.dados->>'de' when 'receber' then 'contas_a_receber' else 'contas_a_pagar' end and c.id = p.id
      where p.tipo = 'parcelas' and p.data >= de
        and (case when (b->>'data_pagamento') ~ '^\d{4}-\d{2}-\d{2}' then left(b->>'data_pagamento', 10)::date end) between de and ate
      union all
      select t.data, s.sinal * coalesce((t.dados->'origem'->'composicao_valor'->>'valor_liquido')::numeric, (t.dados->>'valor')::numeric, 0),
             coalesce(t.dados->s.lado->'conta_financeira'->>'id', ''), coalesce(t.dados->s.lado->'conta_financeira'->>'nome', '(sem conta)'),
             t.id, true, coalesce(nullif(t.dados->>'descricao', ''), 'Transferência'),
             case s.lado when 'origem' then 'Para ' || coalesce(t.dados->'destino'->'conta_financeira'->>'nome', '?') else 'De ' || coalesce(t.dados->'origem'->'conta_financeira'->>'nome', '?') end,
             '', ''
      from public.ca_registros t cross join (values ('origem', -1), ('destino', 1)) s(lado, sinal)
      where t.tipo = 'transferencias' and t.data between de and ate
    $f$;
    revoke execute on function public.fin_caixa_mov(date, date) from public, anon, authenticated;
  end if;

  if to_regprocedure('public.fin_caixa(date,date)') is null then
    create function public.fin_caixa(de date default null, ate date default null) returns jsonb
    language plpgsql stable security definer set search_path = public as $f$
    declare h date := (now() at time zone 'America/Sao_Paulo')::date;
            d0 date := coalesce(de, date_trunc('month', h)::date);
            d1 date := coalesce(ate, (date_trunc('month', coalesce(de, h)) + interval '1 month - 1 day')::date);
    begin
      if not public.eh_gestao() then return null; end if;
      if d1 < d0 or d1 - d0 > 400 then return null; end if;
      return (
        with m as (select * from public.fin_caixa_mov(d0, d1)), r as (select * from m where not transf)
        select jsonb_build_object(
          'de', d0, 'ate', d1,
          'atualizado', (select max(sincronizado) from public.ca_registros where tipo = 'parcelas'),
          'faltam', (select count(*) from public.ca_registros c where c.tipo in ('contas_a_receber', 'contas_a_pagar')
                       and coalesce((c.dados->>'pago')::numeric, 0) > 0
                       and not exists (select 1 from public.ca_registros p where p.tipo = 'parcelas' and p.id = c.id)),
          'entradas', jsonb_build_object('n', (select count(*) from r where v > 0), 'v', (select coalesce(sum(v), 0) from r where v > 0)),
          'saidas', jsonb_build_object('n', (select count(*) from r where v < 0), 'v', (select coalesce(-sum(v), 0) from r where v < 0)),
          'contas', (select coalesce(jsonb_agg(x order by x.entradas + x.saidas desc), '[]'::jsonb) from (
             select cid id, max(cnome) nome,
                    coalesce(sum(v) filter (where v > 0 and not transf), 0) entradas, coalesce(-sum(v) filter (where v < 0 and not transf), 0) saidas,
                    coalesce(sum(v) filter (where transf), 0) transf, count(*) n
             from m group by cid) x),
          'dias', (select coalesce(jsonb_agg(x order by x.dia), '[]'::jsonb) from (
             select dia, coalesce(sum(v) filter (where v > 0), 0) e, coalesce(-sum(v) filter (where v < 0), 0) s from r group by dia) x)));
    end $f$;
    revoke execute on function public.fin_caixa(date, date) from public, anon;
    grant execute on function public.fin_caixa(date, date) to authenticated;
  end if;

  if to_regprocedure('public.fin_caixa_lista(date,date,text,text)') is null then
    create function public.fin_caixa_lista(de date, ate date, conta text default null, sentido text default null) returns jsonb
    language plpgsql stable security definer set search_path = public as $f$
    begin
      if not public.eh_gestao() then return null; end if;
      if de is null or ate is null or ate < de or ate - de > 400 then return '[]'::jsonb; end if;
      return (select coalesce(jsonb_agg(x order by x.dia desc, abs(x.v) desc), '[]'::jsonb) from (
        select dia, v, cnome conta, transf, descr, pessoa, cat, metodo from public.fin_caixa_mov(de, ate)
        where (conta is null or cid = conta)
          and (sentido is null or (sentido = 'entrada' and v > 0 and (conta is not null or not transf)) or (sentido = 'saida' and v < 0 and (conta is not null or not transf)))
        order by dia desc, abs(v) desc limit 300) x);
    end $f$;
    revoke execute on function public.fin_caixa_lista(date, date, text, text) from public, anon;
    grant execute on function public.fin_caixa_lista(date, date, text, text) to authenticated;
  end if;
end $$;
