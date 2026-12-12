-- 031: financeiro próprio do app (razão de lançamentos, parcelas e baixas) — 11/12/2026. Desenho e regras: docs/FINANCEIRO.md.
-- SÓ CRIA tabelas e funções novas (fin_* e fin2_*); não mexe em nenhuma tabela ou função que já existe e não apaga nada.
-- A cópia do Conta Azul (ca_registros) continua igual; fin2_espelho_ca() copia dela para cá (rodar de novo atualiza, não duplica).
-- Rodar uma vez (cria funções com "create function": se já existir, para sem mudar nada).
-- Precisa: eh_gestao() e a tabela eventos (migração 007). Quem lê e muda: só a gestão.

create table if not exists public.fin_config (
  id int primary key default 1 check (id = 1),
  fonte text not null default 'app' check (fonte in ('app', 'conta_azul')),
  multa_pct numeric(6,3) not null default 0 check (multa_pct >= 0),
  juros_mes numeric(6,3) not null default 0 check (juros_mes >= 0),
  conc_exata boolean not null default true,
  conc_aprox boolean not null default true,
  conc_dias int not null default 5 check (conc_dias between 0 and 15),
  cat_padrao jsonb not null default '{}',
  dda_provedor text,
  cobranca_provedor text,
  espelho_em timestamptz,
  alterado_em timestamptz not null default now()
);

create table if not exists public.fin_contas (
  id uuid primary key default gen_random_uuid(),
  ext_id text unique,
  origem text not null default 'app',
  nome text not null check (length(trim(nome)) > 0),
  tipo text not null default 'corrente' check (tipo in ('corrente','poupanca','caixinha','dinheiro','cartao','investimento','recebimento','outra')),
  banco text, agencia text, numero text,
  cartao_fechamento int check (cartao_fechamento between 1 and 31),
  cartao_vencimento int check (cartao_vencimento between 1 and 31),
  saldo_inicial numeric(14,2) not null default 0,
  saldo_inicial_data date,
  padrao boolean not null default false,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
create unique index if not exists fin_contas_um_padrao on public.fin_contas ((true)) where padrao;

create table if not exists public.fin_categorias (
  id uuid primary key default gen_random_uuid(),
  ext_id text unique,
  origem text not null default 'app',
  tipo text not null check (tipo in ('receita', 'despesa')),
  nome text not null check (length(trim(nome)) > 0),
  pai uuid references public.fin_categorias(id),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table if not exists public.fin_centros (
  id uuid primary key default gen_random_uuid(),
  ext_id text unique,
  origem text not null default 'app',
  codigo text,
  nome text not null check (length(trim(nome)) > 0),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table if not exists public.fin_lancamentos (
  id uuid primary key default gen_random_uuid(),
  ext_id text unique,
  origem text not null default 'app',
  tipo text not null check (tipo in ('receita', 'despesa')),
  descricao text not null default '',
  pessoa_nome text,
  pessoa_doc text,
  competencia date not null,
  valor numeric(14,2) not null check (valor >= 0),
  ref_origem text,
  ref_codigo text,
  recorrencia_id uuid,
  rec_n int,
  rec_total int,
  renegocia jsonb,
  fora_competencia boolean not null default false,
  obs text,
  criado_em timestamptz not null default now(),
  criado_por text,
  excluido_em timestamptz,
  excluido_por text,
  excluido_motivo text
);
create index if not exists fin_lanc_comp on public.fin_lancamentos (competencia);
create index if not exists fin_lanc_rec on public.fin_lancamentos (recorrencia_id);

create table if not exists public.fin_rateio (
  id uuid primary key default gen_random_uuid(),
  lancamento_id uuid not null references public.fin_lancamentos(id),
  categoria_id uuid references public.fin_categorias(id),
  centro_id uuid references public.fin_centros(id),
  valor numeric(14,2) not null
);
create index if not exists fin_rateio_l on public.fin_rateio (lancamento_id);

create table if not exists public.fin_parcelas (
  id uuid primary key default gen_random_uuid(),
  ext_id text unique,
  lancamento_id uuid not null references public.fin_lancamentos(id),
  n int not null default 1,
  de_n int not null default 1,
  vencimento date not null,
  previsao date,
  valor numeric(14,2) not null check (valor >= 0),
  conta_id uuid references public.fin_contas(id),
  forma text,
  agendado boolean not null default false,
  dda_id uuid,
  excluido_em timestamptz,
  criado_em timestamptz not null default now()
);
create index if not exists fin_parc_l on public.fin_parcelas (lancamento_id);
create index if not exists fin_parc_v on public.fin_parcelas (vencimento);

create table if not exists public.fin_baixas (
  id uuid primary key default gen_random_uuid(),
  ext_id text unique,
  parcela_id uuid not null references public.fin_parcelas(id),
  tipo text not null default 'pagamento' check (tipo in ('pagamento', 'perda', 'renegociacao')),
  origem text not null default 'app',
  data date not null,
  conta_id uuid references public.fin_contas(id),
  valor numeric(14,2) not null check (valor > 0),
  juros numeric(14,2) not null default 0 check (juros >= 0),
  multa numeric(14,2) not null default 0 check (multa >= 0),
  desconto numeric(14,2) not null default 0 check (desconto >= 0),
  taxa numeric(14,2) not null default 0 check (taxa >= 0),
  forma text,
  obs text,
  criado_em timestamptz not null default now(),
  criado_por text,
  estornada_em timestamptz,
  estornada_por text,
  estorno_motivo text
);
create index if not exists fin_baixa_p on public.fin_baixas (parcela_id);
create index if not exists fin_baixa_d on public.fin_baixas (data);

create table if not exists public.fin_transferencias (
  id uuid primary key default gen_random_uuid(),
  ext_id text unique,
  origem text not null default 'app',
  data date not null,
  valor numeric(14,2) not null check (valor > 0),
  conta_origem uuid not null references public.fin_contas(id),
  conta_destino uuid not null references public.fin_contas(id),
  descricao text,
  criado_em timestamptz not null default now(),
  criado_por text,
  excluido_em timestamptz,
  excluido_por text,
  excluido_motivo text,
  check (conta_origem <> conta_destino)
);
create index if not exists fin_transf_d on public.fin_transferencias (data);

create table if not exists public.fin_banco (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.fin_contas(id),
  fitid text not null,
  data date not null,
  valor numeric(14,2) not null check (valor <> 0),
  descricao text,
  doc text,
  arquivo text,
  arquivado boolean not null default false,
  importado_em timestamptz not null default now(),
  importado_por text,
  unique (conta_id, fitid)
);

create table if not exists public.fin_conc (
  id uuid primary key default gen_random_uuid(),
  banco_id uuid not null references public.fin_banco(id),
  baixa_id uuid references public.fin_baixas(id),
  transferencia_id uuid references public.fin_transferencias(id),
  lado text check (lado in ('saida', 'entrada')),
  criou_baixa boolean not null default false,
  automatica boolean not null default false,
  criado_em timestamptz not null default now(),
  criado_por text,
  desfeito_em timestamptz,
  desfeito_por text,
  check ((baixa_id is not null) <> (transferencia_id is not null))
);
create unique index if not exists fin_conc_banco on public.fin_conc (banco_id) where desfeito_em is null;
create unique index if not exists fin_conc_baixa on public.fin_conc (baixa_id) where desfeito_em is null and baixa_id is not null;
create unique index if not exists fin_conc_transf on public.fin_conc (transferencia_id, lado) where desfeito_em is null and transferencia_id is not null;

create table if not exists public.fin_dda (
  id uuid primary key default gen_random_uuid(),
  provedor text not null,
  codigo text not null unique,
  emissor_nome text,
  emissor_doc text,
  emissao date,
  vencimento date not null,
  valor numeric(14,2) not null,
  situacao text not null default 'encontrado' check (situacao in ('encontrado', 'oculto', 'vinculado')),
  parcela_id uuid references public.fin_parcelas(id),
  recebido_em timestamptz not null default now()
);

create table if not exists public.fin_cobranca (
  id uuid primary key default gen_random_uuid(),
  parcela_id uuid not null references public.fin_parcelas(id),
  acao text not null check (acao in ('contato', 'renegociada', 'perda')),
  obs text,
  ts timestamptz not null default now(),
  usuario text
);
create index if not exists fin_cob_p on public.fin_cobranca (parcela_id);

alter table public.fin_config enable row level security;
alter table public.fin_contas enable row level security;
alter table public.fin_categorias enable row level security;
alter table public.fin_centros enable row level security;
alter table public.fin_lancamentos enable row level security;
alter table public.fin_rateio enable row level security;
alter table public.fin_parcelas enable row level security;
alter table public.fin_baixas enable row level security;
alter table public.fin_transferencias enable row level security;
alter table public.fin_banco enable row level security;
alter table public.fin_conc enable row level security;
alter table public.fin_dda enable row level security;
alter table public.fin_cobranca enable row level security;
-- sem políticas: ninguém lê nem grava direto; só pelas funções fin2_* (security definer, só gestão).

insert into public.fin_config (id) values (1) on conflict (id) do nothing;

-- ===== ajudantes =====
create function public.fin_hoje() returns date language sql stable as $$
  select coalesce(nullif(current_setting('fin.hoje', true), '')::date, (now() at time zone 'America/Sao_Paulo')::date) $$;

create function public.fin_eu() returns text language sql stable security definer set search_path = public as $$
  select coalesce((select split_part(path, '/', 2) from public.docs where col = 'usuarios'
                    and lower(data->>'email') = lower(coalesce(auth.jwt()->>'email', '')) limit 1), 'banco') $$;

create function public.fin_exige() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.eh_gestao() then raise exception 'Só a gestão mexe no financeiro.' using errcode = '42501'; end if;
end $$;

create function public.fin_ev(p_tipo text, p_ref text, p_q numeric, p_dados jsonb) returns void
language sql security definer set search_path = public as $$
  insert into public.eventos (id, ts, reg, tipo, usuario, tela, ref, q, dados, v, app)
  values (gen_random_uuid(), now(), now(), p_tipo, public.fin_eu(), 'financeiro', p_ref, p_q, p_dados, 1, 'banco') $$;

-- o que veio do Conta Azul só muda lá enquanto o Conta Azul for a fonte
create function public.fin_livre(p_origem text) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if p_origem = 'conta_azul' and (select fonte from public.fin_config where id = 1) = 'conta_azul' then
    raise exception 'Lançado no Conta Azul: mude lá (o app traz a mudança).' using errcode = 'P0001';
  end if;
end $$;

-- trava do plano grátis (500 MB): acima de 420 MB o espelho e a importação de extrato não gravam nada
create function public.fin_cabe() returns boolean language sql stable security definer set search_path = public as $$
  select pg_database_size(current_database()) < coalesce(nullif(current_setting('fin.limite_mb', true), '')::bigint, 420) * 1024 * 1024 $$;

create function public.fin_num(j jsonb, k text, padrao numeric default 0) returns numeric language sql immutable as $$
  select coalesce(case when jsonb_typeof(j->k) = 'number' then (j->>k)::numeric
                       when (j->>k) ~ '^-?[0-9]+([.][0-9]+)?$' then (j->>k)::numeric end, padrao) $$;

-- parcelas com o que já foi baixado, saldo e situação (só as não excluídas)
create view public.fin_parcelas_v with (security_invoker = true) as
  select p.*, l.tipo, l.origem, l.descricao, l.pessoa_nome, l.competencia, l.ref_codigo, l.ref_origem, l.rec_n, l.rec_total,
         coalesce(b.pago, 0) pago, coalesce(b.dinheiro, 0) pago_dinheiro, coalesce(b.perdido, 0) perdido,
         p.valor - coalesce(b.pago, 0) saldo, b.ultima,
         case when p.valor - coalesce(b.pago, 0) <= 0 then
                case when coalesce(b.perdido, 0) > 0 then 'perda' when coalesce(b.reneg, 0) > 0 then 'renegociada' else 'quitada' end
              when coalesce(b.pago, 0) > 0 then 'parcial' else 'aberta' end situacao,
         (p.valor - coalesce(b.pago, 0) > 0 and p.vencimento < public.fin_hoje()) vencida
    from public.fin_parcelas p
    join public.fin_lancamentos l on l.id = p.lancamento_id and l.excluido_em is null
    left join lateral (select sum(x.valor) pago, sum(x.valor) filter (where x.tipo = 'pagamento') dinheiro,
                              sum(x.valor) filter (where x.tipo = 'perda') perdido, sum(x.valor) filter (where x.tipo = 'renegociacao') reneg,
                              max(x.data) filter (where x.tipo = 'pagamento') ultima
                         from public.fin_baixas x where x.parcela_id = p.id and x.estornada_em is null) b on true
   where p.excluido_em is null;

-- movimento de dinheiro nas contas: baixas em dinheiro e as duas pontas de cada transferência
create view public.fin_mov with (security_invoker = true) as
  select b.data, b.conta_id, case when l.tipo = 'receita' then 'receita' else 'despesa' end tipo,
         case when l.tipo = 'receita' then b.valor + b.juros + b.multa - b.desconto - b.taxa
              else -(b.valor + b.juros + b.multa - b.desconto + b.taxa) end valor,
         b.id baixa_id, null::uuid transferencia_id, p.id parcela_id, l.id lancamento_id
    from public.fin_baixas b join public.fin_parcelas p on p.id = b.parcela_id and p.excluido_em is null
    join public.fin_lancamentos l on l.id = p.lancamento_id and l.excluido_em is null
   where b.estornada_em is null and b.tipo = 'pagamento'
  union all
  select t.data, t.conta_origem, 'transf_saida', -t.valor, null, t.id, null, null from public.fin_transferencias t where t.excluido_em is null
  union all
  select t.data, t.conta_destino, 'transf_entrada', t.valor, null, t.id, null, null from public.fin_transferencias t where t.excluido_em is null;

-- reajusta o rateio quando o valor do lançamento muda (proporcional; a última linha leva a diferença dos centavos)
create function public.fin_rateio_ajusta(p_l uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_t numeric(14,2); v_s numeric; r record; v_acum numeric(14,2) := 0; v_ult uuid; v_n int;
begin
  select valor into v_t from fin_lancamentos where id = p_l;
  select coalesce(sum(valor), 0), count(*) into v_s, v_n from fin_rateio where lancamento_id = p_l;
  if v_n = 0 or v_s = v_t then return; end if;
  select id into v_ult from fin_rateio where lancamento_id = p_l order by valor desc, id limit 1;
  for r in select id, valor from fin_rateio where lancamento_id = p_l and id <> v_ult loop
    update fin_rateio set valor = case when v_s = 0 then 0 else round(r.valor * v_t / v_s, 2) end where id = r.id;
    v_acum := v_acum + case when v_s = 0 then 0 else round(r.valor * v_t / v_s, 2) end;
  end loop;
  update fin_rateio set valor = v_t - v_acum where id = v_ult;
end $$;

-- grava o rateio a partir do JSON [{categoria_id, centro_id, valor}] ou de categoria_id/centro_id simples
create function public.fin_rateio_grava(p_l uuid, p jsonb, p_tipo text, p_valor numeric) returns void
language plpgsql security definer set search_path = public as $$
declare r jsonb; v_soma numeric(14,2) := 0; v_cat uuid; v_cc uuid;
begin
  delete from fin_rateio where lancamento_id = p_l;
  if jsonb_typeof(p->'rateio') = 'array' and jsonb_array_length(p->'rateio') > 0 then
    for r in select * from jsonb_array_elements(p->'rateio') loop
      v_cat := nullif(r->>'categoria_id', '')::uuid; v_cc := nullif(r->>'centro_id', '')::uuid;
      if v_cat is null then raise exception 'Escolha a categoria de cada linha do rateio.'; end if;
      if not exists (select 1 from fin_categorias where id = v_cat and tipo = p_tipo) then raise exception 'Categoria não é de %.', p_tipo; end if;
      insert into fin_rateio (lancamento_id, categoria_id, centro_id, valor) values (p_l, v_cat, v_cc, round(fin_num(r, 'valor'), 2));
      v_soma := v_soma + round(fin_num(r, 'valor'), 2);
    end loop;
    if v_soma <> round(p_valor, 2) then raise exception 'O rateio soma % e o lançamento é %.', v_soma, round(p_valor, 2); end if;
  else
    v_cat := nullif(p->>'categoria_id', '')::uuid; v_cc := nullif(p->>'centro_id', '')::uuid;
    if v_cat is null then raise exception 'Escolha a categoria.'; end if;
    if not exists (select 1 from fin_categorias where id = v_cat and tipo = p_tipo) then raise exception 'Categoria não é de %.', p_tipo; end if;
    insert into fin_rateio (lancamento_id, categoria_id, centro_id, valor) values (p_l, v_cat, v_cc, round(p_valor, 2));
  end if;
end $$;

-- ===== leitura =====
create function public.fin2_cadastros() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not eh_gestao() then return null; end if;
  return jsonb_build_object(
    'hoje', fin_hoje(),
    'config', (select to_jsonb(c) - 'id' from fin_config c where id = 1),
    'contas', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'tipo', c.tipo, 'banco', c.banco, 'agencia', c.agencia,
                 'numero', c.numero, 'saldo_inicial', c.saldo_inicial, 'saldo_inicial_data', c.saldo_inicial_data, 'padrao', c.padrao, 'ativo', c.ativo,
                 'origem', c.origem, 'cartao_fechamento', c.cartao_fechamento, 'cartao_vencimento', c.cartao_vencimento,
                 'saldo', c.saldo_inicial + coalesce((select sum(m.valor) from fin_mov m where m.conta_id = c.id and m.data <= fin_hoje()), 0),
                 'pendentes', (select count(*) from fin_banco b where b.conta_id = c.id and not b.arquivado
                                and not exists (select 1 from fin_conc k where k.banco_id = b.id and k.desfeito_em is null)))
                 order by c.ativo desc, c.padrao desc, c.nome), '[]'::jsonb) from fin_contas c),
    'categorias', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'tipo', tipo, 'pai', pai, 'ativo', ativo, 'origem', origem,
                     'usos', (select count(*) from fin_rateio r where r.categoria_id = c.id)) order by tipo, nome), '[]'::jsonb) from fin_categorias c),
    'centros', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'codigo', codigo, 'nome', nome, 'ativo', ativo, 'origem', origem,
                  'usos', (select count(*) from fin_rateio r where r.centro_id = c.id)) order by nome), '[]'::jsonb) from fin_centros c),
    'dda', (select count(*) from fin_dda where situacao = 'encontrado'));
