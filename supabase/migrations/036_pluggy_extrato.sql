-- 036: extrato do banco direto pelo Pluggy (Open Finance) e categoria lembrada na conciliação (12/12/2026).
-- Precisa da 031 (financeiro próprio). Desenho: docs/FINANCEIRO.md › "Extrato pelo Pluggy" e "Categoria lembrada".
-- SÓ ACRESCENTA tabelas e funções, com duas substituições:
--   fin_exige()     também aceita as funções do servidor (chave secreta service_role), para a busca da noite gravar o extrato;
--                   quem está logado continua precisando ser da gestão.
--   fin2_conciliar  o mesmo corpo da 031, mais uma linha: depois de conciliar com um lançamento, lembra a categoria
--                   (fin_cat_aprende). Desfazer: rodar de novo o corpo da 031 com "create or replace".
-- Não apaga nem muda dado nenhum que já exista. Rodar de novo para no primeiro "create function" sem mudar nada.
-- Horário da noite (pg_cron, só se existirem cron, net e vault): financeiro-pluggy-noite às 06:40 UTC (03:40 em Brasília),
-- depois do espelho do Conta Azul. Desligar: select cron.unschedule('financeiro-pluggy-noite');

-- ===== tabelas =====
-- cada ligação com um banco feita no Pluggy ("item" no Pluggy)
create table if not exists public.fin_pluggy (
  item_id text primary key,
  conector text,
  situacao text,
  erro text,
  banco_atualizado timestamptz,
  ultima_busca timestamptz,
  ultimo_resultado jsonb,
  ligado_em timestamptz not null default now(),
  ligado_por text,
  desligado_em timestamptz,
  desligado_por text
);
-- cada conta do banco dentro da ligação, e para qual conta do app vai o extrato (vazio = não busca)
create table if not exists public.fin_pluggy_contas (
  id text primary key,
  item_id text not null references public.fin_pluggy(item_id),
  nome text,
  numero text,
  subtipo text,
  saldo numeric(14,2),
  saldo_em timestamptz,
  conta_id uuid references public.fin_contas(id),
  desde date,
  ultima_data date,
  atualizado_em timestamptz not null default now()
);
create unique index if not exists fin_pluggy_contas_app on public.fin_pluggy_contas (conta_id) where conta_id is not null;
-- categoria lembrada: a descrição da linha do banco (sem números) → a categoria usada da última vez
create table if not exists public.fin_cat_regras (
  tipo text not null check (tipo in ('receita', 'despesa')),
  chave text not null,
  categoria_id uuid not null references public.fin_categorias(id),
  centro_id uuid references public.fin_centros(id),
  usos int not null default 1,
  exemplo text,
  atualizado_em timestamptz not null default now(),
  atualizado_por text,
  primary key (tipo, chave)
);
alter table public.fin_config add column if not exists pluggy_url text;
alter table public.fin_pluggy enable row level security;
alter table public.fin_pluggy_contas enable row level security;
alter table public.fin_cat_regras enable row level security;
-- sem políticas: ninguém lê nem grava direto; só pelas funções fin2_* (security definer, só gestão).

-- ===== quem pode =====
create or replace function public.fin_exige() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if public.eh_gestao() then return; end if;
  -- funções do servidor (Supabase), com a chave secreta: a busca do extrato da noite
  if auth.uid() is null and coalesce(auth.jwt()->>'role', '') = 'service_role' then return; end if;
  raise exception 'Só a gestão mexe no financeiro.' using errcode = '42501';
end $$;

