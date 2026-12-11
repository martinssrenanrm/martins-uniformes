-- 033: correção do espelho do Conta Azul (substitui só a função fin2_espelho_ca da 031; nada é apagado)
--  1) valor da parcela = valor original (valor_bruto da composição da parcela). O "total" da lista de uma parcela paga com juros
--     vem com os juros e sem a tarifa; usado como valor, deixava a parcela "parcial" e os juros contados duas vezes.
--  2) baixa: no Conta Azul valor_liquido = valor_bruto + juros + multa - desconto - taxa; o principal baixado é o valor_bruto.
--  3) conta perdida no Conta Azul ainda sem o detalhe: perda provisória (sai quando o detalhe chega ou a perda é desfeita lá).
--  4) rateio: comparado com o do Conta Azul na proporção do valor do lançamento; não é refeito toda noite.
-- As permissões da função ficam como estão (create or replace mantém quem pode executar).
create or replace function public.fin2_espelho_ca() returns jsonb language plpgsql security definer set search_path = public as $$
declare v_t0 timestamptz := clock_timestamp(); v_res jsonb; n1 int; n2 int; n3 int; n4 int; n5 int; n6 int;
begin
  if auth.uid() is not null and not eh_gestao() then raise exception 'Só a gestão.'; end if;
  if (select fonte from fin_config where id = 1) <> 'conta_azul' then return jsonb_build_object('pulado', 'a fonte do financeiro é o app'); end if;
  if to_regclass('public.ca_registros') is null then return jsonb_build_object('pulado', 'sem cópia do Conta Azul'); end if;
  if not fin_cabe() then return jsonb_build_object('pulado', 'banco perto do limite do plano grátis: nada foi gravado'); end if;

  insert into fin_contas (ext_id, origem, nome, tipo, banco, agencia, numero, ativo)
  select r.id, 'conta_azul', coalesce(nullif(r.dados->>'nome', ''), 'Conta'),
         case r.dados->>'tipo' when 'CONTA_CORRENTE' then 'corrente' when 'CAIXINHA' then 'caixinha' when 'CARTAO_CREDITO' then 'cartao'
              when 'MEIOS_RECEBIMENTO' then 'recebimento' when 'COBRANCAS_CONTA_AZUL' then 'recebimento' when 'POUPANCA' then 'poupanca'
              when 'INVESTIMENTO' then 'investimento' when 'APLICACAO' then 'investimento' when 'DINHEIRO' then 'dinheiro' else 'outra' end,
         nullif(r.dados->>'banco', ''), nullif(r.dados->>'agencia', ''), nullif(r.dados->>'numero', ''), coalesce((r.dados->>'ativo')::boolean, true)
    from ca_registros r where r.tipo = 'contas_financeiras'
  on conflict (ext_id) do update set nome = excluded.nome, tipo = excluded.tipo, banco = excluded.banco, agencia = excluded.agencia, numero = excluded.numero, ativo = excluded.ativo
   where (fin_contas.nome, fin_contas.tipo, fin_contas.banco, fin_contas.agencia, fin_contas.numero, fin_contas.ativo)
         is distinct from (excluded.nome, excluded.tipo, excluded.banco, excluded.agencia, excluded.numero, excluded.ativo);
  get diagnostics n1 = row_count;
  if not exists (select 1 from fin_contas where padrao) then
    update fin_contas set padrao = true where id = (select c.id from fin_contas c join ca_registros r on r.tipo = 'contas_financeiras' and r.id = c.ext_id
                                                     where (r.dados->>'conta_padrao')::boolean and c.ativo limit 1);
  end if;

  insert into fin_categorias (ext_id, origem, tipo, nome, ativo)
  select r.id, 'conta_azul', case when r.dados->>'tipo' = 'RECEITA' then 'receita' else 'despesa' end, coalesce(nullif(r.dados->>'nome', ''), 'Sem nome'), true
    from ca_registros r where r.tipo = 'categorias'
  on conflict (ext_id) do update set nome = excluded.nome, tipo = excluded.tipo where (fin_categorias.nome, fin_categorias.tipo) is distinct from (excluded.nome, excluded.tipo);
  update fin_categorias f set pai = p.id from ca_registros r left join fin_categorias p on p.ext_id = r.dados->>'categoria_pai'
   where r.tipo = 'categorias' and f.ext_id = r.id and f.pai is distinct from p.id;

  insert into fin_centros (ext_id, origem, codigo, nome, ativo)
  select r.id, 'conta_azul', nullif(r.dados->>'codigo', ''), coalesce(nullif(r.dados->>'nome', ''), 'Sem nome'), coalesce((r.dados->>'ativo')::boolean, true)
    from ca_registros r where r.tipo = 'centros_de_custo'
  on conflict (ext_id) do update set nome = excluded.nome, codigo = excluded.codigo, ativo = excluded.ativo
   where (fin_centros.nome, fin_centros.codigo, fin_centros.ativo) is distinct from (excluded.nome, excluded.codigo, excluded.ativo);

  -- parcelas da lista (contas a pagar/receber) + detalhe (parcelas): o lançamento é o "evento" do detalhe
  -- (tabelas temporárias desta chamada: somem no fim da transação; o "drop" é só delas, se a função rodar duas vezes na mesma transação)
  drop table if exists pg_temp._p; drop table if exists pg_temp._r; drop table if exists pg_temp._b;
  create temp table _p on commit drop as
  select l.id pid, case when l.tipo = 'contas_a_receber' then 'receita' else 'despesa' end tipo,
         coalesce(d.dados->'evento'->>'id', 'p:' || l.id) eid, l.dados ld, d.dados dd,
         coalesce(nullif(l.dados->>'data_vencimento', ''), d.dados->>'data_vencimento')::date venc,
         -- valor original da parcela: no detalhe, o valor_bruto da composição (o "total" da lista de uma parcela paga com juros já vem com os juros e sem a tarifa)
         coalesce(fin_num(d.dados->'valor_composicao', 'valor_bruto', null), fin_num(l.dados, 'total', null), fin_num(d.dados, 'valor_total_liquido', null), 0) valor
    from ca_registros l left join ca_registros d on d.tipo = 'parcelas' and d.id = l.id
   where l.tipo in ('contas_a_pagar', 'contas_a_receber');
  create index on _p (eid); create index on _p (pid);
  create temp table _b on commit drop as
  select e->>'id' id from _p, jsonb_array_elements(case when jsonb_typeof(dd->'baixas') = 'array' then dd->'baixas' else '[]' end) e where e->>'id' is not null;
  create index on _b (id);

  insert into fin_lancamentos (ext_id, origem, tipo, descricao, pessoa_nome, pessoa_doc, competencia, valor, ref_origem, ref_codigo)
  select eid, 'conta_azul', min(tipo), coalesce(min(coalesce(dd->>'descricao', ld->>'descricao')), ''),
         min(coalesce(ld->'fornecedor'->>'nome', ld->'cliente'->>'nome')), min(coalesce(ld->'fornecedor'->>'id', ld->'cliente'->>'id')),
         coalesce(min(nullif(dd->'evento'->>'data_competencia', ''))::date, min(nullif(ld->>'data_competencia', ''))::date, min(venc)),
         sum(valor), min(dd->'evento'->'referencia'->>'origem'),
         case when min(dd->'evento'->'referencia'->>'origem') = 'VENDA' then min(coalesce(dd->>'descricao', ld->>'descricao')) end
    from _p group by eid
  on conflict (ext_id) do update set tipo = excluded.tipo, descricao = excluded.descricao, pessoa_nome = excluded.pessoa_nome, pessoa_doc = excluded.pessoa_doc,
         competencia = excluded.competencia, valor = excluded.valor, ref_origem = excluded.ref_origem, ref_codigo = excluded.ref_codigo, excluido_em = null
   where (fin_lancamentos.tipo, fin_lancamentos.descricao, fin_lancamentos.pessoa_nome, fin_lancamentos.pessoa_doc, fin_lancamentos.competencia, fin_lancamentos.valor,
          fin_lancamentos.ref_origem, fin_lancamentos.ref_codigo, fin_lancamentos.excluido_em)
         is distinct from (excluded.tipo, excluded.descricao, excluded.pessoa_nome, excluded.pessoa_doc, excluded.competencia, excluded.valor,
          excluded.ref_origem, excluded.ref_codigo, null::timestamptz);
  get diagnostics n2 = row_count;

  insert into fin_parcelas (ext_id, lancamento_id, n, de_n, vencimento, previsao, valor, conta_id, forma)
  select x.pid, l.id, x.n, x.de_n, x.venc, nullif(x.dd->>'data_pagamento_previsto', '')::date, x.valor,
         (select id from fin_contas where ext_id = x.dd->'conta_financeira'->>'id'), nullif(x.dd->>'metodo_pagamento', '')
    from (select _p.*, row_number() over (partition by eid order by venc, pid) n, count(*) over (partition by eid) de_n from _p) x
    join fin_lancamentos l on l.ext_id = x.eid
  on conflict (ext_id) do update set lancamento_id = excluded.lancamento_id, n = excluded.n, de_n = excluded.de_n, vencimento = excluded.vencimento,
         previsao = excluded.previsao, valor = excluded.valor, conta_id = excluded.conta_id, forma = excluded.forma, excluido_em = null
   where (fin_parcelas.lancamento_id, fin_parcelas.n, fin_parcelas.de_n, fin_parcelas.vencimento, fin_parcelas.previsao, fin_parcelas.valor,
          fin_parcelas.conta_id, fin_parcelas.forma, fin_parcelas.excluido_em)
         is distinct from (excluded.lancamento_id, excluded.n, excluded.de_n, excluded.vencimento, excluded.previsao, excluded.valor,
          excluded.conta_id, excluded.forma, null::timestamptz);
  get diagnostics n3 = row_count;
  -- parcela que sumiu do Conta Azul: marcada como excluída (fica guardada)
  update fin_parcelas f set excluido_em = now() where f.ext_id is not null and f.excluido_em is null
     and f.lancamento_id in (select id from fin_lancamentos where origem = 'conta_azul') and not exists (select 1 from _p where pid = f.ext_id);
  update fin_lancamentos l set excluido_em = now(), excluido_motivo = 'Sumiu do Conta Azul' where l.origem = 'conta_azul' and l.excluido_em is null
     and not exists (select 1 from fin_parcelas p where p.lancamento_id = l.id and p.excluido_em is null);

  -- rateio: do evento (valores do lançamento) ou da lista (categoria e centro únicos). Refeito só quando muda.
  create temp table _r on commit drop as
  select l.id lid, l.valor, coalesce(
           (select jsonb_agg(jsonb_build_object('c', (select id from fin_categorias where ext_id = e->>'id_categoria'),
                     'cc', (select id from fin_centros where ext_id = (e->'rateio_centro_custo'->0->>'id_centro_custo')), 'v', round(fin_num(e, 'valor'), 2)) order by e->>'id_categoria')
              from (select dd->'evento'->'rateio' rt from _p where eid = l.ext_id and jsonb_typeof(dd->'evento'->'rateio') = 'array' limit 1) q, jsonb_array_elements(q.rt) e),
           (select jsonb_build_array(jsonb_build_object('c', (select id from fin_categorias where ext_id = ld->'categorias'->0->>'id'),
                     'cc', (select id from fin_centros where ext_id = ld->'centros_de_custo'->0->>'id'), 'v', l.valor))
              from _p where eid = l.ext_id limit 1)) want
    from fin_lancamentos l where l.origem = 'conta_azul' and l.excluido_em is null;
  -- igual = mesmas categorias e centros, e valores iguais aos do Conta Azul na proporção do valor do lançamento (como o fin_rateio_ajusta deixa)
  delete from fin_rateio r using _r where r.lancamento_id = _r.lid and exists (
    with s as (select coalesce(sum((e->>'v')::numeric), 0) t, count(*) n from jsonb_array_elements(_r.want) e),
         a as (select row_number() over (order by categoria_id::text, centro_id::text, valor) i, categoria_id c, centro_id cc, valor v from fin_rateio x where x.lancamento_id = _r.lid),
         b as (select row_number() over (order by e->>'c', e->>'cc', (e->>'v')::numeric) i, (e->>'c')::uuid c, (e->>'cc')::uuid cc,
                      case when s.t = 0 or s.t = _r.valor then (e->>'v')::numeric else (e->>'v')::numeric * _r.valor / s.t end v
                 from jsonb_array_elements(_r.want) e, s)
    select 1 from a full join b using (i), s
     where a.c is distinct from b.c or a.cc is distinct from b.cc or a.v is null or b.v is null
        or abs(a.v - b.v) > case when s.t = 0 or s.t = _r.valor then 0 else 0.01 * s.n end);
  insert into fin_rateio (lancamento_id, categoria_id, centro_id, valor)
  select _r.lid, (e->>'c')::uuid, (e->>'cc')::uuid, (e->>'v')::numeric from _r, jsonb_array_elements(_r.want) e
   where not exists (select 1 from fin_rateio x where x.lancamento_id = _r.lid);
  get diagnostics n4 = row_count;
  -- o rateio do evento é do lançamento inteiro; se o app tem só parte das parcelas, ajusta ao valor que tem
  perform fin_rateio_ajusta(lid) from _r where (select sum(valor) from fin_rateio where lancamento_id = _r.lid) is distinct from _r.valor;

  -- baixas do detalhe; perda; e, sem detalhe, o "pago" da lista com data aproximada (sai quando o detalhe chega)
  insert into fin_baixas (ext_id, parcela_id, tipo, origem, data, conta_id, valor, juros, multa, desconto, taxa, forma, obs)
  select b->>'id', p.id, 'pagamento', 'conta_azul', (b->>'data_pagamento')::date, (select id from fin_contas where ext_id = b->'conta_financeira'->>'id'),
         -- no Conta Azul: valor_liquido = valor_bruto + juros + multa - desconto - taxa; o principal baixado é o valor_bruto
         greatest(0.01, fin_num(b->'valor_composicao', 'valor_bruto')),
         greatest(0, fin_num(b->'valor_composicao', 'juros')), greatest(0, fin_num(b->'valor_composicao', 'multa')), greatest(0, fin_num(b->'valor_composicao', 'desconto')),
         greatest(0, fin_num(b->'valor_composicao', 'taxa')),
         nullif(b->>'metodo_pagamento', ''), nullif(b->>'observacao', '')
    from _p x join fin_parcelas p on p.ext_id = x.pid, jsonb_array_elements(case when jsonb_typeof(x.dd->'baixas') = 'array' then x.dd->'baixas' else '[]' end) b
   where nullif(b->>'data_pagamento', '') is not null
  on conflict (ext_id) do update set parcela_id = excluded.parcela_id, data = excluded.data, conta_id = excluded.conta_id, valor = excluded.valor, juros = excluded.juros,
         multa = excluded.multa, desconto = excluded.desconto, taxa = excluded.taxa, forma = excluded.forma, estornada_em = null
   where (fin_baixas.parcela_id, fin_baixas.data, fin_baixas.conta_id, fin_baixas.valor, fin_baixas.juros, fin_baixas.multa, fin_baixas.desconto, fin_baixas.taxa,
          fin_baixas.forma, fin_baixas.estornada_em)
         is distinct from (excluded.parcela_id, excluded.data, excluded.conta_id, excluded.valor, excluded.juros, excluded.multa, excluded.desconto, excluded.taxa,
          excluded.forma, null::timestamptz);
  get diagnostics n5 = row_count;
  insert into fin_baixas (ext_id, parcela_id, tipo, origem, data, valor, obs)
  select 'perda:' || x.pid, p.id, 'perda', 'conta_azul', coalesce(nullif(x.dd->'perda'->>'data', '')::date, x.venc), greatest(0.01, fin_num(x.dd->'perda', 'valor')), 'Perda no Conta Azul'
    from _p x join fin_parcelas p on p.ext_id = x.pid where jsonb_typeof(x.dd->'perda') = 'object'
  on conflict (ext_id) do nothing;
  insert into fin_baixas (ext_id, parcela_id, tipo, origem, data, valor, obs)
  select 'perda-lista:' || x.pid, p.id, 'perda', 'conta_azul', x.venc, round(x.valor - fin_num(x.ld, 'pago'), 2),
         'Perda no Conta Azul (o detalhe ainda não veio)'
    from _p x join fin_parcelas p on p.ext_id = x.pid where x.dd is null and x.ld->>'status' = 'LOST' and x.valor - fin_num(x.ld, 'pago') > 0
  on conflict (ext_id) do update set valor = excluded.valor, data = excluded.data, estornada_em = null, estorno_motivo = null
   where (fin_baixas.valor, fin_baixas.data, fin_baixas.estornada_em) is distinct from (excluded.valor, excluded.data, null::timestamptz);
  insert into fin_baixas (ext_id, parcela_id, tipo, origem, data, valor, obs)
  select 'lista:' || x.pid, p.id, 'pagamento', 'conta_azul', coalesce(nullif(left(x.ld->>'data_alteracao', 10), '')::date, x.venc), round(fin_num(x.ld, 'pago'), 2),
         'Data aproximada: o detalhe deste pagamento ainda não veio do Conta Azul'
    from _p x join fin_parcelas p on p.ext_id = x.pid where x.dd is null and fin_num(x.ld, 'pago') > 0
  on conflict (ext_id) do update set valor = excluded.valor, data = excluded.data where (fin_baixas.valor, fin_baixas.data) is distinct from (excluded.valor, excluded.data);
  -- baixa do Conta Azul que sumiu de lá (estornada lá) ou provisória que já tem o detalhe: estornada aqui também (fica guardada)
  update fin_baixas b set estornada_em = now(), estorno_motivo = case when b.ext_id like 'lista:%' then 'Detalhe chegou do Conta Azul' else 'Estornada no Conta Azul' end
   where b.origem = 'conta_azul' and b.estornada_em is null and b.tipo = 'pagamento' and (
         (b.ext_id like 'lista:%' and exists (select 1 from _p where 'lista:' || pid = b.ext_id and dd is not null))
      or (b.ext_id not like 'lista:%' and b.ext_id not like 'perda:%' and not exists (select 1 from _b where _b.id = b.ext_id)));
  -- perda provisória: sai quando o detalhe chega (com a perda de verdade) ou quando a conta deixa de estar perdida no Conta Azul
  update fin_baixas b set estornada_em = now(), estorno_motivo = 'Detalhe chegou do Conta Azul ou a perda foi desfeita lá'
   where b.origem = 'conta_azul' and b.estornada_em is null and b.ext_id like 'perda-lista:%'
     and not exists (select 1 from _p where 'perda-lista:' || pid = b.ext_id and dd is null and ld->>'status' = 'LOST' and valor - fin_num(ld, 'pago') > 0);

  insert into fin_transferencias (ext_id, origem, data, valor, conta_origem, conta_destino, descricao)
  select r.id, 'conta_azul', (r.dados->>'data')::date, round(fin_num(r.dados, 'valor'), 2), o.id, d.id, nullif(r.dados->>'descricao', '')
    from ca_registros r join fin_contas o on o.ext_id = r.dados->'origem'->'conta_financeira'->>'id' join fin_contas d on d.ext_id = r.dados->'destino'->'conta_financeira'->>'id'
   where r.tipo = 'transferencias' and fin_num(r.dados, 'valor') > 0 and o.id <> d.id
  on conflict (ext_id) do update set data = excluded.data, valor = excluded.valor, conta_origem = excluded.conta_origem, conta_destino = excluded.conta_destino, descricao = excluded.descricao
   where (fin_transferencias.data, fin_transferencias.valor, fin_transferencias.conta_origem, fin_transferencias.conta_destino, fin_transferencias.descricao)
         is distinct from (excluded.data, excluded.valor, excluded.conta_origem, excluded.conta_destino, excluded.descricao);
  get diagnostics n6 = row_count;

  update fin_config set espelho_em = now() where id = 1;
  v_res := jsonb_build_object('contas', n1, 'lancamentos', n2, 'parcelas', n3, 'rateios', n4, 'baixas', n5, 'transferencias', n6,
                              'segundos', round(extract(epoch from clock_timestamp() - v_t0)::numeric, 1));
  perform fin_ev('fin.espelho', null, null, v_res);
  return v_res;
end $$;
