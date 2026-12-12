-- 025: pagamentos de cada parcela do Conta Azul (baixas) — 10/12/2026. Precisa da 020 e da 021.
-- SÓ ACRESCENTA: duas funções e um horário no pg_cron. Não cria tabela, não apaga nem muda dado nenhum.
--   ca_parcelas_pendentes(n)  quais parcelas buscar: contas a receber/pagar com algo pago que ainda não têm a parcela
--                             guardada (ca_registros, tipo 'parcelas'), ou que mudaram no Conta Azul depois da última busca;
--                             as mais novas primeiro. Só a chave de serviço chama (a função conta-azul-cofre).
--   ca_parcelas_passo()       o agendador: chama a função (modo parcelas) só se houver pendentes.
--   horário 'conta-azul-cofre-parcelas' a cada 2 min. Na primeira vez são ~12 mil parcelas (cerca de 1 hora em pedaços);
--   depois, só as que a busca da noite trouxe alteradas. Desligar: select cron.unschedule('conta-azul-cofre-parcelas');
-- Pode rodar de novo sem problema.
do $$ begin
  if to_regclass('public.ca_registros') is null then
    raise notice 'Sem ca_registros (migração 020): parcelas NÃO ligadas.';
    return;
  end if;

  if to_regprocedure('public.ca_parcelas_pendentes(integer)') is null then
    create function public.ca_parcelas_pendentes(n int default 60) returns table (id text, de text)
    language sql stable security definer set search_path = public as $f$
      select c.id, case c.tipo when 'contas_a_receber' then 'receber' else 'pagar' end
      from public.ca_registros c
      left join public.ca_registros p on p.tipo = 'parcelas' and p.id = c.id
      where c.tipo in ('contas_a_receber', 'contas_a_pagar')
        and ((p.id is null and coalesce((c.dados->>'pago')::numeric, 0) > 0)
          or (p.id is not null and c.alterado_em is not null and c.alterado_em > p.sincronizado))
      order by c.data desc nulls last, c.id
      limit greatest(1, least(coalesce(n, 60), 500))
    $f$;
    revoke execute on function public.ca_parcelas_pendentes(integer) from public, anon, authenticated;
  end if;

  if to_regprocedure('public.ca_parcelas_passo()') is null then
    create function public.ca_parcelas_passo() returns void
    language plpgsql security definer set search_path = public as $f$
    begin
      if exists (select 1 from public.ca_parcelas_pendentes(1)) then
        perform public.ca_cofre_chama('parcelas');
      end if;
    end $f$;
    revoke execute on function public.ca_parcelas_passo() from public, anon, authenticated;
  end if;
end $$;

do $$ begin
  if to_regprocedure('public.ca_cofre_chama(text)') is null
     or not exists (select 1 from public.ca_config where id = 1 and cofre_url like 'https://%') then
    raise notice 'Sem o endereço da função em ca_config.cofre_url: horário das parcelas NÃO ligado.';
    return;
  end if;
  perform cron.schedule('conta-azul-cofre-parcelas', '*/2 * * * *', 'select public.ca_parcelas_passo()');
end $$;