-- ===== categoria lembrada =====
-- chave: maiúsculas, sem acento, sem números nem sinais. Só vale se sobrar alguma palavra que diga quem é
-- (não só "PIX ENVIADO" ou "PAGAMENTO BOLETO"): senão não lembra nem sugere.
create function public.fin_cat_chave(t text) returns text language plpgsql immutable as $$
declare k text; w text; v_tem boolean := false;
begin
  k := upper(translate(coalesce(t, ''), 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'));
  k := trim(regexp_replace(regexp_replace(k, '[^A-Z]+', ' ', 'g'), '\s+', ' ', 'g'));
  foreach w in array string_to_array(k, ' ') loop
    if length(w) >= 3 and w <> all (array['PIX','TED','DOC','TEF','ENVIADO','ENVIADA','RECEBIDO','RECEBIDA','TRANSF','TRANSFERENCIA','PAGAMENTO','PAGTO',
        'PAG','BOLETO','BOLETOS','COMPRA','COMPRAS','DEBITO','CREDITO','CARTAO','DEPOSITO','SAQUE','TITULO','TIT','CODE','CONTA','PARA','ENTRE',
        'DOS','DAS','REM','DES','ENV','REC','LIQUIDACAO','COBRANCA','QRCODE','AUT','AUTOMATICO','PROGRAMADO','AGENDADO','OUTROS','OUTRA',
        'BCO','BANCO','ELETRONICO','INTERNET','APP','MOBILE','VIA','LTDA','EIRELI','EPP','SA']) then v_tem := true; end if;
  end loop;
  if not v_tem then return null; end if;
  return left(k, 200);
end $$;

-- depois de conciliar a linha do banco com um pagamento: lembra a categoria (a de maior valor no rateio) e o centro de custo
create function public.fin_cat_aprende(p_banco uuid, p_baixa uuid) returns void language plpgsql security definer set search_path = public as $$
declare b fin_banco; v_tipo text; v_chave text; r record; v_antes uuid;
begin
  select * into b from fin_banco where id = p_banco; if b.id is null then return; end if;
  v_chave := fin_cat_chave(b.descricao); if v_chave is null then return; end if;
  select l.tipo, rt.categoria_id, rt.centro_id into r
    from fin_baixas x join fin_parcelas pp on pp.id = x.parcela_id join fin_lancamentos l on l.id = pp.lancamento_id
    join fin_rateio rt on rt.lancamento_id = l.id and rt.categoria_id is not null
   where x.id = p_baixa order by rt.valor desc limit 1;
  if r.categoria_id is null then return; end if;
  v_tipo := case when r.tipo = 'receita' then 'receita' else 'despesa' end;
  select categoria_id into v_antes from fin_cat_regras where tipo = v_tipo and chave = v_chave;
  insert into fin_cat_regras (tipo, chave, categoria_id, centro_id, exemplo, atualizado_por)
  values (v_tipo, v_chave, r.categoria_id, r.centro_id, left(b.descricao, 200), fin_eu())
  on conflict (tipo, chave) do update set categoria_id = excluded.categoria_id, centro_id = excluded.centro_id, exemplo = excluded.exemplo,
     usos = fin_cat_regras.usos + 1, atualizado_em = now(), atualizado_por = excluded.atualizado_por;
  if v_antes is distinct from r.categoria_id then
    perform fin_ev('fin.categoria.lembrada', p_banco::text, null, jsonb_build_object('chave', v_chave, 'tipo', v_tipo, 'categoria_id', r.categoria_id,
                   'centro_id', r.centro_id, 'antes', v_antes, 'banco', b.descricao));
  end if;
end $$;

-- sugestões para as linhas esperando conciliação: {id da linha do banco: {categoria_id, categoria, centro_id, centro, usos}}
create function public.fin2_cat_sugestoes(p jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_conta uuid := (p->>'conta_id')::uuid; v_de date := (p->>'de')::date; v_ate date := (p->>'ate')::date;
begin
  if not eh_gestao() then return null; end if;
  if v_conta is null or v_de is null or v_ate is null or v_ate < v_de or v_ate - v_de > 400 then return null; end if;
  return (select coalesce(jsonb_object_agg(b.id, jsonb_build_object('categoria_id', g.categoria_id, 'categoria', c.nome, 'centro_id', g.centro_id,
                   'centro', cc.nome, 'usos', g.usos)), '{}'::jsonb)
            from fin_banco b
            join fin_cat_regras g on g.tipo = case when b.valor > 0 then 'receita' else 'despesa' end and g.chave = fin_cat_chave(b.descricao)
            join fin_categorias c on c.id = g.categoria_id and c.ativo
            left join fin_centros cc on cc.id = g.centro_id and cc.ativo
           where b.conta_id = v_conta and b.data between v_de and v_ate and not b.arquivado
             and not exists (select 1 from fin_conc k where k.banco_id = b.id and k.desfeito_em is null));
end $$;

-- ===== conciliar (corpo da 031 + lembrar a categoria) =====
create or replace function public.fin2_conciliar(p_banco uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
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
  perform fin_cat_aprende(p_banco, v_baixa);
  return jsonb_build_object('ok', true, 'baixa_id', v_baixa);
end $$;

-- ===== Pluggy =====
create function public.fin2_pluggy_estado() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not eh_gestao() and not (auth.uid() is null and coalesce(auth.jwt()->>'role', '') = 'service_role') then return null; end if;
  return jsonb_build_object(
    'itens', (select coalesce(jsonb_agg(jsonb_build_object('item_id', i.item_id, 'conector', i.conector, 'situacao', i.situacao, 'erro', i.erro,
                'banco_atualizado', i.banco_atualizado, 'ultima_busca', i.ultima_busca, 'ultimo_resultado', i.ultimo_resultado, 'ligado_em', i.ligado_em,
                'contas', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'numero', c.numero, 'subtipo', c.subtipo, 'saldo', c.saldo,
                              'saldo_em', c.saldo_em, 'conta_id', c.conta_id, 'conta', a.nome, 'desde', c.desde, 'ultima_data', c.ultima_data) order by c.nome), '[]'::jsonb)
                             from fin_pluggy_contas c left join fin_contas a on a.id = c.conta_id where c.item_id = i.item_id)) order by i.ligado_em), '[]'::jsonb)
              from fin_pluggy i where i.desligado_em is null));