end $$;

-- linha de parcela para as listas
create function public.fin_parc_json(p_id uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', v.id, 'lancamento_id', v.lancamento_id, 'tipo', v.tipo, 'n', v.n, 'de_n', v.de_n, 'vencimento', v.vencimento,
    'previsao', v.previsao, 'valor', v.valor, 'pago', v.pago, 'saldo', v.saldo, 'situacao', v.situacao, 'vencida', v.vencida,
    'agendado', v.agendado, 'conta_id', v.conta_id, 'conta', (select nome from fin_contas where id = v.conta_id), 'forma', v.forma,
    'descricao', v.descricao, 'pessoa', v.pessoa_nome, 'origem', v.origem, 'ref_codigo', v.ref_codigo, 'ref_origem', v.ref_origem,
    'ultima', v.ultima, 'rec_n', v.rec_n, 'rec_total', v.rec_total, 'competencia', v.competencia, 'dda', v.dda_id is not null,
    'categorias', (select coalesce(jsonb_agg(distinct c.nome), '[]'::jsonb) from fin_rateio r join fin_categorias c on c.id = r.categoria_id where r.lancamento_id = v.lancamento_id),
    'livre', not (v.origem = 'conta_azul' and (select fonte from fin_config where id = 1) = 'conta_azul'))
    from fin_parcelas_v v where v.id = p_id $$;

-- contas a pagar / a receber: parcelas pelo vencimento, com filtros e os totais (vencidos + hoje + a vencer + pagos + perdas = total)
create function public.fin2_parcelas(p jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_tipo text := case when p->>'tipo' = 'receita' then 'receita' else 'despesa' end;
        v_de date := (p->>'de')::date; v_ate date := (p->>'ate')::date; v_q text := lower(trim(coalesce(p->>'q', '')));
        v_sit text := coalesce(p->>'situacao', ''); v_hoje date := fin_hoje();
begin
  if not eh_gestao() then return null; end if;
  if v_de is null or v_ate is null or v_ate < v_de or v_ate - v_de > 400 then return null; end if;
  return (with f as (
      select v.* from fin_parcelas_v v
       where v.tipo = v_tipo and v.vencimento between v_de and v_ate
         and (v_q = '' or lower(v.descricao) like '%' || v_q || '%' or lower(coalesce(v.pessoa_nome, '')) like '%' || v_q || '%'
              or lower(coalesce(v.ref_codigo, '')) like '%' || v_q || '%' or to_char(v.valor, 'FM999999990.00') like '%' || replace(v_q, ',', '.') || '%')
         and (jsonb_typeof(p->'contas') is distinct from 'array' or jsonb_array_length(p->'contas') = 0 or v.conta_id::text in (select jsonb_array_elements_text(p->'contas')))
         and (nullif(p->>'categoria', '') is null or exists (select 1 from fin_rateio r where r.lancamento_id = v.lancamento_id and r.categoria_id = (p->>'categoria')::uuid))
         and (nullif(p->>'centro', '') is null or exists (select 1 from fin_rateio r where r.lancamento_id = v.lancamento_id and r.centro_id = (p->>'centro')::uuid))
         and (nullif(p->>'origem', '') is null or v.origem = p->>'origem')),
    g as (select * from f where v_sit = '' or (v_sit = 'vencidos' and saldo > 0 and vencimento < v_hoje)
                                     or (v_sit = 'hoje' and saldo > 0 and vencimento = v_hoje)
                                     or (v_sit = 'avencer' and saldo > 0 and vencimento > v_hoje)
                                     or (v_sit = 'pagos' and pago_dinheiro > 0)
                                     or (v_sit = 'agendados' and agendado and saldo > 0)
                                     or (v_sit = 'abertos' and saldo > 0))
    select jsonb_build_object(
      'totais', (select jsonb_build_object(
          'vencidos', coalesce(sum(saldo) filter (where saldo > 0 and vencimento < v_hoje), 0),
          'hoje', coalesce(sum(saldo) filter (where saldo > 0 and vencimento = v_hoje), 0),
          'avencer', coalesce(sum(saldo) filter (where saldo > 0 and vencimento > v_hoje), 0),
          'pagos', coalesce(sum(pago_dinheiro), 0),
          'outros', coalesce(sum(pago - pago_dinheiro), 0),
          'total', coalesce(sum(valor), 0), 'n', count(*)) from f),
      'achados', (select count(*) from g),
      'lista', (select coalesce(jsonb_agg(fin_parc_json(x.id) order by x.vencimento, x.descricao, x.n), '[]'::jsonb)
                  from (select * from g order by vencimento, descricao, n limit 500) x))
    from (select 1) z);
end $$;

-- um lançamento inteiro: rateio, parcelas, baixas e o histórico dele
create function public.fin2_lancamento(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not eh_gestao() then return null; end if;
  return (select jsonb_build_object(
    'lancamento', to_jsonb(l) || jsonb_build_object('livre', not (l.origem = 'conta_azul' and (select fonte from fin_config where id = 1) = 'conta_azul')),
    'rateio', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'categoria_id', r.categoria_id, 'categoria', c.nome, 'centro_id', r.centro_id,
                 'centro', cc.nome, 'valor', r.valor) order by r.valor desc), '[]'::jsonb)
                 from fin_rateio r left join fin_categorias c on c.id = r.categoria_id left join fin_centros cc on cc.id = r.centro_id where r.lancamento_id = l.id),
    'parcelas', (select coalesce(jsonb_agg(fin_parc_json(v.id) order by v.n), '[]'::jsonb) from fin_parcelas_v v where v.lancamento_id = l.id),
    'baixas', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'parcela_id', b.parcela_id, 'n', p.n, 'tipo', b.tipo, 'data', b.data,
                 'conta', (select nome from fin_contas where id = b.conta_id), 'valor', b.valor, 'juros', b.juros, 'multa', b.multa, 'desconto', b.desconto,
                 'taxa', b.taxa, 'total', b.valor + b.juros + b.multa - b.desconto, 'forma', b.forma, 'obs', b.obs, 'origem', b.origem,
                 'estornada_em', b.estornada_em, 'estorno_motivo', b.estorno_motivo,
                 'conciliada', exists (select 1 from fin_conc k where k.baixa_id = b.id and k.desfeito_em is null)) order by b.data, b.criado_em), '[]'::jsonb)
                 from fin_baixas b join fin_parcelas p on p.id = b.parcela_id where p.lancamento_id = l.id),
    'recorrencia', case when l.recorrencia_id is null then null else
        (select jsonb_agg(jsonb_build_object('id', x.id, 'n', x.rec_n, 'competencia', x.competencia, 'valor', x.valor) order by x.rec_n)
           from fin_lancamentos x where x.recorrencia_id = l.recorrencia_id and x.excluido_em is null) end,
    'historico', (select coalesce(jsonb_agg(jsonb_build_object('ts', e.ts, 'usuario', e.usuario, 'tipo', e.tipo, 'q', e.q, 'dados', e.dados) order by e.ts desc), '[]'::jsonb)
                    from eventos e where e.tipo like 'fin.%' and (e.ref = l.id::text or e.dados->>'lancamento_id' = l.id::text)))
    from fin_lancamentos l where l.id = p_id);
