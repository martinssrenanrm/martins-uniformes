-- 030: produtos e estoque do Conta Azul e lista de vendas (só leitura) — 10/12/2026. Precisa da 020 (ca_registros) e da 009 (ca_vendas).
-- SÓ ACRESCENTA duas funções de leitura; não cria tabela, não apaga nem muda dado nenhum. Só a gestão (eh_gestao).
--   ca_produtos(q, filtro)  produtos do Conta Azul (cópia em ca_registros tipo 'produtos'): busca por nome ou código e filtro
--                           ('todos', 'com_saldo', 'abaixo' = abaixo do estoque mínimo, 'zerado' = saldo zero ou negativo,
--                           'nenhum' = só o resumo, sem lista: é o que a tela Início usa).
--                           Devolve no máximo 300 e o resumo do estoque (quantos, valor pelo custo médio, abaixo do mínimo, zerados).
--   vendas_lista(de, ate)   vendas aprovadas e faturadas do período (no máximo 300, a mais nova primeiro; até 62 dias),
--                           com o total, quantas são e quando a cópia das vendas foi atualizada.
-- Pode rodar de novo sem problema (só cria se ainda não existir).
do $$ begin
  if to_regclass('public.ca_registros') is not null and to_regprocedure('public.ca_produtos(text,text)') is null then
    create function public.ca_produtos(q text default null, filtro text default 'todos') returns jsonb
    language plpgsql stable security definer set search_path = public as $f$
    begin
      if not public.eh_gestao() then return null; end if;
      return (
        with p as (
          select r.id, r.dados->>'codigo' codigo, r.dados->>'nome' nome,
                 case when (r.dados->>'saldo') ~ '^-?[0-9]+(\.[0-9]+)?$' then (r.dados->>'saldo')::numeric else 0 end saldo,
                 case when (r.dados->>'custo_medio') ~ '^-?[0-9]+(\.[0-9]+)?$' then (r.dados->>'custo_medio')::numeric else 0 end custo,
                 case when (r.dados->>'valor_venda') ~ '^-?[0-9]+(\.[0-9]+)?$' then (r.dados->>'valor_venda')::numeric else 0 end preco,
                 case when (r.dados->>'estoque_minimo') ~ '^-?[0-9]+(\.[0-9]+)?$' then (r.dados->>'estoque_minimo')::numeric else 0 end minimo,
                 case when (r.dados->>'estoque_maximo') ~ '^-?[0-9]+(\.[0-9]+)?$' then (r.dados->>'estoque_maximo')::numeric else 0 end maximo,
                 coalesce(r.dados->>'status', 'ATIVO') status, r.sincronizado
            from public.ca_registros r
           where r.tipo = 'produtos' and coalesce(r.dados->>'tipo', 'PRODUCT') !~* 'serv'
        ),
        f as (
          select * from p
           where (coalesce(trim(q), '') = '' or lower(nome) like '%' || lower(trim(q)) || '%' or lower(codigo) like lower(trim(q)) || '%')
             and case coalesce(filtro, 'todos')
                   when 'com_saldo' then saldo > 0
                   when 'abaixo' then minimo > 0 and saldo < minimo
                   when 'zerado' then saldo <= 0
                   when 'nenhum' then false
                   else true end
        )
        select jsonb_build_object(
          'resumo', (select jsonb_build_object('n', count(*), 'com_saldo', count(*) filter (where saldo > 0),
                                               'valor', round(coalesce(sum(saldo * custo) filter (where saldo > 0), 0), 2),
                                               'abaixo', count(*) filter (where minimo > 0 and saldo < minimo),
                                               'zerado', count(*) filter (where saldo <= 0)) from p),
          'achados', (select count(*) from f),
          'lista', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'nome', nome, 'saldo', saldo, 'custo', custo,
                                                               'preco', preco, 'minimo', minimo, 'maximo', maximo) order by nome), '[]'::jsonb)
                      from (select * from f order by nome limit 300) x),
          'atualizado', (select max(sincronizado) from p)
        )
      );
    end $f$;
    revoke execute on function public.ca_produtos(text, text) from public, anon;
    grant execute on function public.ca_produtos(text, text) to authenticated;
  end if;

  if to_regclass('public.ca_vendas') is not null and to_regprocedure('public.vendas_lista(date,date)') is null then
    create function public.vendas_lista(de date, ate date) returns jsonb
    language plpgsql stable security definer set search_path = public as $f$
    begin
      if not public.eh_gestao() then return null; end if;
      if de is null or ate is null or ate < de or ate - de > 62 then return null; end if;
      return (
        with v as (
          select * from public.ca_vendas
           where situacao in ('APROVADO', 'FATURADO') and tipo is distinct from 'SALE_PROPOSAL' and data between de and ate
        )
        select jsonb_build_object(
          'n', (select count(*) from v),
          'total', (select coalesce(sum(total), 0) from v),
          'lista', (select coalesce(jsonb_agg(jsonb_build_object('numero', numero, 'data', data, 'situacao', situacao, 'total', total,
                                                               'cliente', cliente_nome, 'vendedor', vendedor) order by data desc, numero desc), '[]'::jsonb)
                      from (select * from v order by data desc, numero desc limit 300) x),
          'atualizado', (select max(sincronizado) from public.ca_vendas)
        )
      );
    end $f$;
    revoke execute on function public.vendas_lista(date, date) from public, anon;
    grant execute on function public.vendas_lista(date, date) to authenticated;
  end if;
end $$;