end $$;

-- a função "pluggy" grava a ligação e as contas que o banco mostrou. p = {item_id, conector, situacao, erro, banco_atualizado, url, contas: [{id, nome, numero, subtipo, saldo}]}
create function public.fin2_pluggy_salvar(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_item text := nullif(trim(p->>'item_id'), ''); r jsonb; v_novo boolean; v_n int := 0;
begin
  perform fin_exige();
  if v_item is null then raise exception 'Ligação sem identificação.'; end if;
  select not exists (select 1 from fin_pluggy where item_id = v_item and desligado_em is null) into v_novo;
  insert into fin_pluggy (item_id, conector, situacao, erro, banco_atualizado, ligado_por)
  values (v_item, p->>'conector', p->>'situacao', nullif(p->>'erro', ''), nullif(p->>'banco_atualizado', '')::timestamptz, fin_eu())
  on conflict (item_id) do update set conector = coalesce(excluded.conector, fin_pluggy.conector), situacao = excluded.situacao, erro = excluded.erro,
     banco_atualizado = coalesce(excluded.banco_atualizado, fin_pluggy.banco_atualizado),
     desligado_em = null, desligado_por = null;
  for r in select * from jsonb_array_elements(coalesce(p->'contas', '[]'::jsonb)) loop
    if nullif(r->>'id', '') is null then continue; end if;
    insert into fin_pluggy_contas (id, item_id, nome, numero, subtipo, saldo, saldo_em)
    values (r->>'id', v_item, r->>'nome', r->>'numero', r->>'subtipo', round(fin_num(r, 'saldo'), 2), now())
    on conflict (id) do update set item_id = excluded.item_id, nome = excluded.nome, numero = excluded.numero, subtipo = excluded.subtipo,
       saldo = excluded.saldo, saldo_em = excluded.saldo_em, atualizado_em = now();
    v_n := v_n + 1;
  end loop;
  if nullif(p->>'url', '') like 'https://%' then update fin_config set pluggy_url = p->>'url' where id = 1; end if;
  if v_novo then perform fin_ev('fin.pluggy.ligado', v_item, v_n, jsonb_build_object('conector', p->>'conector', 'contas', v_n)); end if;
  return jsonb_build_object('ok', true, 'novo', v_novo, 'contas', v_n);
end $$;

-- escolher para qual conta do app vai o extrato de uma conta do banco. p = {id, conta_id (vazio = não buscar), desde}
create function public.fin2_pluggy_conta(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare c fin_pluggy_contas; v_conta uuid := nullif(p->>'conta_id', '')::uuid; v_desde date := nullif(p->>'desde', '')::date;
begin
  perform fin_exige();
  select * into c from fin_pluggy_contas where id = p->>'id'; if c.id is null then raise exception 'Conta do banco não encontrada.'; end if;
  if v_conta is not null and not exists (select 1 from fin_contas where id = v_conta and ativo) then raise exception 'Conta do app inativa ou não encontrada.'; end if;
  if v_conta is not null and exists (select 1 from fin_pluggy_contas where conta_id = v_conta and id <> c.id) then
    raise exception 'Essa conta do app já recebe o extrato de outra conta do banco.'; end if;
  if v_desde is not null and (v_desde > fin_hoje() or v_desde < fin_hoje() - 365) then raise exception 'Escolha uma data de até 1 ano atrás.'; end if;
  update fin_pluggy_contas set conta_id = v_conta, desde = coalesce(v_desde, desde, fin_hoje() - 30), atualizado_em = now() where id = c.id;
  perform fin_ev('fin.pluggy.conta', c.id, null, jsonb_build_object('nome', c.nome, 'de', c.conta_id, 'para', v_conta, 'desde', coalesce(v_desde, c.desde, fin_hoje() - 30)));
  return jsonb_build_object('ok', true);
end $$;

-- desligar: o extrato para de vir. O que já veio fica (com as conciliações).
create function public.fin2_pluggy_desligar(p_item text, p_motivo text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform fin_exige();
  update fin_pluggy set desligado_em = now(), desligado_por = fin_eu() where item_id = p_item and desligado_em is null;
  if not found then raise exception 'Ligação não encontrada.'; end if;
  update fin_pluggy_contas set conta_id = null, atualizado_em = now() where item_id = p_item;
  perform fin_ev('fin.pluggy.desligado', p_item, null, jsonb_build_object('motivo', p_motivo));
end $$;

-- o extrato que a função "pluggy" trouxe de uma conta do banco. p = {id (conta do banco), linhas: [{fitid, data, valor, descricao}], ate}
-- Grava com a mesma regra do OFX (o mesmo FITID na mesma conta não entra de novo, concilia sozinho o que é exato).
create function public.fin2_pluggy_importar(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare c fin_pluggy_contas; v_res jsonb; v_max date;
begin
  perform fin_exige();
  select * into c from fin_pluggy_contas where id = p->>'id'; if c.id is null then raise exception 'Conta do banco não encontrada.'; end if;
  if c.conta_id is null then raise exception 'Escolha para qual conta do app vai o extrato.'; end if;
  if exists (select 1 from fin_pluggy where item_id = c.item_id and desligado_em is not null) then raise exception 'Esta ligação com o banco foi desligada.'; end if;
  v_res := fin2_ofx_importar(jsonb_build_object('conta_id', c.conta_id, 'arquivo', 'Pluggy: ' || coalesce(c.nome, 'banco'), 'linhas', coalesce(p->'linhas', '[]'::jsonb)));
  select max((x->>'data')::date) into v_max from jsonb_array_elements(coalesce(p->'linhas', '[]'::jsonb)) x where nullif(x->>'data', '') is not null;
  update fin_pluggy_contas set ultima_data = greatest(ultima_data, v_max), atualizado_em = now() where id = c.id;
  return v_res || jsonb_build_object('conta_id', c.conta_id);
end $$;

-- resultado da busca de uma ligação (situação do banco, erro, quantas linhas novas)
create function public.fin2_pluggy_resultado(p jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  perform fin_exige();
  update fin_pluggy set ultima_busca = now(), situacao = coalesce(p->>'situacao', situacao), erro = nullif(p->>'erro', ''),
         banco_atualizado = coalesce(nullif(p->>'banco_atualizado', '')::timestamptz, banco_atualizado), ultimo_resultado = p->'resultado'
   where item_id = p->>'item_id';
  if coalesce((p->'resultado'->>'novos')::int, 0) > 0 or nullif(p->>'erro', '') is not null then
    perform fin_ev('fin.pluggy.buscado', p->>'item_id', coalesce((p->'resultado'->>'novos')::numeric, 0), p->'resultado' || jsonb_build_object('erro', p->>'erro'));
  end if;
end $$;

-- ===== busca da noite =====
-- confere o segredo do agendador (guardado no Vault com o nome pluggy_cron)
create function public.fin_pluggy_cron_confere(segredo text) returns boolean language plpgsql stable security definer set search_path = public as $$
declare s text;
begin
  if segredo is null or length(segredo) < 20 or to_regclass('vault.decrypted_secrets') is null then return false; end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = ''pluggy_cron''' into s;
  return s is not null and s = segredo;
end $$;

-- chama a função "pluggy" (só se houver ligação ativa com conta escolhida e o endereço já estiver guardado)
create function public.fin_pluggy_noite() returns void language plpgsql security definer set search_path = public as $$
declare u text; s text;
begin
  select pluggy_url into u from fin_config where id = 1;
  if u is null or u not like 'https://%' or to_regclass('vault.decrypted_secrets') is null then return; end if;
  if not exists (select 1 from fin_pluggy_contas c join fin_pluggy i on i.item_id = c.item_id and i.desligado_em is null where c.conta_id is not null) then return; end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = ''pluggy_cron''' into s;
  if s is null then return; end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 150000)'
    using u, jsonb_build_object('Content-Type', 'application/json', 'x-agendador', s), jsonb_build_object('modo', 'buscar');
end $$;

revoke execute on function public.fin_cat_chave(text), public.fin_cat_aprende(uuid, uuid), public.fin_pluggy_cron_confere(text), public.fin_pluggy_noite()
  from public, anon, authenticated;
revoke execute on function public.fin2_cat_sugestoes(jsonb), public.fin2_pluggy_estado(), public.fin2_pluggy_salvar(jsonb), public.fin2_pluggy_conta(jsonb),
  public.fin2_pluggy_desligar(text, text), public.fin2_pluggy_importar(jsonb), public.fin2_pluggy_resultado(jsonb) from public, anon;
grant execute on function public.fin2_cat_sugestoes(jsonb), public.fin2_pluggy_estado(), public.fin2_pluggy_salvar(jsonb), public.fin2_pluggy_conta(jsonb),
  public.fin2_pluggy_desligar(text, text), public.fin2_pluggy_importar(jsonb), public.fin2_pluggy_resultado(jsonb) to authenticated;

-- segredo do agendador (gerado aqui, ninguém vê) e horário da noite: só onde existem vault, cron e net.
-- As funções do servidor (service_role) chamam as fin2_pluggy_* e conferem o agendador.
do $$ declare v_n int; begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.fin_pluggy_cron_confere(text), public.fin2_pluggy_estado(), public.fin2_pluggy_salvar(jsonb),
      public.fin2_pluggy_importar(jsonb), public.fin2_pluggy_resultado(jsonb) to service_role;
  end if;
  -- (por execute: onde não há vault nem cron, como no teste, o resto roda igual)
  if to_regclass('vault.secrets') is not null then
    execute 'select count(*) from vault.secrets where name = ''pluggy_cron''' into v_n;
    if v_n = 0 then
      execute 'select vault.create_secret($1, ''pluggy_cron'')' using replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    end if;
  end if;
  if to_regclass('cron.job') is not null and to_regnamespace('net') is not null then
    execute 'select count(*) from cron.job where jobname = ''financeiro-pluggy-noite''' into v_n;
    if v_n = 0 then
      execute 'select cron.schedule(''financeiro-pluggy-noite'', ''40 6 * * *'', ''select public.fin_pluggy_noite()'')';
    end if;
  end if;
end $$;