end $$;

-- visão de competência: cada lançamento uma vez, com o valor total e quantas parcelas
create function public.fin2_competencia(p jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_de date := (p->>'de')::date; v_ate date := (p->>'ate')::date; v_q text := lower(trim(coalesce(p->>'q', '')));
begin
  if not eh_gestao() then return null; end if;
  if v_de is null or v_ate is null or v_ate < v_de or v_ate - v_de > 400 then return null; end if;
  return (with f as (
      select l.*, (select count(*) from fin_parcelas x where x.lancamento_id = l.id and x.excluido_em is null) np
        from fin_lancamentos l
       where l.excluido_em is null and not l.fora_competencia and l.competencia between v_de and v_ate
         and (v_q = '' or lower(l.descricao) like '%' || v_q || '%' or lower(coalesce(l.pessoa_nome, '')) like '%' || v_q || '%' or lower(coalesce(l.ref_codigo, '')) like '%' || v_q || '%')
         and (nullif(p->>'tipo', '') is null or l.tipo = p->>'tipo')
         and (nullif(p->>'categoria', '') is null or exists (select 1 from fin_rateio r where r.lancamento_id = l.id and r.categoria_id = (p->>'categoria')::uuid))
         and (nullif(p->>'centro', '') is null or exists (select 1 from fin_rateio r where r.lancamento_id = l.id and r.centro_id = (p->>'centro')::uuid)))
    select jsonb_build_object(
      'receitas', coalesce((select sum(valor) from f where tipo = 'receita'), 0),
      'despesas', coalesce((select sum(valor) from f where tipo = 'despesa'), 0),
      'n', (select count(*) from f),
      'lista', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'tipo', tipo, 'competencia', competencia, 'origem', origem, 'ref_origem', ref_origem,
                  'ref_codigo', ref_codigo, 'descricao', descricao, 'pessoa', pessoa_nome, 'valor', valor, 'np', np, 'rec_n', rec_n, 'rec_total', rec_total,
                  'categorias', (select coalesce(jsonb_agg(distinct c.nome), '[]'::jsonb) from fin_rateio r join fin_categorias c on c.id = r.categoria_id where r.lancamento_id = x.id))
                  order by competencia, descricao), '[]'::jsonb) from (select * from f order by competencia, descricao limit 500) x)));
end $$;

-- saldo de uma ou todas as contas até a data (inclusive)
create function public.fin_saldo(p_contas uuid[], p_ate date) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select sum(saldo_inicial) from fin_contas where (p_contas is null or id = any(p_contas))), 0)
       + coalesce((select sum(valor) from fin_mov where data <= p_ate and (p_contas is null or conta_id = any(p_contas))
                     -- transferência entre duas contas do filtro (ou de todas) se anula: as duas pontas entram
                  ), 0) $$;

-- extrato de movimentações: quitado na data da baixa, aberto na previsão; saldo realizado + previsto (abertos vencidos fora do saldo)
create function public.fin2_extrato(p jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_de date := (p->>'de')::date; v_ate date := (p->>'ate')::date; v_hoje date := fin_hoje();
        v_contas uuid[] := case when jsonb_typeof(p->'contas') = 'array' and jsonb_array_length(p->'contas') > 0
                                 then array(select jsonb_array_elements_text(p->'contas')::uuid) end;
        v_ini numeric;
begin
  if not eh_gestao() then return null; end if;
  if v_de is null or v_ate is null or v_ate < v_de or v_ate - v_de > 400 then return null; end if;
  v_ini := fin_saldo(v_contas, v_de - 1)
         + coalesce((select sum(case when v.tipo = 'receita' then v.saldo else -v.saldo end) from fin_parcelas_v v
                      where v.saldo > 0 and coalesce(v.previsao, v.vencimento) < v_de and coalesce(v.previsao, v.vencimento) >= v_hoje
                        and (v_contas is null or v.conta_id = any(v_contas))), 0);
  return (with linhas as (
      select m.data, case when m.tipo in ('receita', 'despesa') then 'baixa' else m.tipo end k, m.valor, true realizado, false vencido,
             coalesce(l.descricao, t.descricao, 'Transferência') descricao, l.pessoa_nome pessoa, l.id lancamento_id, m.parcela_id, m.transferencia_id,
             m.conta_id, coalesce(pp.n, 1) n, coalesce(pp.de_n, 1) de_n, l.ref_codigo
        from fin_mov m
        left join fin_lancamentos l on l.id = m.lancamento_id
        left join fin_parcelas pp on pp.id = m.parcela_id
        left join fin_transferencias t on t.id = m.transferencia_id
       where m.data between v_de and v_ate and (v_contas is null or m.conta_id = any(v_contas))
      union all
      select coalesce(v.previsao, v.vencimento), 'aberto', case when v.tipo = 'receita' then v.saldo else -v.saldo end, false,
             coalesce(v.previsao, v.vencimento) < v_hoje, v.descricao, v.pessoa_nome, v.lancamento_id, v.id, null, v.conta_id, v.n, v.de_n, v.ref_codigo
        from fin_parcelas_v v
       where v.saldo > 0 and coalesce(v.previsao, v.vencimento) between v_de and v_ate and (v_contas is null or v.conta_id = any(v_contas))),
    o as (select l.*, row_number() over (order by data, realizado desc, valor desc, descricao) i from linhas l),
    s as (select o.*, v_ini + sum(case when vencido then 0 else valor end) over (order by i) saldo from o)
    select jsonb_build_object(
      'saldo_anterior', v_ini,
      -- transferência entre contas nunca é receita nem despesa: fica em totais próprios
      'receitas_realizadas', coalesce((select sum(valor) from linhas where realizado and k = 'baixa' and valor > 0), 0),
      'despesas_realizadas', coalesce((select -sum(valor) from linhas where realizado and k = 'baixa' and valor < 0), 0),
      'transf_entrada', coalesce((select sum(valor) from linhas where k = 'transf_entrada'), 0),
      'transf_saida', coalesce((select -sum(valor) from linhas where k = 'transf_saida'), 0),
      'receitas_aberto', coalesce((select sum(valor) from linhas where not realizado and valor > 0), 0),
      'despesas_aberto', coalesce((select -sum(valor) from linhas where not realizado and valor < 0), 0),
      'n', (select count(*) from linhas),
      'lista', (select coalesce(jsonb_agg(jsonb_build_object('data', data, 'k', k, 'valor', valor, 'realizado', realizado, 'vencido', vencido,
                  'descricao', descricao, 'pessoa', pessoa, 'lancamento_id', lancamento_id, 'parcela_id', parcela_id, 'transferencia_id', transferencia_id,
                  'conta', (select nome from fin_contas where id = s.conta_id), 'n', n, 'de_n', de_n, 'ref_codigo', ref_codigo, 'saldo', saldo) order by i), '[]'::jsonb)
                  from (select * from s order by i limit 1000) s),
      'saldo_final', coalesce((select saldo from s order by i desc limit 1), v_ini)));
end $$;

-- fluxo de caixa por dia ou por mês: realizado e previsto
create function public.fin2_fluxo(p jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_de date := (p->>'de')::date; v_ate date := (p->>'ate')::date; v_hoje date := fin_hoje();
        v_mes boolean := coalesce(p->>'modo', 'dia') = 'mes';
        v_contas uuid[] := case when jsonb_typeof(p->'contas') = 'array' and jsonb_array_length(p->'contas') > 0
                                 then array(select jsonb_array_elements_text(p->'contas')::uuid) end;
        v_real0 numeric; v_prev0 numeric;
begin
  if not eh_gestao() then return null; end if;
  if v_de is null or v_ate is null or v_ate < v_de or v_ate - v_de > 400 then return null; end if;
  v_real0 := fin_saldo(v_contas, v_de - 1);
  v_prev0 := v_real0 + coalesce((select sum(case when v.tipo = 'receita' then v.saldo else -v.saldo end) from fin_parcelas_v v
                      where v.saldo > 0 and coalesce(v.previsao, v.vencimento) >= v_hoje and coalesce(v.previsao, v.vencimento) < v_de
                        and (v_contas is null or v.conta_id = any(v_contas))), 0);
  return (with per as (
      select d::date ini, case when v_mes then (d + interval '1 month - 1 day')::date else d::date end fim
        from generate_series(case when v_mes then date_trunc('month', v_de::timestamp) else v_de::timestamp end, v_ate::timestamp,
                             case when v_mes then interval '1 month' else interval '1 day' end) d),
    m as (select * from fin_mov where data between v_de and v_ate and (v_contas is null or conta_id = any(v_contas))),
    a as (select coalesce(v.previsao, v.vencimento) data, v.tipo, v.saldo from fin_parcelas_v v
           where v.saldo > 0 and coalesce(v.previsao, v.vencimento) between greatest(v_de, v_hoje) and v_ate
             and (v_contas is null or v.conta_id = any(v_contas))),
    t as (select per.ini, per.fim,
            coalesce((select sum(valor) from m where m.data between per.ini and per.fim and m.tipo = 'receita'), 0) rec,
            coalesce((select -sum(valor) from m where m.data between per.ini and per.fim and m.tipo = 'despesa'), 0) pag,
            coalesce((select sum(valor) from m where m.data between per.ini and per.fim and m.tipo = 'transf_entrada'), 0) ent,
            coalesce((select -sum(valor) from m where m.data between per.ini and per.fim and m.tipo = 'transf_saida'), 0) sai,
            coalesce((select sum(saldo) from a where a.data between per.ini and per.fim and a.tipo = 'receita'), 0) arec,
            coalesce((select sum(saldo) from a where a.data between per.ini and per.fim and a.tipo = 'despesa'), 0) apag
          from per),
    s as (select t.*, v_real0 + sum(rec - pag + ent - sai) over (order by ini) saldo_real,
                 v_prev0 + sum(rec + arec - pag - apag + ent - sai) over (order by ini) saldo_prev from t)
    select jsonb_build_object('saldo_anterior', v_real0, 'saldo_anterior_previsto', v_prev0, 'hoje', v_hoje,
      'linhas', coalesce(jsonb_agg(jsonb_build_object('ini', ini, 'fim', fim, 'recebimentos', rec, 'pagamentos', pag, 'entradas', ent, 'saidas', sai,
                 'rec_previsto', rec + arec, 'pag_previsto', pag + apag, 'saldo', saldo_real, 'saldo_previsto', saldo_prev) order by ini), '[]'::jsonb),
      'totais', jsonb_build_object('recebimentos', coalesce(sum(rec), 0), 'pagamentos', coalesce(sum(pag), 0), 'entradas', coalesce(sum(ent), 0),
                 'saidas', coalesce(sum(sai), 0), 'rec_previsto', coalesce(sum(rec + arec), 0), 'pag_previsto', coalesce(sum(pag + apag), 0)))
    from s);
end $$;

-- inadimplentes: parcelas a receber abertas vencidas antes de hoje, por cliente, com o valor atualizado (multa + juros simples pro rata)
create function public.fin2_inadimplentes(p jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_hoje date := fin_hoje(); v_q text := lower(trim(coalesce(p->>'q', ''))); c fin_config;
begin
  if not eh_gestao() then return null; end if;
  select * into c from fin_config where id = 1;
  return (with f as (
      select v.id, v.saldo, v.pessoa_nome, v.vencimento, (v_hoje - v.vencimento) dias,
             round(v.saldo * c.multa_pct / 100 + v.saldo * c.juros_mes / 100 / 30 * (v_hoje - v.vencimento), 2) acrescimo,
             (select max(ts) from fin_cobranca k where k.parcela_id = v.id) contato
        from fin_parcelas_v v
       where v.tipo = 'receita' and v.saldo > 0 and v.vencimento < v_hoje
         and (v_q = '' or lower(coalesce(v.pessoa_nome, '')) like '%' || v_q || '%' or lower(v.descricao) like '%' || v_q || '%')),
    g as (select coalesce(nullif(pessoa_nome, ''), 'Sem cliente') cliente, sum(saldo) total, sum(acrescimo) acrescimo, count(*) n, max(dias) dias,
                 bool_or(contato is not null) andamento,
                 jsonb_agg(fin_parc_json(f.id) || jsonb_build_object('dias', dias, 'acrescimo', acrescimo, 'contato', contato,
                   'historico', (select coalesce(jsonb_agg(jsonb_build_object('ts', k.ts, 'acao', k.acao, 'obs', k.obs) order by k.ts desc), '[]'::jsonb)
                                   from fin_cobranca k where k.parcela_id = f.id)) order by vencimento) parcelas
            from f group by 1)
    select jsonb_build_object('total', coalesce((select sum(total) from g), 0), 'acrescimo', coalesce((select sum(acrescimo) from g), 0),
      'clientes', (select count(*) from g), 'parcelas', (select coalesce(sum(n), 0) from g),
      'multa_pct', c.multa_pct, 'juros_mes', c.juros_mes,
      'atrasadas', (select coalesce(jsonb_agg(to_jsonb(g) order by total desc), '[]'::jsonb) from g where not andamento),
      'andamento', (select coalesce(jsonb_agg(to_jsonb(g) order by total desc), '[]'::jsonb) from g where andamento),
      'resolvidas', (select coalesce(jsonb_agg(fin_parc_json(v.id) order by v.ultima desc), '[]'::jsonb) from fin_parcelas_v v
                      where v.tipo = 'receita' and v.saldo <= 0 and exists (select 1 from fin_cobranca k where k.parcela_id = v.id)
                        and coalesce(v.ultima, v_hoje) >= v_hoje - 90)));
end $$;

-- histórico: os eventos do financeiro
create function public.fin2_historico(p jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_de date := (p->>'de')::date; v_ate date := (p->>'ate')::date; v_q text := lower(trim(coalesce(p->>'q', '')));
begin
  if not eh_gestao() then return null; end if;
  if v_de is null or v_ate is null or v_ate < v_de or v_ate - v_de > 400 then return null; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('ts', ts, 'usuario', usuario, 'tipo', tipo, 'ref', ref, 'q', q, 'dados', dados) order by ts desc), '[]'::jsonb)
            from (select * from eventos where tipo like 'fin.%' and (ts at time zone 'America/Sao_Paulo')::date between v_de and v_ate
                    and (v_q = '' or lower(dados::text) like '%' || v_q || '%' or lower(coalesce(usuario, '')) like '%' || v_q || '%')
                  order by ts desc limit 500) e);
end $$;

-- extrato do banco (OFX) de uma conta, com sugestões para conciliar
create function public.fin2_banco(p jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_conta uuid := (p->>'conta_id')::uuid; v_de date := (p->>'de')::date; v_ate date := (p->>'ate')::date; c fin_config;
begin
  if not eh_gestao() then return null; end if;
  if v_conta is null or v_de is null or v_ate is null or v_ate < v_de or v_ate - v_de > 400 then return null; end if;
  select * into c from fin_config where id = 1;
  return (with b as (
      select b.*, k.id conc_id, k.baixa_id, k.transferencia_id, k.automatica, k.criou_baixa
        from fin_banco b left join fin_conc k on k.banco_id = b.id and k.desfeito_em is null
       where b.conta_id = v_conta and b.data between v_de and v_ate)
    select jsonb_build_object(
      'conta_id', v_conta,
      'pendentes', (select count(*) from b where conc_id is null and not arquivado),
      'valor_pendente', coalesce((select sum(valor) from b where conc_id is null and not arquivado), 0),
      'lista', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'data', b.data, 'valor', b.valor, 'descricao', b.descricao, 'doc', b.doc,
                  'arquivado', b.arquivado, 'conciliado', b.conc_id is not null, 'automatica', b.automatica,
                  'ligado', case when b.baixa_id is not null then (select jsonb_build_object('tipo', 'baixa', 'descricao', l.descricao, 'pessoa', l.pessoa_nome,
                                    'lancamento_id', l.id, 'data', x.data) from fin_baixas x join fin_parcelas pp on pp.id = x.parcela_id
                                    join fin_lancamentos l on l.id = pp.lancamento_id where x.id = b.baixa_id)
                                 when b.transferencia_id is not null then (select jsonb_build_object('tipo', 'transferencia', 'descricao', coalesce(t.descricao, 'Transferência'), 'data', t.data)
                                    from fin_transferencias t where t.id = b.transferencia_id) end,
                  'sugestoes', case when b.conc_id is null and not b.arquivado then (
                     select coalesce(jsonb_agg(s order by (s->>'dif')::int, s->>'data'), '[]'::jsonb) from (select * from (
                       select jsonb_build_object('tipo', 'parcela', 'id', v.id, 'lancamento_id', v.lancamento_id, 'descricao', v.descricao, 'pessoa', v.pessoa_nome,
                                'data', coalesce(v.previsao, v.vencimento), 'valor', v.saldo, 'dif', abs(coalesce(v.previsao, v.vencimento) - b.data),
                                'exata', coalesce(v.previsao, v.vencimento) = b.data or v.vencimento = b.data, 'livre', not (v.origem = 'conta_azul' and c.fonte = 'conta_azul')) s
                         from fin_parcelas_v v
                        where v.saldo = abs(b.valor) and v.tipo = case when b.valor > 0 then 'receita' else 'despesa' end
                          and (v.conta_id is null or v.conta_id = b.conta_id)
                          and (abs(coalesce(v.previsao, v.vencimento) - b.data) <= c.conc_dias or abs(v.vencimento - b.data) <= c.conc_dias)
                       union all
                       select jsonb_build_object('tipo', 'baixa', 'id', m.baixa_id, 'lancamento_id', m.lancamento_id, 'descricao', l.descricao, 'pessoa', l.pessoa_nome,
                                'data', m.data, 'valor', abs(m.valor), 'dif', abs(m.data - b.data), 'exata', m.data = b.data, 'livre', true)
                         from fin_mov m join fin_lancamentos l on l.id = m.lancamento_id
                        where m.baixa_id is not null and m.conta_id = b.conta_id and m.valor = b.valor and abs(m.data - b.data) <= c.conc_dias
                          and not exists (select 1 from fin_conc k where k.baixa_id = m.baixa_id and k.desfeito_em is null)
                       union all
                       select jsonb_build_object('tipo', 'transferencia', 'id', m.transferencia_id, 'descricao', coalesce(t.descricao, 'Transferência'),
                                'data', m.data, 'valor', abs(m.valor), 'dif', abs(m.data - b.data), 'exata', m.data = b.data, 'livre', true)
                         from fin_mov m join fin_transferencias t on t.id = m.transferencia_id
                        where m.transferencia_id is not null and m.conta_id = b.conta_id and m.valor = b.valor and abs(m.data - b.data) <= c.conc_dias
                          and not exists (select 1 from fin_conc k where k.transferencia_id = m.transferencia_id and k.desfeito_em is null
                                            and k.lado = case when b.valor < 0 then 'saida' else 'entrada' end)
                       ) u order by (s->>'dif')::int limit 5) z) end) order by b.data, b.valor), '[]'::jsonb) from b)));
