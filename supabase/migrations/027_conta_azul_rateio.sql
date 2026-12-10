-- 027: rateio por categoria das parcelas do Conta Azul, para a DRE — 10/12/2026. Precisa da 020, 021 e 025.
-- SÓ ACRESCENTA: duas funções novas e um horário novo no pg_cron. Não substitui as funções da 025 (ficam como estão),
-- não cria tabela, não apaga nem muda dado nenhum.
--   ca_parcelas_faltam(n)    como ca_parcelas_pendentes (025), e também: contas com mais de uma categoria (mesmo sem nada
--                            pago) e parcelas já guardadas dessas contas que ainda não têm o rateio. Só a chave de serviço.
--                            A função conta-azul-cofre usa esta quando existe; sem ela, volta para a da 025.
--   ca_parcelas_passo2()     o agendador: chama a função (modo parcelas) só se houver pendentes por esta regra.
--   horário 'conta-azul-cofre-parcelas-rateio' a cada 2 min. O da 025 continua; quando os dois caem juntos, um espera a trava
--   (não busca duas vezes). Desligar: select cron.unschedule('conta-azul-cofre-parcelas-rateio');
-- Pode rodar de novo sem problema.
do $$ begin
  if to_regclass('public.ca_registros') is null then
    raise notice 'Sem ca_registros (migração 020): rateio NÃO ligado.';
    return;
  end if;

  if to_regprocedure('public.ca_parcelas_faltam(integer)') is null then
    create function public.ca_parcelas_faltam(n int default 60) returns table (id text, de text)
    language sql stable security definer set search_path = public as $f$
      select c.id, case c.tipo when 'contas_a_receber' then 'receber' else 'pagar' end
      from public.ca_registros c
      left join public.ca_registros p on p.tipo = 'parcelas' and p.id = c.id
      where c.tipo in ('contas_a_receber', 'contas_a_pagar')
        and ((p.id is null and (coalesce((c.dados->>'pago')::numeric, 0) > 0
                                or (jsonb_typeof(c.dados->'categorias') = 'array' and jsonb_array_length(c.dados->'categorias') > 1)))
          or (p.id is not null and c.alterado_em is not null and c.alterado_em > p.sincronizado)
          or (p.id is not null and jsonb_typeof(c.dados->'categorias') = 'array' and jsonb_array_length(c.dados->'categorias') > 1
              and not coalesce((p.dados->>'sem_parcela')::boolean, false) and p.dados->>'recusada' is null
              and jsonb_typeof(p.dados->'evento'->'rateio') is distinct from 'array'))
      order by c.data desc nulls last, c.id
      limit greatest(1, least(coalesce(n, 60), 500))
    $f$;
    revoke execute on function public.ca_parcelas_faltam(integer) from public, anon, authenticated;
  end if;

  if to_regprocedure('public.ca_parcelas_passo2()') is null then
    create function public.ca_parcelas_passo2() returns void
    language plpgsql security definer set search_path = public as $f$
    begin
      if exists (select 1 from public.ca_parcelas_faltam(1)) then
        perform public.ca_cofre_chama('parcelas');
      end if;
    end $f$;
    revoke execute on function public.ca_parcelas_passo2() from public, anon, authenticated;
  end if;
end $$;

do $$ begin
  if to_regprocedure('public.ca_cofre_chama(text)') is null
     or not exists (select 1 from public.ca_config where id = 1 and cofre_url like 'https://%') then
    raise notice 'Sem o endereço da função em ca_config.cofre_url: horário do rateio NÃO ligado.';
    return;
  end if;
  perform cron.schedule('conta-azul-cofre-parcelas-rateio', '*/2 * * * *', 'select public.ca_parcelas_passo2()');
end $$;
