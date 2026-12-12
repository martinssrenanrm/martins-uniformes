-- 028: DRE por competência e centro de custo (só leitura) — 10/12/2026. Precisa da 020 (e da 027 para o rateio exato).
-- SÓ ACRESCENTA uma função de leitura; não cria tabela, não apaga nem muda dado nenhum.
--   fin_dre(de, ate, cc)  valores do período (pela data de competência) por linha da DRE do Conta Azul e por categoria;
--                         cc = id do centro de custo ('' = sem centro de custo; null = todos).
-- Como conta: cada conta a receber (+) e a pagar (−) pelo total (pago + em aberto); perdidas ficam de fora e são mostradas à parte.
-- Conta com mais de uma categoria: dividida pelo rateio guardado na parcela (027). Enquanto o rateio não chegou, em partes iguais
-- (e "aprox" diz quantas). Categoria → linha da DRE: a lista da estrutura (categorias_dre); se a categoria não está nela,
-- a da categoria-mãe; senão a de outra categoria com a mesma entrada da DRE; senão "sem lugar na DRE".
-- Só a gestão (eh_gestao). O app monta os totais (Receita líquida, Lucro bruto…) somando as linhas até cada posição.
-- Pode rodar de novo sem problema (só cria se ainda não existir).
do $$ begin
  if to_regclass('public.ca_registros') is null then
    raise notice 'Sem ca_registros (migração 020): DRE NÃO criada.';
    return;
  end if;

  if to_regprocedure('public.fin_dre(date,date,text)') is null then
    create function public.fin_dre(de date, ate date, cc text default null) returns jsonb
    language plpgsql stable security definer set search_path = public as $f$
    begin
      if not public.eh_gestao() then return null; end if;
      if de is null or ate is null or ate < de or ate - de > 400 then return null; end if;
      return (
        with dre as (
          select g.dados->>'codigo' gcod, (g.dados->>'posicao')::int gpos, g.dados->>'descricao' gdesc,
                 s->>'codigo' scod, (s->>'posicao')::int spos, s->>'descricao' sdesc, coalesce((s->>'representa_soma_custo_medio')::boolean, false) cm, s->'categorias_financeiras' cfs
          from public.ca_registros g cross join lateral jsonb_array_elements(case jsonb_typeof(g.dados->'subitens') when 'array' then g.dados->'subitens' else '[]'::jsonb end) s
          where g.tipo = 'categorias_dre' and not coalesce((g.dados->>'indica_totalizador')::boolean, false)),
        direto as (
          select distinct on (cf->>'id') cf->>'id' cat_id, d.scod
          from dre d cross join lateral jsonb_array_elements(case jsonb_typeof(d.cfs) when 'array' then d.cfs else '[]'::jsonb end) cf
          order by cf->>'id', d.scod),
        cat as (select k.id, k.dados->>'nome' nome, k.dados->>'entrada_dre' ent, k.dados->>'categoria_pai' pai from public.ca_registros k where k.tipo = 'categorias'),
        porent as (select distinct on (cat.ent) cat.ent, d.scod from cat join direto d on d.cat_id = cat.id where cat.ent is not null order by cat.ent, d.scod),
        mapa as (select cat.id, coalesce(d1.scod, d2.scod, pe.scod) scod from cat
                 left join direto d1 on d1.cat_id = cat.id left join direto d2 on d2.cat_id = cat.pai left join porent pe on pe.ent = cat.ent),
        base as (
          select c.id, case c.tipo when 'contas_a_receber' then 1 else -1 end sinal, coalesce((c.dados->>'total')::numeric, 0) total,
                 c.dados->>'status' st,
                 case jsonb_typeof(c.dados->'categorias') when 'array' then c.dados->'categorias' else '[]'::jsonb end cats,
                 coalesce(case jsonb_typeof(c.dados->'centros_de_custo') when 'array' then c.dados->'centros_de_custo' end,
                          case jsonb_typeof(c.dados->'centros_custo') when 'array' then c.dados->'centros_custo' end, '[]'::jsonb) ccs,
                 case when jsonb_typeof(p.dados->'evento'->'rateio') = 'array'
                       and (select coalesce(sum((x->>'valor')::numeric), 0) from jsonb_array_elements(p.dados->'evento'->'rateio') x) > 0
                      then p.dados->'evento'->'rateio' end rat
          from public.ca_registros c left join public.ca_registros p on p.tipo = 'parcelas' and p.id = c.id
          where c.tipo in ('contas_a_receber', 'contas_a_pagar')
            and (c.dados->>'data_competencia') ~ '^\d{4}-\d{2}-\d{2}'
            and left(c.dados->>'data_competencia', 10)::date between de and ate
            and coalesce(c.dados->>'status', '') not in ('CANCELED', 'CANCELLED')),
        partes as (
          -- com rateio: valor da categoria / soma do rateio; dentro dela, centro de custo pelo seu valor
          select b.id, b.sinal * b.total * (ri->>'valor')::numeric / s1.sr * coalesce((cci->>'valor')::numeric / nullif(s2.scc, 0), 1) v,
                 ri->>'id_categoria' cat_id, ri->>'nome_categoria' cat_nome, coalesce(cci->>'id_centro_custo', '') cc_id, cci->>'nome_centro_custo' cc_nome, false aprox, b.st
          from base b
          cross join lateral (select sum((x->>'valor')::numeric) sr from jsonb_array_elements(b.rat) x) s1
          cross join lateral jsonb_array_elements(b.rat) ri
          left join lateral (select sum((y->>'valor')::numeric) scc from jsonb_array_elements(case jsonb_typeof(ri->'rateio_centro_custo') when 'array' then ri->'rateio_centro_custo' else '[]'::jsonb end) y) s2 on true
          left join lateral jsonb_array_elements(case when jsonb_typeof(ri->'rateio_centro_custo') = 'array' and jsonb_array_length(ri->'rateio_centro_custo') > 0 then ri->'rateio_centro_custo' end) cci on true
          where b.rat is not null
          union all
          -- sem rateio: cada categoria em partes iguais; centro de custo só quando há um
          select b.id, b.sinal * b.total / greatest(jsonb_array_length(b.cats), 1), ce->>'id', ce->>'nome',
                 case when jsonb_array_length(b.ccs) = 1 then coalesce(b.ccs->0->>'id', '') else '' end,
                 case when jsonb_array_length(b.ccs) = 1 then b.ccs->0->>'nome' end,
                 jsonb_array_length(b.cats) > 1, b.st
          from base b left join lateral jsonb_array_elements(case when jsonb_array_length(b.cats) > 0 then b.cats end) ce on true
          where b.rat is null),
        valem as (select * from partes where st is distinct from 'LOST' and (cc is null or cc_id = cc)),
        porcat as (
          select coalesce(m.scod, '') scod, v.cat_id, max(coalesce(k.nome, v.cat_nome, 'Sem categoria')) nome, sum(v.v) v, count(distinct v.id) n
          from valem v left join mapa m on m.id = v.cat_id left join cat k on k.id = v.cat_id
          group by 1, 2)
        select jsonb_build_object(
          'de', de, 'ate', ate, 'cc', cc,
          'estrutura', (select coalesce(jsonb_agg(x order by x.pos, x.tot, x.cod), '[]'::jsonb) from (
              select (g.dados->>'posicao')::int pos, coalesce((g.dados->>'indica_totalizador')::boolean, false) tot, g.dados->>'codigo' cod, g.dados->>'descricao' descr,
                     (select coalesce(jsonb_agg(jsonb_build_object('cod', s->>'codigo', 'descr', s->>'descricao', 'cm', coalesce((s->>'representa_soma_custo_medio')::boolean, false)) order by (s->>'posicao')::int), '[]'::jsonb)
                      from jsonb_array_elements(case jsonb_typeof(g.dados->'subitens') when 'array' then g.dados->'subitens' else '[]'::jsonb end) s) subs
              from public.ca_registros g where g.tipo = 'categorias_dre') x),
          'cats', (select coalesce(jsonb_agg(jsonb_build_object('scod', scod, 'id', cat_id, 'nome', nome, 'v', round(v, 2), 'n', n) order by scod, abs(v) desc), '[]'::jsonb) from porcat where round(v, 2) <> 0),
          'aprox', (select jsonb_build_object('n', count(distinct id), 'v', coalesce(round(sum(abs(v)), 2), 0)) from valem where aprox),
          'perdidas', (select jsonb_build_object('n', count(distinct id), 'v', coalesce(round(sum(v), 2), 0)) from partes where st = 'LOST' and (cc is null or cc_id = cc)),
          'centros', (select coalesce(jsonb_agg(x order by x.nome), '[]'::jsonb) from (
              select cc_id id, coalesce(max(cc_nome), (select k.dados->>'nome' from public.ca_registros k where k.tipo = 'centros_de_custo' and k.id = partes.cc_id)) nome, count(distinct id) n
              from partes where cc_id <> '' and st is distinct from 'LOST' group by cc_id) x),
          'atualizado', (select max(sincronizado) from public.ca_registros where tipo in ('contas_a_receber', 'contas_a_pagar'))));
    end $f$;
    revoke execute on function public.fin_dre(date, date, text) from public, anon;
    grant execute on function public.fin_dre(date, date, text) to authenticated;
  end if;
end $$;