end $$;

create function public.fin2_dda(p jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not eh_gestao() then return null; end if;
  return jsonb_build_object('provedor', (select dda_provedor from fin_config where id = 1),
    'lista', (select coalesce(jsonb_agg(to_jsonb(d) order by d.vencimento), '[]'::jsonb) from fin_dda d
               where d.situacao = coalesce(nullif(p->>'situacao', ''), 'encontrado')));
end $$;

-- ===== escrita (cada uma registra o evento) =====
create function public.fin2_config_salvar(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare a fin_config; d fin_config;
begin
  perform fin_exige();
  select * into a from fin_config where id = 1;
  update fin_config set
    fonte = coalesce(nullif(p->>'fonte', ''), fonte),
    multa_pct = case when p ? 'multa_pct' then fin_num(p, 'multa_pct') else multa_pct end,
    juros_mes = case when p ? 'juros_mes' then fin_num(p, 'juros_mes') else juros_mes end,
    conc_exata = coalesce((p->>'conc_exata')::boolean, conc_exata),
    conc_aprox = coalesce((p->>'conc_aprox')::boolean, conc_aprox),
    conc_dias = coalesce((p->>'conc_dias')::int, conc_dias),
    cat_padrao = case when jsonb_typeof(p->'cat_padrao') = 'object' then p->'cat_padrao' else cat_padrao end,
    alterado_em = now()
  where id = 1 returning * into d;
  perform fin_ev('fin.config.alterada', null, null, jsonb_build_object('antes', to_jsonb(a) - 'id', 'depois', to_jsonb(d) - 'id'));
  return to_jsonb(d) - 'id';
end $$;

create function public.fin2_conta_salvar(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p->>'id', '')::uuid; a fin_contas; d fin_contas;
begin
  perform fin_exige();
  if v_id is not null then
    select * into a from fin_contas where id = v_id;
    if a.id is null then raise exception 'Conta não encontrada.'; end if;
  end if;
  if coalesce((p->>'padrao')::boolean, false) then update fin_contas set padrao = false where padrao and id is distinct from v_id; end if;
  if v_id is null then
    insert into fin_contas (nome, tipo, banco, agencia, numero, cartao_fechamento, cartao_vencimento, saldo_inicial, saldo_inicial_data, padrao)
    values (trim(p->>'nome'), coalesce(nullif(p->>'tipo', ''), 'corrente'), nullif(trim(p->>'banco'), ''), nullif(trim(p->>'agencia'), ''), nullif(trim(p->>'numero'), ''),
            nullif(p->>'cartao_fechamento', '')::int, nullif(p->>'cartao_vencimento', '')::int, round(fin_num(p, 'saldo_inicial'), 2),
            nullif(p->>'saldo_inicial_data', '')::date, coalesce((p->>'padrao')::boolean, false))
    returning * into d;
    perform fin_ev('fin.conta.criada', d.id::text, d.saldo_inicial, jsonb_build_object('nome', d.nome, 'tipo', d.tipo));
  else
    -- conta que veio do Conta Azul: no app só muda o saldo inicial e a conta padrão (o resto vem de lá)
    if a.origem = 'conta_azul' and (select fonte from fin_config where id = 1) = 'conta_azul' then
      update fin_contas set saldo_inicial = case when p ? 'saldo_inicial' then round(fin_num(p, 'saldo_inicial'), 2) else saldo_inicial end,
             saldo_inicial_data = case when p ? 'saldo_inicial_data' then nullif(p->>'saldo_inicial_data', '')::date else saldo_inicial_data end,
             padrao = coalesce((p->>'padrao')::boolean, padrao)
       where id = v_id returning * into d;
    else
      update fin_contas set nome = coalesce(nullif(trim(p->>'nome'), ''), nome), tipo = coalesce(nullif(p->>'tipo', ''), tipo),
             banco = case when p ? 'banco' then nullif(trim(p->>'banco'), '') else banco end,
             agencia = case when p ? 'agencia' then nullif(trim(p->>'agencia'), '') else agencia end,
             numero = case when p ? 'numero' then nullif(trim(p->>'numero'), '') else numero end,
             cartao_fechamento = case when p ? 'cartao_fechamento' then nullif(p->>'cartao_fechamento', '')::int else cartao_fechamento end,
             cartao_vencimento = case when p ? 'cartao_vencimento' then nullif(p->>'cartao_vencimento', '')::int else cartao_vencimento end,
             saldo_inicial = case when p ? 'saldo_inicial' then round(fin_num(p, 'saldo_inicial'), 2) else saldo_inicial end,
             saldo_inicial_data = case when p ? 'saldo_inicial_data' then nullif(p->>'saldo_inicial_data', '')::date else saldo_inicial_data end,
             padrao = coalesce((p->>'padrao')::boolean, padrao)
       where id = v_id returning * into d;
    end if;
    perform fin_ev('fin.conta.alterada', d.id::text, d.saldo_inicial, jsonb_build_object('nome', d.nome, 'antes', to_jsonb(a), 'depois', to_jsonb(d)));
  end if;
  return to_jsonb(d);
end $$;

create function public.fin2_conta_ativa(p_id uuid, p_ativo boolean) returns jsonb language plpgsql security definer set search_path = public as $$
declare d fin_contas;
begin
  perform fin_exige();
  update fin_contas set ativo = p_ativo, padrao = case when p_ativo then padrao else false end where id = p_id returning * into d;
  if d.id is null then raise exception 'Conta não encontrada.'; end if;
  perform fin_ev(case when p_ativo then 'fin.conta.ativada' else 'fin.conta.inativada' end, p_id::text, null, jsonb_build_object('nome', d.nome));
  return to_jsonb(d);
end $$;

create function public.fin2_categoria_salvar(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p->>'id', '')::uuid; v_pai uuid := nullif(p->>'pai', '')::uuid; a fin_categorias; d fin_categorias; v_tipo text;
begin
  perform fin_exige();
  if v_id is not null then select * into a from fin_categorias where id = v_id; if a.id is null then raise exception 'Categoria não encontrada.'; end if;
    perform fin_livre(a.origem); end if;
  v_tipo := coalesce(a.tipo, case when p->>'tipo' = 'receita' then 'receita' else 'despesa' end);
  if v_pai is not null then
    if v_pai = v_id then raise exception 'A categoria não pode ficar dentro dela mesma.'; end if;
    if not exists (select 1 from fin_categorias where id = v_pai and pai is null and tipo = v_tipo) then
      raise exception 'Só dá para agrupar dentro de um grupo do mesmo tipo (no máximo dois níveis).'; end if;
    if v_id is not null and exists (select 1 from fin_categorias where pai = v_id) then
      raise exception 'Esta categoria já é um grupo com categorias dentro: não pode ir para dentro de outra.'; end if;
  end if;
  if v_id is null then
    insert into fin_categorias (tipo, nome, pai) values (v_tipo, trim(p->>'nome'), v_pai) returning * into d;
    perform fin_ev('fin.categoria.criada', d.id::text, null, jsonb_build_object('nome', d.nome, 'tipo', d.tipo));
  else
    update fin_categorias set nome = coalesce(nullif(trim(p->>'nome'), ''), nome), pai = case when p ? 'pai' then v_pai else pai end where id = v_id returning * into d;
    perform fin_ev('fin.categoria.alterada', d.id::text, null, jsonb_build_object('nome', d.nome, 'antes', a.nome));
  end if;
  return to_jsonb(d);
end $$;

create function public.fin2_categoria_ativa(p_id uuid, p_ativo boolean) returns jsonb language plpgsql security definer set search_path = public as $$
declare d fin_categorias;
begin
  perform fin_exige();
  select * into d from fin_categorias where id = p_id; if d.id is null then raise exception 'Categoria não encontrada.'; end if;
  perform fin_livre(d.origem);
  if not p_ativo then update fin_categorias set ativo = false where pai = p_id; end if;
  update fin_categorias set ativo = p_ativo where id = p_id returning * into d;
  perform fin_ev(case when p_ativo then 'fin.categoria.ativada' else 'fin.categoria.inativada' end, p_id::text, null, jsonb_build_object('nome', d.nome));
  return to_jsonb(d);
end $$;

create function public.fin2_categoria_apagar(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare d fin_categorias;
begin
  perform fin_exige();
  select * into d from fin_categorias where id = p_id; if d.id is null then raise exception 'Categoria não encontrada.'; end if;
  perform fin_livre(d.origem);
  if exists (select 1 from fin_rateio where categoria_id = p_id) then raise exception 'Esta categoria já foi usada: inative em vez de apagar.'; end if;
  if exists (select 1 from fin_categorias where pai = p_id) then raise exception 'Este grupo tem categorias dentro: tire ou mude elas antes.'; end if;
  if exists (select 1 from fin_config, jsonb_each_text(cat_padrao) x where x.value = p_id::text) then
    raise exception 'Esta categoria é padrão de uma operação (Configurações): troque lá antes.'; end if;
  delete from fin_categorias where id = p_id;
  perform fin_ev('fin.categoria.apagada', p_id::text, null, jsonb_build_object('nome', d.nome, 'tipo', d.tipo));
end $$;

create function public.fin2_centro_salvar(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p->>'id', '')::uuid; a fin_centros; d fin_centros;
begin
  perform fin_exige();
  if v_id is null then
    insert into fin_centros (codigo, nome) values (nullif(trim(p->>'codigo'), ''), trim(p->>'nome')) returning * into d;
    perform fin_ev('fin.centro.criado', d.id::text, null, jsonb_build_object('nome', d.nome));
  else
    select * into a from fin_centros where id = v_id; if a.id is null then raise exception 'Centro de custo não encontrado.'; end if;
    perform fin_livre(a.origem);
    update fin_centros set nome = coalesce(nullif(trim(p->>'nome'), ''), nome), codigo = case when p ? 'codigo' then nullif(trim(p->>'codigo'), '') else codigo end
     where id = v_id returning * into d;
    perform fin_ev('fin.centro.alterado', d.id::text, null, jsonb_build_object('nome', d.nome, 'antes', a.nome));
  end if;
  return to_jsonb(d);
end $$;

create function public.fin2_centro_ativa(p_id uuid, p_ativo boolean) returns jsonb language plpgsql security definer set search_path = public as $$
declare d fin_centros;
begin
  perform fin_exige();
  select * into d from fin_centros where id = p_id; if d.id is null then raise exception 'Centro de custo não encontrado.'; end if;
  perform fin_livre(d.origem);
  update fin_centros set ativo = p_ativo where id = p_id returning * into d;
  perform fin_ev(case when p_ativo then 'fin.centro.ativado' else 'fin.centro.inativado' end, p_id::text, null, jsonb_build_object('nome', d.nome));
  return to_jsonb(d);
end $$;

create function public.fin2_centro_apagar(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare d fin_centros;
begin
  perform fin_exige();
  select * into d from fin_centros where id = p_id; if d.id is null then raise exception 'Centro de custo não encontrado.'; end if;
  perform fin_livre(d.origem);
  if exists (select 1 from fin_rateio where centro_id = p_id) then raise exception 'Este centro de custo já foi usado: inative em vez de apagar.'; end if;
  delete from fin_centros where id = p_id;
  perform fin_ev('fin.centro.apagado', p_id::text, null, jsonb_build_object('nome', d.nome));
end $$;

-- lançamentos parecidos (para avisar antes de lançar duas vezes): mesmo tipo e valor, vencimento até 5 dias
create function public.fin2_parecidos(p jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_venc date := coalesce(nullif(p->>'vencimento', '')::date, fin_hoje());
begin
  if not eh_gestao() then return null; end if;
  return (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select jsonb_build_object('lancamento_id', v.lancamento_id, 'descricao', v.descricao, 'pessoa', v.pessoa_nome, 'vencimento', v.vencimento,
                              'valor', v.valor, 'origem', v.origem) x
      from fin_parcelas_v v
     where v.tipo = coalesce(p->>'tipo', 'despesa') and v.valor = round(fin_num(p, 'valor'), 2) and abs(v.vencimento - v_venc) <= 5
     limit 5) z);
end $$;

-- novo lançamento: à vista, parcelado ou recorrente; com rateio; pode já nascer pago (à vista)
create function public.fin2_lancamento_criar(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_tipo text := case when p->>'tipo' = 'receita' then 'receita' else 'despesa' end;
  v_valor numeric(14,2) := round(fin_num(p, 'valor'), 2);
  c jsonb := coalesce(p->'condicao', '{}'::jsonb);
  v_modo text := coalesce(c->>'modo', 'avista');
  v_comp date := coalesce(nullif(p->>'competencia', '')::date, fin_hoje());
  v_venc1 date := coalesce(nullif(c->>'vencimento', '')::date, fin_hoje());
  v_conta uuid := coalesce(nullif(c->>'conta_id', '')::uuid, (select id from fin_contas where padrao and ativo limit 1));
  v_n int := greatest(1, coalesce(nullif(c->>'n', '')::int, 1));
  v_int text := coalesce(nullif(c->>'intervalo', ''), '30');
  v_vezes int; v_cada int; v_per text; v_rec uuid; v_l uuid; v_ids jsonb := '[]'::jsonb; v_p uuid; v_parte numeric(14,2); v_acum numeric(14,2);
  i int; v_venc date; v_valn numeric(14,2); v_lista jsonb := c->'parcelas'; v_dda fin_dda;
begin
  perform fin_exige();
  if v_valor <= 0 then raise exception 'Informe o valor.'; end if;
  if length(trim(coalesce(p->>'descricao', ''))) = 0 then raise exception 'Informe a descrição.'; end if;
  if v_conta is not null and not exists (select 1 from fin_contas where id = v_conta and ativo) then raise exception 'Conta inativa ou não encontrada.'; end if;
  if nullif(p->>'dda_id', '') is not null then
    select * into v_dda from fin_dda where id = (p->>'dda_id')::uuid and situacao <> 'vinculado';
    if v_dda.id is null then raise exception 'Boleto do DDA não encontrado ou já vinculado.'; end if;
    if length(trim(coalesce(p->>'pessoa_nome', ''))) = 0 then raise exception 'Informe o fornecedor do boleto.'; end if;
    v_tipo := 'despesa'; v_valor := v_dda.valor; v_modo := 'avista'; v_venc1 := v_dda.vencimento; c := c || jsonb_build_object('forma', 'Boleto bancário');
  end if;

  if v_modo = 'recorrente' then
    v_vezes := least(120, greatest(2, coalesce(nullif(c->>'vezes', '')::int, 12)));
    v_cada := greatest(1, coalesce(nullif(c->>'a_cada', '')::int, 1));
    v_per := case when c->>'periodo' = 'anual' then 'anual' else 'mensal' end;
    v_rec := gen_random_uuid();
    for i in 1..v_vezes loop
      insert into fin_lancamentos (tipo, descricao, pessoa_nome, pessoa_doc, competencia, valor, ref_codigo, recorrencia_id, rec_n, rec_total, obs, criado_por)
      values (v_tipo, trim(p->>'descricao'), nullif(trim(p->>'pessoa_nome'), ''), nullif(trim(p->>'pessoa_doc'), ''),
              case when v_per = 'anual' then (v_comp + make_interval(years => (i - 1) * v_cada))::date else (v_comp + make_interval(months => (i - 1) * v_cada))::date end,
              v_valor, nullif(trim(p->>'ref_codigo'), ''), v_rec, i, v_vezes, nullif(p->>'obs', ''), fin_eu())
      returning id into v_l;
      perform fin_rateio_grava(v_l, p, v_tipo, v_valor);
      insert into fin_parcelas (lancamento_id, n, de_n, vencimento, valor, conta_id, forma, agendado)
      values (v_l, 1, 1, case when v_per = 'anual' then (v_venc1 + make_interval(years => (i - 1) * v_cada))::date else (v_venc1 + make_interval(months => (i - 1) * v_cada))::date end,
              v_valor, v_conta, nullif(c->>'forma', ''), coalesce((c->>'agendado')::boolean, false));
      v_ids := v_ids || to_jsonb(v_l);
    end loop;
    perform fin_ev('fin.lancamento.criado', (v_ids->>0), v_valor * v_vezes, jsonb_build_object('tipo', v_tipo, 'descricao', trim(p->>'descricao'), 'recorrencia', v_vezes, 'periodo', v_per));
    return jsonb_build_object('id', v_ids->>0, 'ids', v_ids);
  end if;

  insert into fin_lancamentos (tipo, descricao, pessoa_nome, pessoa_doc, competencia, valor, ref_codigo, obs, criado_por)
  values (v_tipo, trim(p->>'descricao'), nullif(trim(p->>'pessoa_nome'), ''), nullif(trim(p->>'pessoa_doc'), ''), v_comp, v_valor,
          nullif(trim(p->>'ref_codigo'), ''), nullif(p->>'obs', ''), fin_eu())
  returning id into v_l;
  perform fin_rateio_grava(v_l, p, v_tipo, v_valor);

  if v_modo = 'parcelado' and jsonb_typeof(v_lista) = 'array' and jsonb_array_length(v_lista) > 0 then
    -- parcelas conferidas na tela (datas e valores mudados à mão): têm que somar o valor
    if (select sum(round(fin_num(x, 'valor'), 2)) from jsonb_array_elements(v_lista) x) <> v_valor then raise exception 'As parcelas não somam o valor do lançamento.'; end if;
    v_n := jsonb_array_length(v_lista);
    for i in 1..v_n loop
      insert into fin_parcelas (lancamento_id, n, de_n, vencimento, valor, conta_id, forma)
      values (v_l, i, v_n, (v_lista->(i - 1)->>'vencimento')::date, round(fin_num(v_lista->(i - 1), 'valor'), 2), v_conta, nullif(c->>'forma', ''));
    end loop;
  else
    if v_modo <> 'parcelado' then v_n := 1; end if;
    v_parte := round(v_valor / v_n, 2); v_acum := 0;
    for i in 1..v_n loop
      v_venc := case when v_int = 'mensal' then (v_venc1 + make_interval(months => i - 1))::date else v_venc1 + (i - 1) * greatest(1, v_int::int) end;
      v_valn := case when i = v_n then v_valor - v_acum else v_parte end;
      v_acum := v_acum + v_valn;
      insert into fin_parcelas (lancamento_id, n, de_n, vencimento, valor, conta_id, forma, agendado, dda_id)
      values (v_l, i, v_n, v_venc, v_valn, v_conta, nullif(c->>'forma', ''), coalesce((c->>'agendado')::boolean, false) and v_n = 1, v_dda.id)
      returning id into v_p;
    end loop;
  end if;
  if v_dda.id is not null then update fin_dda set situacao = 'vinculado', parcela_id = v_p where id = v_dda.id; end if;
  perform fin_ev('fin.lancamento.criado', v_l::text, v_valor, jsonb_build_object('tipo', v_tipo, 'descricao', trim(p->>'descricao'), 'parcelas', v_n, 'dda', v_dda.id));
  -- à vista já pago: baixa total na data informada
  if v_modo = 'avista' and coalesce((c->>'pago')::boolean, false) then
    if v_conta is null then raise exception 'Escolha a conta do pagamento.'; end if;
    perform fin2_baixar(v_p, jsonb_build_object('data', coalesce(nullif(c->>'data_pagamento', ''), v_venc1::text), 'conta_id', v_conta, 'forma', c->>'forma'));
  end if;
  return jsonb_build_object('id', v_l, 'ids', jsonb_build_array(v_l));
end $$;

-- editar o lançamento (descrição, pessoa, competência, código, observação, categoria/rateio); "proximas" aplica às próximas ocorrências da recorrência
create function public.fin2_lancamento_editar(p_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare a fin_lancamentos; r record;
begin
  perform fin_exige();
  select * into a from fin_lancamentos where id = p_id and excluido_em is null; if a.id is null then raise exception 'Lançamento não encontrado.'; end if;
  perform fin_livre(a.origem);
  for r in select * from fin_lancamentos where id = p_id
           or (coalesce((p->>'proximas')::boolean, false) and a.recorrencia_id is not null and recorrencia_id = a.recorrencia_id and rec_n > a.rec_n and excluido_em is null) loop
    update fin_lancamentos set descricao = coalesce(nullif(trim(p->>'descricao'), ''), descricao),
           pessoa_nome = case when p ? 'pessoa_nome' then nullif(trim(p->>'pessoa_nome'), '') else pessoa_nome end,
           competencia = case when r.id = p_id and nullif(p->>'competencia', '') is not null then (p->>'competencia')::date else competencia end,
           ref_codigo = case when p ? 'ref_codigo' then nullif(trim(p->>'ref_codigo'), '') else ref_codigo end,
           obs = case when p ? 'obs' then nullif(p->>'obs', '') else obs end
     where id = r.id;
    if p ? 'rateio' or p ? 'categoria_id' then
      perform fin_rateio_grava(r.id, case when jsonb_typeof(p->'rateio') = 'array' and r.id <> p_id
                                          then jsonb_build_object('rateio', (select jsonb_agg(x || jsonb_build_object('valor', round(fin_num(x, 'valor') * r.valor / nullif(a.valor, 0), 2))) from jsonb_array_elements(p->'rateio') x))
                                          else p end, r.tipo, r.valor);
      perform fin_rateio_ajusta(r.id);
    end if;
  end loop;
  perform fin_ev('fin.lancamento.editado', p_id::text, a.valor, jsonb_build_object('descricao', coalesce(nullif(trim(p->>'descricao'), ''), a.descricao), 'antes', to_jsonb(a), 'mudou', p));
  return fin2_lancamento(p_id);
end $$;

-- editar a parcela: vencimento, previsão, valor (não menos que o já baixado), conta, forma, agendado
create function public.fin2_parcela_editar(p_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare a fin_parcelas_v; v_valor numeric(14,2);
begin
  perform fin_exige();
  select * into a from fin_parcelas_v where id = p_id; if a.id is null then raise exception 'Parcela não encontrada.'; end if;
  perform fin_livre(a.origem);
  if a.dda_id is not null and (p ? 'valor' or p ? 'vencimento' or p ? 'forma') then raise exception 'Parcela de boleto do DDA: valor, vencimento e forma vêm do boleto.'; end if;
  v_valor := case when p ? 'valor' then round(fin_num(p, 'valor'), 2) else a.valor end;
  if v_valor < a.pago then raise exception 'O valor não pode ficar menor que o já pago (%).', a.pago; end if;
  if v_valor <= 0 then raise exception 'Informe o valor.'; end if;
  if nullif(p->>'conta_id', '') is not null and not exists (select 1 from fin_contas where id = (p->>'conta_id')::uuid and ativo) then raise exception 'Conta inativa ou não encontrada.'; end if;
  update fin_parcelas set vencimento = coalesce(nullif(p->>'vencimento', '')::date, vencimento),
         previsao = case when p ? 'previsao' then nullif(p->>'previsao', '')::date else previsao end,
         valor = v_valor, conta_id = case when p ? 'conta_id' then nullif(p->>'conta_id', '')::uuid else conta_id end,
         forma = case when p ? 'forma' then nullif(p->>'forma', '') else forma end,
         agendado = coalesce((p->>'agendado')::boolean, agendado)
   where id = p_id;
  if v_valor <> a.valor then
    update fin_lancamentos set valor = (select sum(valor) from fin_parcelas where lancamento_id = a.lancamento_id and excluido_em is null) where id = a.lancamento_id;
    perform fin_rateio_ajusta(a.lancamento_id);
  end if;
  perform fin_ev('fin.parcela.editada', p_id::text, v_valor, jsonb_build_object('lancamento_id', a.lancamento_id, 'descricao', a.descricao, 'n', a.n, 'mudou', p,
                 'antes', jsonb_build_object('vencimento', a.vencimento, 'previsao', a.previsao, 'valor', a.valor, 'conta_id', a.conta_id, 'agendado', a.agendado)));
  return fin_parc_json(p_id);
end $$;

-- baixa total ou parcial (pagamento/recebimento), ou perda/renegociação (sem dinheiro)
create function public.fin2_baixar(p_parcela uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare a fin_parcelas_v; v_tipo text := coalesce(nullif(p->>'tipo', ''), 'pagamento'); v_valor numeric(14,2); v_j numeric(14,2); v_m numeric(14,2);
        v_d numeric(14,2); v_t numeric(14,2); v_conta uuid; v_b uuid;
begin
  perform fin_exige();
  perform 1 from fin_parcelas where id = p_parcela for update;
  select * into a from fin_parcelas_v where id = p_parcela; if a.id is null then raise exception 'Parcela não encontrada.'; end if;
  perform fin_livre(a.origem);
  if a.saldo <= 0 then raise exception 'Esta parcela já está quitada.'; end if;
  v_valor := case when p ? 'valor' then round(fin_num(p, 'valor'), 2) else a.saldo end;
  v_j := round(fin_num(p, 'juros'), 2); v_m := round(fin_num(p, 'multa'), 2); v_d := round(fin_num(p, 'desconto'), 2); v_t := round(fin_num(p, 'taxa'), 2);
  if v_valor <= 0 then raise exception 'Informe quanto da parcela foi pago.'; end if;
  if v_valor > a.saldo then raise exception 'O valor (%) é maior que o que falta da parcela (%). Juros e multa vão nos campos próprios.', v_valor, a.saldo; end if;
  if v_j < 0 or v_m < 0 or v_d < 0 or v_t < 0 then raise exception 'Juros, multa, desconto e tarifa não podem ser negativos.'; end if;
  if v_d > v_valor + v_j + v_m then raise exception 'O desconto não pode ser maior que o valor pago.'; end if;
  if v_tipo = 'pagamento' then
    v_conta := coalesce(nullif(p->>'conta_id', '')::uuid, a.conta_id);
    if v_conta is null then raise exception 'Escolha a conta.'; end if;
    if not exists (select 1 from fin_contas where id = v_conta) then raise exception 'Conta não encontrada.'; end if;
  else
    v_j := 0; v_m := 0; v_d := 0; v_t := 0;
    if v_tipo = 'perda' and a.tipo <> 'receita' then raise exception 'Perda é só de conta a receber.'; end if;
  end if;
  insert into fin_baixas (parcela_id, tipo, origem, data, conta_id, valor, juros, multa, desconto, taxa, forma, obs, criado_por)
  values (p_parcela, v_tipo, coalesce(nullif(p->>'origem', ''), 'app'), coalesce(nullif(p->>'data', '')::date, fin_hoje()), v_conta, v_valor, v_j, v_m, v_d, v_t,
          coalesce(nullif(p->>'forma', ''), a.forma), nullif(p->>'obs', ''), fin_eu())
  returning id into v_b;
  update fin_parcelas set agendado = false where id = p_parcela and v_valor = a.saldo;
  if v_tipo = 'perda' then insert into fin_cobranca (parcela_id, acao, obs, usuario) values (p_parcela, 'perda', nullif(p->>'obs', ''), fin_eu()); end if;
  perform fin_ev(case v_tipo when 'perda' then 'fin.perda' when 'renegociacao' then 'fin.renegociada' else 'fin.baixa' end, v_b::text, v_valor + v_j + v_m - v_d,
                 jsonb_build_object('lancamento_id', a.lancamento_id, 'parcela_id', p_parcela, 'tipo', a.tipo, 'descricao', a.descricao, 'n', a.n,
                   'valor', v_valor, 'juros', v_j, 'multa', v_m, 'desconto', v_d, 'taxa', v_t, 'parcial', v_valor < a.saldo, 'resta', a.saldo - v_valor));
  return jsonb_build_object('baixa_id', v_b, 'parcela', fin_parc_json(p_parcela));
end $$;

-- estornar uma baixa (não apaga: fica marcada); desfaz a conciliação ligada a ela
create function public.fin2_baixa_estornar(p_id uuid, p_motivo text) returns jsonb language plpgsql security definer set search_path = public as $$
declare b fin_baixas; a fin_parcelas_v;
begin
  perform fin_exige();
  select * into b from fin_baixas where id = p_id and estornada_em is null; if b.id is null then raise exception 'Baixa não encontrada ou já estornada.'; end if;
  select * into a from fin_parcelas_v where id = b.parcela_id;
  perform fin_livre(a.origem);
  update fin_conc set desfeito_em = now(), desfeito_por = fin_eu() where baixa_id = p_id and desfeito_em is null;
  update fin_baixas set estornada_em = now(), estornada_por = fin_eu(), estorno_motivo = nullif(trim(p_motivo), '') where id = p_id;
  perform fin_ev('fin.baixa.estornada', p_id::text, b.valor + b.juros + b.multa - b.desconto,
                 jsonb_build_object('lancamento_id', a.lancamento_id, 'parcela_id', b.parcela_id, 'descricao', a.descricao, 'tipo_baixa', b.tipo, 'motivo', p_motivo));
  return fin_parc_json(b.parcela_id);
end $$;

-- excluir lançamento (fica guardado, marcado); "proximas" leva junto as próximas ocorrências sem baixa
create function public.fin2_lancamento_excluir(p_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare a fin_lancamentos; r record; v_n int := 0;
begin
  perform fin_exige();
  select * into a from fin_lancamentos where id = p_id and excluido_em is null; if a.id is null then raise exception 'Lançamento não encontrado.'; end if;
  perform fin_livre(a.origem);
  if a.ref_origem = 'VENDA' then raise exception 'Lançamento de venda: cancele ou mude pela venda.'; end if;
  for r in select * from fin_lancamentos where id = p_id
           or (coalesce((p->>'proximas')::boolean, false) and a.recorrencia_id is not null and recorrencia_id = a.recorrencia_id and rec_n > a.rec_n and excluido_em is null) loop
    if exists (select 1 from fin_baixas b join fin_parcelas pp on pp.id = b.parcela_id where pp.lancamento_id = r.id and b.estornada_em is null) then
      if r.id = p_id then raise exception 'Tem pagamento informado: estorne a baixa antes de excluir.'; end if;
      continue;
    end if;
    update fin_lancamentos set excluido_em = now(), excluido_por = fin_eu(), excluido_motivo = nullif(trim(p->>'motivo'), '') where id = r.id;
    update fin_dda set situacao = 'encontrado', parcela_id = null where parcela_id in (select id from fin_parcelas where lancamento_id = r.id);
    v_n := v_n + 1;
  end loop;
  perform fin_ev('fin.lancamento.excluido', p_id::text, a.valor, jsonb_build_object('descricao', a.descricao, 'tipo', a.tipo, 'quantos', v_n, 'motivo', p->>'motivo'));
  return jsonb_build_object('excluidos', v_n);
end $$;

-- renegociar parcelas a receber: elas ficam "renegociadas" (baixa sem dinheiro) e nasce um lançamento novo com as parcelas combinadas
create function public.fin2_renegociar(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_ids uuid[] := array(select jsonb_array_elements_text(p->'parcelas')::uuid); v_tot numeric(14,2); v_l uuid; r record; v_pessoa text; v_novo jsonb; v_cat uuid;
begin
  perform fin_exige();
  if coalesce(array_length(v_ids, 1), 0) = 0 then raise exception 'Escolha as parcelas.'; end if;
  if exists (select 1 from fin_parcelas_v where id = any(v_ids) and (tipo <> 'receita' or saldo <= 0)) or (select count(*) from fin_parcelas_v where id = any(v_ids)) <> array_length(v_ids, 1) then
    raise exception 'Só parcelas a receber em aberto.'; end if;
  select sum(saldo), min(pessoa_nome) into v_tot, v_pessoa from fin_parcelas_v where id = any(v_ids);
  for r in select * from fin_parcelas_v where id = any(v_ids) loop perform fin_livre(r.origem); end loop;
  v_cat := coalesce(nullif(p->>'categoria_id', '')::uuid, (select r2.categoria_id from fin_rateio r2 where r2.categoria_id is not null
              and r2.lancamento_id in (select lancamento_id from fin_parcelas_v where id = any(v_ids)) group by 1 order by sum(r2.valor) desc limit 1));
  v_novo := fin2_lancamento_criar(jsonb_build_object('tipo', 'receita', 'valor', v_tot, 'descricao', coalesce(nullif(trim(p->>'descricao'), ''), 'Renegociação'),
              'pessoa_nome', v_pessoa, 'competencia', fin_hoje(), 'categoria_id', v_cat,
              'condicao', jsonb_build_object('modo', case when coalesce((p->>'n')::int, 1) > 1 then 'parcelado' else 'avista' end, 'n', coalesce((p->>'n')::int, 1),
                            'vencimento', coalesce(nullif(p->>'vencimento', ''), (fin_hoje() + 30)::text), 'intervalo', coalesce(p->>'intervalo', '30'), 'conta_id', p->>'conta_id')));
  v_l := (v_novo->>'id')::uuid;
  -- sem categoria escolhida: o rateio segue o das originais, proporcional ao total renegociado
  if nullif(p->>'categoria_id', '') is null and exists (select 1 from fin_rateio r2 where r2.lancamento_id in (select lancamento_id from fin_parcelas_v where id = any(v_ids))) then
    delete from fin_rateio where lancamento_id = v_l;
    insert into fin_rateio (lancamento_id, categoria_id, centro_id, valor)
    select v_l, r2.categoria_id, r2.centro_id, sum(r2.valor) from fin_rateio r2
     where r2.lancamento_id in (select lancamento_id from fin_parcelas_v where id = any(v_ids)) group by 2, 3;
    perform fin_rateio_ajusta(v_l);
  end if;
  update fin_lancamentos set fora_competencia = true, renegocia = to_jsonb(v_ids), ref_origem = 'RENEGOCIACAO' where id = v_l;
  for r in select * from fin_parcelas_v where id = any(v_ids) loop
    perform fin2_baixar(r.id, jsonb_build_object('tipo', 'renegociacao', 'valor', r.saldo, 'obs', 'Renegociada no lançamento ' || v_l));
    insert into fin_cobranca (parcela_id, acao, obs, usuario) values (r.id, 'renegociada', v_l::text, fin_eu());
  end loop;
  return jsonb_build_object('id', v_l, 'total', v_tot);
end $$;

create function public.fin2_cobranca_registrar(p_parcela uuid, p_obs text) returns void language plpgsql security definer set search_path = public as $$
declare a fin_parcelas_v;
begin
  perform fin_exige();
  select * into a from fin_parcelas_v where id = p_parcela; if a.id is null then raise exception 'Parcela não encontrada.'; end if;
  insert into fin_cobranca (parcela_id, acao, obs, usuario) values (p_parcela, 'contato', nullif(trim(p_obs), ''), fin_eu());
  perform fin_ev('fin.cobranca.contato', p_parcela::text, a.saldo, jsonb_build_object('lancamento_id', a.lancamento_id, 'descricao', a.descricao, 'pessoa', a.pessoa_nome, 'obs', p_obs));
end $$;

-- ações em lote sobre parcelas: pagar (total), agendar, desagendar, vencimento/previsão, conta
create function public.fin2_lote(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_ok int := 0; v_erros jsonb := '[]'::jsonb; v_acao text := p->>'acao'; a fin_parcelas_v;
begin
  perform fin_exige();
  for v_id in select jsonb_array_elements_text(p->'ids')::uuid loop
    begin
      select * into a from fin_parcelas_v where id = v_id;
      if v_acao = 'pagar' then perform fin2_baixar(v_id, jsonb_build_object('data', coalesce(p->>'data', fin_hoje()::text), 'conta_id', p->>'conta_id'));
      elsif v_acao = 'agendar' then perform fin2_parcela_editar(v_id, '{"agendado": true}');
      elsif v_acao = 'desagendar' then perform fin2_parcela_editar(v_id, '{"agendado": false}');
      elsif v_acao = 'datas' then perform fin2_parcela_editar(v_id, (p->'campos') - 'valor' - 'conta_id');
      elsif v_acao = 'conta' then perform fin2_parcela_editar(v_id, jsonb_build_object('conta_id', p->>'conta_id'));
      else raise exception 'Ação desconhecida.'; end if;
      v_ok := v_ok + 1;
    exception when others then
      v_erros := v_erros || jsonb_build_object('id', v_id, 'descricao', a.descricao, 'erro', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('feitos', v_ok, 'erros', v_erros);
end $$;

create function public.fin2_transferir(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare d fin_transferencias;
begin
  perform fin_exige();
  if round(fin_num(p, 'valor'), 2) <= 0 then raise exception 'Informe o valor.'; end if;
  if nullif(p->>'conta_origem', '') is null or nullif(p->>'conta_destino', '') is null then raise exception 'Escolha as duas contas.'; end if;
  if p->>'conta_origem' = p->>'conta_destino' then raise exception 'A conta de origem e a de destino têm que ser diferentes.'; end if;
  if (select count(*) from fin_contas where id in ((p->>'conta_origem')::uuid, (p->>'conta_destino')::uuid) and ativo) <> 2 then raise exception 'Conta inativa ou não encontrada.'; end if;
  insert into fin_transferencias (data, valor, conta_origem, conta_destino, descricao, criado_por)
  values (coalesce(nullif(p->>'data', '')::date, fin_hoje()), round(fin_num(p, 'valor'), 2), (p->>'conta_origem')::uuid, (p->>'conta_destino')::uuid,
          nullif(trim(p->>'descricao'), ''), fin_eu()) returning * into d;
  perform fin_ev('fin.transferencia.criada', d.id::text, d.valor, jsonb_build_object('descricao', d.descricao, 'de', (select nome from fin_contas where id = d.conta_origem),
                 'para', (select nome from fin_contas where id = d.conta_destino), 'data', d.data));
  return to_jsonb(d);
end $$;

create function public.fin2_transferencia_excluir(p_id uuid, p_motivo text) returns void language plpgsql security definer set search_path = public as $$
declare d fin_transferencias;
begin
  perform fin_exige();
  select * into d from fin_transferencias where id = p_id and excluido_em is null; if d.id is null then raise exception 'Transferência não encontrada.'; end if;
  perform fin_livre(d.origem);
  if exists (select 1 from fin_conc where transferencia_id = p_id and desfeito_em is null) then raise exception 'Está conciliada com o banco: desfaça a conciliação antes.'; end if;
  update fin_transferencias set excluido_em = now(), excluido_por = fin_eu(), excluido_motivo = nullif(trim(p_motivo), '') where id = p_id;
  perform fin_ev('fin.transferencia.excluida', p_id::text, d.valor, jsonb_build_object('descricao', d.descricao, 'motivo', p_motivo));
end $$;

-- conciliar uma linha do banco: com parcela aberta (cria a baixa), baixa já feita, transferência, ou lançamento/transferência novos
create function public.fin2_conciliar(p_banco uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare b fin_banco; v_alvo uuid := nullif(p->>'id', '')::uuid; v_tipo text := p->>'tipo'; v_baixa uuid; v_criou boolean := false; a fin_parcelas_v;
        m record; t fin_transferencias; v_novo jsonb;
begin
  perform fin_exige();
  select * into b from fin_banco where id = p_banco for update; if b.id is null then raise exception 'Linha do banco não encontrada.'; end if;
  if exists (select 1 from fin_conc where banco_id = p_banco and desfeito_em is null) then raise exception 'Esta linha do banco já está conciliada.'; end if;
  if v_tipo = 'parcela' then
    select * into a from fin_parcelas_v where id = v_alvo; if a.id is null then raise exception 'Parcela não encontrada.'; end if;
    if (a.tipo <> case when b.valor > 0 then 'receita' else 'despesa' end) then raise exception 'Entrada no banco só concilia com receita; saída, com despesa.'; end if;
    v_baixa := (fin2_baixar(v_alvo, jsonb_build_object('data', b.data, 'conta_id', b.conta_id, 'valor', abs(b.valor), 'origem', 'conciliacao',
                 'obs', 'Conciliado com o banco: ' || coalesce(b.descricao, '')))->>'baixa_id')::uuid;
    v_criou := true;
  elsif v_tipo = 'baixa' then
    select * into m from fin_mov where baixa_id = v_alvo; if not found then raise exception 'Pagamento não encontrado.'; end if;
    if m.conta_id <> b.conta_id then raise exception 'O pagamento é de outra conta.'; end if;
    if m.valor <> b.valor then raise exception 'Valores diferentes: banco % e app %.', b.valor, m.valor; end if;
    v_baixa := v_alvo;
  elsif v_tipo = 'transferencia' then
    select * into t from fin_transferencias where id = v_alvo and excluido_em is null; if t.id is null then raise exception 'Transferência não encontrada.'; end if;
    if t.valor <> abs(b.valor) or (b.valor < 0 and t.conta_origem <> b.conta_id) or (b.valor > 0 and t.conta_destino <> b.conta_id) then
      raise exception 'A transferência não bate com esta linha do banco (valor ou conta).'; end if;
    insert into fin_conc (banco_id, transferencia_id, lado, criado_por, automatica) values (p_banco, v_alvo, case when b.valor < 0 then 'saida' else 'entrada' end, fin_eu(), coalesce((p->>'automatica')::boolean, false));
    perform fin_ev('fin.conciliada', p_banco::text, abs(b.valor), jsonb_build_object('banco', b.descricao, 'data', b.data, 'transferencia_id', v_alvo));
    return jsonb_build_object('ok', true);
  elsif v_tipo = 'novo' then
    v_novo := fin2_lancamento_criar(coalesce(p->'lancamento', '{}'::jsonb) || jsonb_build_object('tipo', case when b.valor > 0 then 'receita' else 'despesa' end, 'valor', abs(b.valor),
                'condicao', jsonb_build_object('modo', 'avista', 'vencimento', b.data, 'conta_id', b.conta_id)));
    select id into v_alvo from fin_parcelas where lancamento_id = (v_novo->>'id')::uuid;
    v_baixa := ((fin2_baixar(v_alvo, jsonb_build_object('data', b.data, 'conta_id', b.conta_id, 'origem', 'conciliacao', 'obs', 'Criado na conciliação')))->>'baixa_id')::uuid;
    v_criou := true;
  elsif v_tipo = 'nova_transferencia' then
    t := null;
    select * into t from fin_transferencias where id = ((fin2_transferir(jsonb_build_object('data', b.data, 'valor', abs(b.valor), 'descricao', coalesce(p->>'descricao', b.descricao),
            'conta_origem', case when b.valor < 0 then b.conta_id::text else p->>'outra_conta' end,
            'conta_destino', case when b.valor > 0 then b.conta_id::text else p->>'outra_conta' end)))->>'id')::uuid;
    insert into fin_conc (banco_id, transferencia_id, lado, criado_por) values (p_banco, t.id, case when b.valor < 0 then 'saida' else 'entrada' end, fin_eu());
    perform fin_ev('fin.conciliada', p_banco::text, abs(b.valor), jsonb_build_object('banco', b.descricao, 'data', b.data, 'transferencia_id', t.id));
    return jsonb_build_object('ok', true, 'transferencia_id', t.id);
  else
    raise exception 'Escolha com o que conciliar.';
  end if;
  insert into fin_conc (banco_id, baixa_id, criou_baixa, automatica, criado_por) values (p_banco, v_baixa, v_criou, coalesce((p->>'automatica')::boolean, false), fin_eu());
  perform fin_ev('fin.conciliada', p_banco::text, abs(b.valor), jsonb_build_object('banco', b.descricao, 'data', b.data, 'baixa_id', v_baixa, 'criou_baixa', v_criou,
                 'automatica', coalesce((p->>'automatica')::boolean, false)));
  return jsonb_build_object('ok', true, 'baixa_id', v_baixa);
end $$;

create function public.fin2_desconciliar(p_banco uuid, p_motivo text) returns void language plpgsql security definer set search_path = public as $$
declare k fin_conc;
begin
  perform fin_exige();
  select * into k from fin_conc where banco_id = p_banco and desfeito_em is null; if k.id is null then raise exception 'Esta linha não está conciliada.'; end if;
  update fin_conc set desfeito_em = now(), desfeito_por = fin_eu() where id = k.id;
  if k.criou_baixa then perform fin2_baixa_estornar(k.baixa_id, coalesce(nullif(trim(p_motivo), ''), 'Conciliação desfeita')); end if;
  perform fin_ev('fin.conciliacao.desfeita', p_banco::text, null, jsonb_build_object('baixa_id', k.baixa_id, 'transferencia_id', k.transferencia_id,
                 'estornou', k.criou_baixa, 'motivo', p_motivo));
end $$;

create function public.fin2_banco_arquivar(p_banco uuid, p_arquivar boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  perform fin_exige();
  if p_arquivar and exists (select 1 from fin_conc where banco_id = p_banco and desfeito_em is null) then raise exception 'Linha conciliada não se arquiva.'; end if;
  update fin_banco set arquivado = p_arquivar where id = p_banco;
  perform fin_ev(case when p_arquivar then 'fin.banco.arquivado' else 'fin.banco.desarquivado' end, p_banco::text, null, '{}'::jsonb);
end $$;

-- importar o extrato (as linhas já lidas do arquivo OFX no app). O mesmo FITID na mesma conta não entra de novo.
-- Depois concilia sozinho o que tem uma única parcela exata (mesmo valor e mesma data), se ligado em Configurações.
create function public.fin2_ofx_importar(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_conta uuid := (p->>'conta_id')::uuid; r jsonb; v_novos int := 0; v_rep int := 0; v_auto int := 0; v_id uuid; c fin_config; v_alvo uuid; v_n int; bl fin_banco;
begin
  perform fin_exige();
  if not exists (select 1 from fin_contas where id = v_conta) then raise exception 'Escolha a conta do extrato.'; end if;
  if not fin_cabe() then raise exception 'O banco está perto do limite do plano grátis: o extrato não foi importado.'; end if;
  if jsonb_array_length(coalesce(p->'linhas', '[]'::jsonb)) > 5000 then raise exception 'Extrato grande demais (mais de 5.000 linhas): importe um período menor.'; end if;
  select * into c from fin_config where id = 1;
  for r in select * from jsonb_array_elements(coalesce(p->'linhas', '[]'::jsonb)) loop
    if round(fin_num(r, 'valor'), 2) = 0 or nullif(r->>'data', '') is null then continue; end if;
    insert into fin_banco (conta_id, fitid, data, valor, descricao, doc, arquivo, importado_por)
    values (v_conta, coalesce(nullif(trim(r->>'fitid'), ''), md5(concat_ws('|', r->>'data', r->>'valor', r->>'descricao', r->>'seq'))), (r->>'data')::date,
            round(fin_num(r, 'valor'), 2), nullif(trim(r->>'descricao'), ''), nullif(trim(r->>'doc'), ''), nullif(p->>'arquivo', ''), fin_eu())
    on conflict (conta_id, fitid) do nothing returning id into v_id;
    if v_id is null then v_rep := v_rep + 1; continue; end if;
    v_novos := v_novos + 1;
    if c.conc_exata then
      select * into bl from fin_banco where id = v_id;
      select count(*), min(m.baixa_id::text)::uuid into v_n, v_alvo from fin_mov m
       where m.baixa_id is not null and m.conta_id = v_conta and m.valor = bl.valor and m.data = bl.data
         and not exists (select 1 from fin_conc k where k.baixa_id = m.baixa_id and k.desfeito_em is null);
      if v_n = 1 then perform fin2_conciliar(v_id, jsonb_build_object('tipo', 'baixa', 'id', v_alvo, 'automatica', true)); v_auto := v_auto + 1; v_id := null; continue; end if;
      if v_n > 1 then v_id := null; continue; end if;
      select count(*), min(v.id::text)::uuid into v_n, v_alvo from fin_parcelas_v v
       where v.saldo = abs(bl.valor) and v.tipo = case when bl.valor > 0 then 'receita' else 'despesa' end
         and (v.conta_id is null or v.conta_id = v_conta) and (coalesce(v.previsao, v.vencimento) = bl.data or v.vencimento = bl.data)
         and not (v.origem = 'conta_azul' and c.fonte = 'conta_azul');
      if v_n = 1 then perform fin2_conciliar(v_id, jsonb_build_object('tipo', 'parcela', 'id', v_alvo, 'automatica', true)); v_auto := v_auto + 1; end if;
    end if;
    v_id := null;
  end loop;
  perform fin_ev('fin.ofx.importado', v_conta::text, null, jsonb_build_object('arquivo', p->>'arquivo', 'novos', v_novos, 'repetidos', v_rep, 'automaticas', v_auto));
  return jsonb_build_object('novos', v_novos, 'repetidos', v_rep, 'automaticas', v_auto);
end $$;

create function public.fin2_dda_ocultar(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  perform fin_exige();
  update fin_dda set situacao = case when coalesce((p->>'ocultar')::boolean, true) then 'oculto' else 'encontrado' end
   where id::text in (select jsonb_array_elements_text(p->'ids')) and situacao <> 'vinculado';
  get diagnostics v_n = row_count;
  perform fin_ev('fin.dda.ocultado', null, null, jsonb_build_object('ids', p->'ids', 'ocultar', coalesce((p->>'ocultar')::boolean, true)));
  return jsonb_build_object('feitos', v_n);
end $$;

-- ===== espelho da cópia do Conta Azul (ca_registros) =====
-- origem = 'conta_azul', ext_id = id do Conta Azul. Atualiza só o que mudou. O que sumiu de lá fica marcado como excluído (não apaga).
-- O que o app guarda por conta própria (saldo inicial e conta padrão) não é sobrescrito.
create function public.fin2_espelho_ca() returns jsonb language plpgsql security definer set search_path = public as $$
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
         coalesce(fin_num(l.dados, 'total', null), fin_num(d.dados, 'valor_total_liquido', null), 0) valor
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
  delete from fin_rateio r using _r where r.lancamento_id = _r.lid
     and coalesce((select jsonb_agg(jsonb_build_object('c', categoria_id, 'cc', centro_id, 'v', valor) order by categoria_id::text) from fin_rateio x where x.lancamento_id = _r.lid), '[]')
         is distinct from (select jsonb_agg(e order by e->>'c') from jsonb_array_elements(_r.want) e);
  insert into fin_rateio (lancamento_id, categoria_id, centro_id, valor)
  select _r.lid, (e->>'c')::uuid, (e->>'cc')::uuid, (e->>'v')::numeric from _r, jsonb_array_elements(_r.want) e
   where not exists (select 1 from fin_rateio x where x.lancamento_id = _r.lid);
  get diagnostics n4 = row_count;
  -- o rateio do evento é do lançamento inteiro; se o app tem só parte das parcelas, ajusta ao valor que tem
  perform fin_rateio_ajusta(lid) from _r where (select sum(valor) from fin_rateio where lancamento_id = _r.lid) is distinct from _r.valor;

  -- baixas do detalhe; perda; e, sem detalhe, o "pago" da lista com data aproximada (sai quando o detalhe chega)
  insert into fin_baixas (ext_id, parcela_id, tipo, origem, data, conta_id, valor, juros, multa, desconto, taxa, forma, obs)
  select b->>'id', p.id, 'pagamento', 'conta_azul', (b->>'data_pagamento')::date, (select id from fin_contas where ext_id = b->'conta_financeira'->>'id'),
         greatest(0.01, fin_num(b->'valor_composicao', 'valor_bruto') - greatest(0, fin_num(b->'valor_composicao', 'juros')) - greatest(0, fin_num(b->'valor_composicao', 'multa'))
                        + greatest(0, fin_num(b->'valor_composicao', 'desconto'))),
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
  select 'lista:' || x.pid, p.id, 'pagamento', 'conta_azul', coalesce(nullif(left(x.ld->>'data_alteracao', 10), '')::date, x.venc), round(fin_num(x.ld, 'pago'), 2),
         'Data aproximada: o detalhe deste pagamento ainda não veio do Conta Azul'
    from _p x join fin_parcelas p on p.ext_id = x.pid where x.dd is null and fin_num(x.ld, 'pago') > 0
  on conflict (ext_id) do update set valor = excluded.valor, data = excluded.data where (fin_baixas.valor, fin_baixas.data) is distinct from (excluded.valor, excluded.data);
  -- baixa do Conta Azul que sumiu de lá (estornada lá) ou provisória que já tem o detalhe: estornada aqui também (fica guardada)
  update fin_baixas b set estornada_em = now(), estorno_motivo = case when b.ext_id like 'lista:%' then 'Detalhe chegou do Conta Azul' else 'Estornada no Conta Azul' end
   where b.origem = 'conta_azul' and b.estornada_em is null and b.tipo = 'pagamento' and (
         (b.ext_id like 'lista:%' and exists (select 1 from _p where 'lista:' || pid = b.ext_id and dd is not null))
      or (b.ext_id not like 'lista:%' and b.ext_id not like 'perda:%' and not exists (select 1 from _b where _b.id = b.ext_id)));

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

-- quem pode chamar: só usuários logados, e só as fin2_* (cada uma confere se é da gestão). Em produção a 031 entrou sem o revoke das auxiliares; a 032 completou.
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and (p.proname like 'fin2\_%' or p.proname in ('fin_hoje', 'fin_eu', 'fin_exige', 'fin_ev', 'fin_livre', 'fin_num', 'fin_rateio_ajusta',
                  'fin_rateio_grava', 'fin_parc_json', 'fin_saldo', 'fin_cabe')) loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    -- o Supabase dá EXECUTE a authenticated em toda função nova: as auxiliares (sem conferência da gestão) ficam só para as fin2_*
    if f.sig::text like 'fin2\_%' then execute format('grant execute on function %s to authenticated', f.sig);
    else execute format('revoke execute on function %s from authenticated', f.sig); end if;
  end loop;
end $$;
