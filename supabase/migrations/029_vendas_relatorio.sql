-- 029: relatório de vendas e orçamentos em aberto (só leitura) — 10/12/2026. Precisa da 009 e da 013 (ca_vendas com itens e vendedor).
-- SÓ ACRESCENTA duas funções de leitura; não cria tabela, não apaga nem muda dado nenhum.
--   vendas_relatorio(de, ate)  só a gestão: vendas aprovadas e faturadas do período (total, ticket médio, por mês, por vendedor,
--                              peças mais vendidas, clientes, novos × que já compravam) e os orçamentos feitos no período
--                              (quantos, valor, recusados, e em quantos o mesmo cliente comprou em até 60 dias).
--   orcamentos_abertos(desde)  gestão e escritório: orçamentos em aberto desde a data (no máximo 300), com as peças, para virar pedido.
-- No Conta Azul o orçamento e a venda são registros separados (o número segue a mesma sequência, nunca repete), sem ligação entre
-- eles: "comprou" é o mesmo cliente com venda aprovada/faturada de até 60 dias depois do orçamento (aproximado).
-- Vendedor e peças vêm do detalhe de cada venda (função conta-azul): as do último ano chegam aos poucos, de madrugada;
-- "sem_detalhe" diz quantas vendas do período ainda não têm. Serviços ficam de fora das peças.
-- Pode rodar de novo sem problema (só cria se ainda não existir).
do $$ begin
  if to_regclass('public.ca_vendas') is null then
    raise notice 'Sem ca_vendas (migração 009): relatório NÃO criado.';
    return;
  end if;

  if to_regprocedure('public.vendas_relatorio(date,date)') is null then
    create function public.vendas_relatorio(de date, ate date) returns jsonb
    language plpgsql stable security definer set search_path = public as $f$
    begin
      if not public.eh_gestao() then return null; end if;
      if de is null or ate is null or ate < de or ate - de > 400 then return null; end if;
      return (
        with v as (
          select id, numero, data, coalesce(total, 0) total, coalesce(nullif(cliente_id, ''), cliente_nome) cli, cliente_nome,
                 vendedor, itens, detalhe_em
            from public.ca_vendas
           where situacao in ('APROVADO', 'FATURADO') and tipo is distinct from 'SALE_PROPOSAL' and data between de and ate
        ),
        it as (
          select coalesce(nullif(trim(i->>'nome'), ''), 'Sem nome') nome,
                 case when (i->>'quantidade') ~ '^-?[0-9]+(\.[0-9]+)?$' then (i->>'quantidade')::numeric else 0 end qt,
                 case when (i->>'valor') ~ '^-?[0-9]+(\.[0-9]+)?$' then (i->>'valor')::numeric else 0 end un, v.id
            from v, jsonb_array_elements(case when jsonb_typeof(v.itens) = 'array' then v.itens else '[]'::jsonb end) i
           where coalesce(i->>'tipo', '') !~* 'servi'
        ),
        o as (
          select o.data, coalesce(o.total, 0) total, o.situacao,
                 exists (select 1 from public.ca_vendas s
                          where s.situacao in ('APROVADO', 'FATURADO') and s.tipo is distinct from 'SALE_PROPOSAL'
                            and coalesce(nullif(s.cliente_id, ''), s.cliente_nome) = coalesce(nullif(o.cliente_id, ''), o.cliente_nome)
                            and s.data between o.data and o.data + 60) comprou
            from public.ca_vendas o
           where o.situacao in ('ORCAMENTO', 'ORCAMENTO_RECUSADO') and o.data between de and ate
        ),
        cl as (
          select cli, max(cliente_nome) nome, sum(total) tot, count(*) n,
                 not exists (select 1 from public.ca_vendas s
                              where s.situacao in ('APROVADO', 'FATURADO') and s.tipo is distinct from 'SALE_PROPOSAL'
                                and coalesce(nullif(s.cliente_id, ''), s.cliente_nome) = v.cli and s.data < de) novo
            from v group by cli
        )
        select jsonb_build_object(
          'de', de, 'ate', ate,
          'total', (select coalesce(sum(total), 0) from v),
          'n', (select count(*) from v),
          'meses', (select coalesce(jsonb_agg(jsonb_build_object('mes', m, 'total', t, 'n', n) order by m), '[]'::jsonb)
                      from (select to_char(data, 'YYYY-MM') m, sum(total) t, count(*) n from v group by 1) x),
          'sem_detalhe', (select jsonb_build_object('n', count(*), 'v', coalesce(sum(total), 0)) from v where detalhe_em is null),
          'vendedores', (select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'total', t, 'n', n) order by t desc), '[]'::jsonb)
                           from (select nullif(trim(vendedor), '') nome, sum(total) t, count(*) n from v
                                  where detalhe_em is not null group by 1) x),
          'produtos', (select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'qt', qt, 'v', val, 'n', n) order by val desc), '[]'::jsonb)
                         from (select nome, sum(qt) qt, round(sum(qt * un), 2) val, count(distinct id) n from it
                                group by nome order by 3 desc limit 30) x),
          'clientes', (select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'total', tot, 'n', n, 'novo', novo) order by tot desc), '[]'::jsonb)
                         from (select * from cl order by tot desc limit 10) x),
          'clientes_n', (select count(*) from cl),
          'novos', (select jsonb_build_object('n', count(*), 'v', coalesce(sum(tot), 0)) from cl where novo),
          'orcamentos', (select jsonb_build_object('n', count(*), 'v', coalesce(sum(total), 0),
                                                   'recusados', count(*) filter (where situacao = 'ORCAMENTO_RECUSADO'),
                                                   'comprou', count(*) filter (where comprou),
                                                   'comprou_v', coalesce(sum(total) filter (where comprou), 0)) from o),
          'atualizado', (select max(sincronizado) from public.ca_vendas)
        )
      );
    end $f$;
    revoke execute on function public.vendas_relatorio(date, date) from public, anon;
    grant execute on function public.vendas_relatorio(date, date) to authenticated;
  end if;

  if to_regprocedure('public.orcamentos_abertos(date)') is null then
    create function public.orcamentos_abertos(desde date) returns jsonb
    language plpgsql stable security definer set search_path = public as $f$
    begin
      if not public.ca_pode_buscar() then return null; end if;
      if desde is null then return null; end if;
      return (
        select coalesce(jsonb_agg(x.j order by x.data desc, x.numero desc), '[]'::jsonb)
          from (
            select o.data, o.numero, jsonb_build_object(
                     'id', o.id, 'numero', o.numero, 'data', o.data, 'situacao', o.situacao, 'total', o.total,
                     'cliente_id', o.cliente_id, 'cliente', o.cliente_nome, 'vendedor', o.vendedor,
                     'itens', o.itens, 'detalhe', o.detalhe,
                     'comprou', (select s.numero from public.ca_vendas s
                                  where s.situacao in ('APROVADO', 'FATURADO') and s.tipo is distinct from 'SALE_PROPOSAL'
                                    and coalesce(nullif(s.cliente_id, ''), s.cliente_nome) = coalesce(nullif(o.cliente_id, ''), o.cliente_nome)
                                    and s.data between o.data and o.data + 60
                                  order by s.data limit 1)) j
              from public.ca_vendas o
             where o.situacao = 'ORCAMENTO' and o.data >= desde
             order by o.data desc, o.numero desc
             limit 300
          ) x
      );
    end $f$;
    revoke execute on function public.orcamentos_abertos(date) from public, anon;
    grant execute on function public.orcamentos_abertos(date) to authenticated;
  end if;
end $$;
