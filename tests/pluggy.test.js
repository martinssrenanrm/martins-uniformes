// Teste: extrato do banco pelo Pluggy e categoria lembrada na conciliação (migração 036, função "pluggy" do Supabase,
// Financeiro › Contas e conciliação). Pluggy falso: não precisa de rede nem da chave de verdade.
// Banco: ligar, escolher a conta do app, buscar (só o que foi lançado de vez, saída negativa, quem pagou/recebeu na descrição),
// buscar de novo sem duplicar, conciliação automática, banco que pede senha de novo, desligar, busca da noite com a chave do servidor,
// permissões; categoria lembrada: aprende ao conciliar, sugere na próxima linha parecida, troca quando a pessoa muda, não lembra o genérico.
// Rodar: PGLITE=<pasta com node_modules/@electric-sql/pglite> NODE_PATH=$(npm root -g) node tests/pluggy.test.js   (PRINTS=<pasta> guarda os prints)
const fs=require('fs'),path=require('path');const {pathToFileURL}=require('url');
const R=path.resolve(__dirname,'..');let falhas=0;const ok=(c,m,d)=>{console.log((c?'  ✔ ':'  ✘ ')+m+(!c&&d!==undefined?'\n      '+String(typeof d==='string'?d:JSON.stringify(d)).slice(0,500):''));if(!c)falhas++};
const MIG=n=>fs.readFileSync(path.join(R,'supabase/migrations',fs.readdirSync(path.join(R,'supabase/migrations')).find(f=>f.startsWith(n))),'utf8');
const AGORA=Date.parse('2026-12-10T13:00:00Z');
const pegaPG=()=>{for(const d of [process.env.PGLITE,...(process.env.NODE_PATH||'').split(path.delimiter)].filter(Boolean)){try{return require(require.resolve('@electric-sql/pglite',{paths:[d,path.join(d,'node_modules')]}))}catch(e){}}return null};

async function novoBanco(PG){const db=new PG.PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select case when auth.jwt()->>'email' is null then null else '00000000-0000-0000-0000-000000000001'::uuid end $$;
    create table public.docs (path text primary key, col text generated always as (split_part(path, '/', 1)) stored, data jsonb not null);
    create function public.eh_gestao() returns boolean language sql stable security definer set search_path = public as $$
      select exists (select 1 from public.docs where col = 'usuarios' and data->>'perfil' = 'gestao' and lower(data->>'email') = lower(coalesce(auth.jwt()->>'email', ''))) $$;
    create table public.eventos (id uuid primary key, ts timestamptz not null, reg timestamptz, rec timestamptz not null default now(), acao uuid, tipo text not null,
      usuario text, pessoa text, dv text, tela text, ped text, lote text, ref text, de text, para text, q numeric, dur integer, retro boolean not null default false, dados jsonb, v smallint not null default 1, app text);
    create table public.ca_registros(tipo text not null, id text not null, dados jsonb not null, data date, alterado_em timestamptz, sincronizado timestamptz not null default now(), primary key(tipo,id));
    insert into public.docs(path, data) values ('usuarios/ug', '{"perfil":"gestao","email":"gestao@teste.local"}'), ('usuarios/ue', '{"perfil":"escritorio","email":"escritorio@teste.local"}');`);
  for(const n of ['031','032','033','036'])await db.exec(MIG(n));
  await db.exec(`select set_config('request.jwt.claims', '{"email":"gestao@teste.local"}', false), set_config('fin.hoje', '2026-12-10', false)`);
  return db}

// Pluggy falso: guarda o que foi pedido
function pluggyFalso(){
  const st={auth:[],pedidos:[],itens:{},contas:{},tx:{},apagados:[],patch:[]};
  const json=(s,o)=>new Response(s===204?null:JSON.stringify(o),{status:s,headers:{'content-type':'application/json'}});
  const f=async(url,o={})=>{const u=new URL(url);const m=(o.method||'GET').toUpperCase();const b=o.body?JSON.parse(o.body):null;st.pedidos.push(m+' '+u.pathname+u.search);
    if(u.pathname==='/auth'){st.auth.push(b);return b.clientId==='cid'&&b.clientSecret==='csec'?json(200,{apiKey:'ak-1'}):json(401,{message:'bad'})}
    if(o.headers['X-API-KEY']!=='ak-1')return json(403,{message:'sem chave'});
    if(u.pathname==='/connect_token'&&m==='POST'){st.ct=b;return json(200,{accessToken:'ct-'+(b.itemId||'novo')})}
    const mi=u.pathname.match(/^\/items\/([\w-]+)$/);
    if(mi){const it=st.itens[mi[1]];if(!it)return json(404,{message:'not found'});if(m==='DELETE'){delete st.itens[mi[1]];st.apagados.push(mi[1]);return json(204)}
      if(m==='PATCH'){st.patch.push(mi[1]);it.status='UPDATING';return json(200,it)}return json(200,it)}
    if(u.pathname==='/accounts'){return json(200,{results:(st.contas[u.searchParams.get('itemId')]||[]).filter(a=>!u.searchParams.get('type')||a.type===u.searchParams.get('type'))})}
    if(u.pathname==='/transactions'){const all=(st.tx[u.searchParams.get('accountId')]||[]).filter(t=>t.date.slice(0,10)>=u.searchParams.get('from')&&t.date.slice(0,10)<=u.searchParams.get('to'));
      const ps=+u.searchParams.get('pageSize'),pg=+u.searchParams.get('page');return json(200,{results:all.slice((pg-1)*ps,pg*ps),page:pg,total:all.length,totalPages:Math.max(1,Math.ceil(all.length/ps))})}
    return json(404,{message:u.pathname})};
  return {st,f}}

const tx=(id,date,amount,type,description,extra={})=>({id,accountId:'acc-cc',date,amount,type,description,status:'POSTED',...extra});

async function banco(){
  console.log('1) Banco e função (migração 036, Pluggy falso)');
  const sem=MIG('036').replace(/--.*$/gm,'');
  ok(!/\btruncate\b|\bdrop\s+(table|function|view|index|schema|policy|trigger)\b|\bdelete\s+from\b/i.test(sem),'a 036 não apaga nada');
  ok([...sem.matchAll(/create\s+or\s+replace\s+function\s+public\.(\w+)/gi)].map(m=>m[1]).sort().join(',')==='fin2_conciliar,fin_exige','a 036 só substitui fin_exige e fin2_conciliar');
  ok([...sem.matchAll(/\balter\s+table\s+public\.(\w+)/gi)].every(m=>/^fin_/.test(m[1])),'só mexe em tabelas do financeiro');
  const c031=MIG('031'),i=c031.indexOf('create function public.fin2_conciliar('),orig=c031.slice(i,c031.indexOf('end $$;',i));
  const j=sem.indexOf('create or replace function public.fin2_conciliar('),nova=MIG('036').slice(MIG('036').indexOf('create or replace function public.fin2_conciliar('));
  ok(nova.slice(0,nova.indexOf('end $$;')).replace('create or replace','create').replace("  perform fin_cat_aprende(p_banco, v_baixa);\n",'')===orig,'fin2_conciliar: o mesmo corpo da 031, só com a linha que lembra a categoria');
  const PG=pegaPG();if(!PG){console.log('  – pulado: PGlite não instalado (defina PGLITE=<pasta> para testar o SQL)');return}
  const db=await novoBanco(PG);
  let erro2='';try{await db.exec(MIG('036'))}catch(e){erro2=e.message}ok(/already exists/.test(erro2),'rodar a 036 de novo para no primeiro "create function" sem mudar nada');
  const claims=c=>db.exec(`select set_config('request.jwt.claims', '${JSON.stringify(c)}', false)`);
  const GEST={email:'gestao@teste.local'},SRV={role:'service_role'};let atual=GEST;
  const f=async(fn,...a)=>{await claims(atual);return (await db.query(`select public.${fn}(${a.map((x,i)=>'$'+(i+1)).join(',')}) r`,a.map(x=>x!==null&&typeof x==='object'?JSON.stringify(x):x))).rows[0].r};
  const err=async(fn,...a)=>{try{await f(fn,...a);return ''}catch(e){return e.message}};
  const rpc=async(nome,args)=>{await claims(atual);const ks=Object.keys(args||{});return (await db.query(`select public.${nome}(${ks.map((k,i)=>`${k} => $${i+1}`).join(',')}) r`,ks.map(k=>{const v=args[k];return v!==null&&typeof v==='object'?JSON.stringify(v):v}))).rows[0].r};
  const {executar,linha,dataBR}=await import(pathToFileURL(path.join(R,'supabase/functions/pluggy/nucleo.js')).href);
  const ENV={PLUGGY_API:'https://pluggy.test',PLUGGY_CLIENT_ID:'cid',PLUGGY_CLIENT_SECRET:'csec',SUPABASE_URL:'https://sb.test'};
  const P=pluggyFalso();const roda=(modo,corpo={},o={})=>executar({modo,corpo,env:ENV,fetch:P.f,rpc,agora:AGORA,...o});

  // conversões
  ok(dataBR('2026-12-01T00:00:00.000Z')==='2026-12-01'&&dataBR('2026-12-01T03:00:00.000Z')==='2026-12-01'&&dataBR('2026-12-02T01:30:00.000Z')==='2026-12-01','data: meia-noite UTC é a própria data; com hora, vale o horário de Brasília');
  let l=linha(tx('t9','2026-12-01T00:00:00.000Z',-150.5,'DEBIT','PIX ENVIADO',{paymentData:{receiver:{name:'Malharia Boa Vista',documentNumber:{value:'12.345.678/0001-90',type:'CNPJ'}}}}));
  ok(l.valor===-150.5&&l.descricao==='PIX ENVIADO · Malharia Boa Vista'&&l.fitid==='pluggy:t9'&&l.doc==='12.345.678/0001-90','saída fica negativa e a descrição ganha o nome de quem recebeu');
  ok(linha(tx('t8','2026-12-01',150.5,'DEBIT','x')).valor===-150.5&&linha(tx('t7','2026-12-01',-20,'CREDIT','y')).valor===20,'o sinal vem do tipo (DEBIT sai, CREDIT entra), qualquer que seja o sinal do valor');
  ok(linha({...tx('t6','2026-12-01',10,'CREDIT','z'),status:'PENDING'})===null,'transação pendente não entra (ainda pode mudar no banco)');

  // sem chave
  let e='';try{await executar({modo:'token',env:{},fetch:P.f,rpc})}catch(x){e=x.message}ok(/Falta a chave do Pluggy/.test(e),'sem a chave no Supabase: diz o que falta');
  e='';try{await executar({modo:'token',env:{...ENV,PLUGGY_CLIENT_SECRET:'errado'},fetch:P.f,rpc})}catch(x){e=x.message}ok(/recusou a chave/.test(e),'chave errada: diz para conferir');

  // contas e categorias do app
  const A=(await f('fin2_conta_salvar',{nome:'Banco Principal',tipo:'corrente',saldo_inicial:1000,saldo_inicial_data:'2026-11-01',padrao:true})).id;
  const B=(await f('fin2_conta_salvar',{nome:'Poupança',tipo:'poupanca'})).id;
  const cEn=(await f('fin2_categoria_salvar',{tipo:'despesa',nome:'Energia'})).id,cTec=(await f('fin2_categoria_salvar',{tipo:'despesa',nome:'Tecidos'})).id,cVen=(await f('fin2_categoria_salvar',{tipo:'receita',nome:'Vendas'})).id;
  const ccF=(await f('fin2_centro_salvar',{nome:'Fábrica'})).id;

  // abrir a janela
  P.st.auth=[];P.st.pedidos=[];let r=await roda('token');
  ok(r.token==='ct-novo'&&P.st.ct.options.avoidDuplicates===true,'abre a janela do Pluggy com um token que vale 30 minutos');
  ok(P.st.auth.length===1&&P.st.pedidos.every(x=>!/csec/.test(x)),'a chave secreta só vai para o /auth do Pluggy, nunca na rota');
  r=await roda('token',{item_id:'it-1'});ok(r.token==='ct-it-1','religar: o token vem com a ligação');

  // a pessoa ligou o banco
  P.st.itens['it-1']={id:'it-1',status:'UPDATED',connector:{name:'Banco Teste PJ'},lastUpdatedAt:'2026-12-10T09:00:00Z',error:null};
  P.st.contas['it-1']=[{id:'acc-cc',type:'BANK',subtype:'CHECKING_ACCOUNT',name:'Conta Corrente',number:'12345-6',balance:2500.75},{id:'acc-pp',type:'BANK',subtype:'SAVINGS_ACCOUNT',name:'Poupança',number:'99',balance:10},
    {id:'acc-cartao',type:'CREDIT',subtype:'CREDIT_CARD',name:'Cartão',number:'1234',balance:-300}];
  r=await roda('salvar',{item_id:'it-1'});
  ok(r.ok&&r.conector==='Banco Teste PJ'&&r.contas===2&&r.novo===true,'salvar: grava a ligação e as 2 contas do banco (cartão de crédito fica de fora)');
  let E=await f('fin2_pluggy_estado');
  ok(E.itens.length===1&&E.itens[0].contas.map(c=>c.nome).join('|')==='Conta Corrente|Poupança'&&E.itens[0].contas.every(c=>!c.conta_id),'a ligação aparece, ainda sem conta do app escolhida');
  ok((await db.query(`select pluggy_url from fin_config`)).rows[0].pluggy_url==='https://sb.test/functions/v1/pluggy','guarda o endereço da função para a busca da noite');
  r=await roda('buscar');ok(r.novos===0&&r.contas===0&&!P.st.pedidos.some(x=>/transactions/.test(x)),'sem conta escolhida: não busca extrato nenhum');

  // escolher a conta do app
  ok(/até 1 ano/.test(await err('fin2_pluggy_conta',{id:'acc-cc',conta_id:A,desde:'2025-01-01'})),'buscar desde mais de 1 ano atrás: recusado');
  await f('fin2_pluggy_conta',{id:'acc-cc',conta_id:A,desde:'2026-11-25'});
  ok(/já recebe o extrato/.test(await err('fin2_pluggy_conta',{id:'acc-pp',conta_id:A})),'duas contas do banco na mesma conta do app: recusado');

  // uma despesa no app que bate exata com uma linha do banco (concilia sozinha)
  await f('fin2_lancamento_criar',{tipo:'despesa',descricao:'Aluguel',pessoa_nome:'Imobiliária',valor:1200,competencia:'2026-12-01',categoria_id:cTec,condicao:{modo:'avista',vencimento:'2026-12-05',conta_id:A}});
  P.st.tx['acc-cc']=[
    tx('t1','2026-12-01T00:00:00.000Z',-350.4,'DEBIT','PAG BOLETO COPEL 98765'),
    tx('t2','2026-12-02T00:00:00.000Z',820,'CREDIT','PIX RECEBIDO',{paymentData:{payer:{name:'Escola Estrela'}}}),
    tx('t3','2026-12-05T00:00:00.000Z',-1200,'DEBIT','ALUGUEL DEZ'),
    tx('t4','2026-12-09T00:00:00.000Z',-50,'DEBIT','TARIFA',{status:'PENDING'}),
    tx('t0','2026-11-10T00:00:00.000Z',-999,'DEBIT','ANTES DO DESDE')];
  r=await roda('buscar');
  ok(r.novos===3&&r.automaticas===1&&r.contas===1&&!r.erros.length,'buscar: 3 linhas novas (a pendente e a de antes da data escolhida não), 1 conciliada sozinha',r);
  ok(P.st.pedidos.some(x=>/^GET \/transactions\?accountId=acc-cc&from=2026-11-25&to=2026-12-10&pageSize=500&page=1$/.test(x)),'pede ao Pluggy da data escolhida até hoje');
  let Bq=await f('fin2_banco',{conta_id:A,de:'2026-12-01',ate:'2026-12-31'});
  ok(Bq.lista.length===3&&Bq.lista.find(x=>x.descricao==='PIX RECEBIDO · Escola Estrela').valor==820&&Bq.lista.find(x=>/COPEL/.test(x.descricao)).valor==-350.4,'as linhas entram no extrato da conta do app, com o sinal certo');
  ok(Bq.lista.find(x=>/ALUGUEL/.test(x.descricao)).conciliado,'a linha do aluguel foi ligada sozinha ao pagamento do mesmo valor e data');
  r=await roda('buscar');
  ok(r.novos===0&&r.repetidos>=3,'buscar de novo: nada duplica',r);
  E=await f('fin2_pluggy_estado');ok(E.itens[0].contas.find(c=>c.id==='acc-cc').ultima_data==='2026-12-05'&&E.itens[0].ultima_busca&&E.itens[0].contas.find(c=>c.id==='acc-cc').conta==='Banco Principal','guarda a última data trazida e quando buscou');
  ok(P.st.pedidos.some(x=>/^GET \/transactions\?accountId=acc-cc&from=2026-11-28/.test(x)),'a próxima busca volta 7 dias antes da última linha (pega o que o banco lançou atrasado)');
  ok(!P.st.patch.length,'banco atualizado há menos de 20 horas: não pede atualização');
  P.st.itens['it-1'].lastUpdatedAt='2026-12-08T09:00:00Z';r=await roda('buscar');
  ok(r.atualizando===1&&P.st.patch.join()==='it-1','banco parado há mais de 20 horas: pede ao Pluggy para atualizar');
  P.st.itens['it-1'].status='UPDATED';P.st.itens['it-1'].lastUpdatedAt='2026-12-10T12:00:00Z';

  // categoria lembrada
  const linhaDe=async re=>(await f('fin2_banco',{conta_id:A,de:'2026-11-01',ate:'2027-01-31'})).lista.find(x=>re.test(x.descricao));
  const copel=await linhaDe(/COPEL/);
  ok(Object.keys(await f('fin2_cat_sugestoes',{conta_id:A,de:'2026-12-01',ate:'2026-12-31'})).length===0,'nenhuma categoria lembrada ainda');
  await f('fin2_conciliar',copel.id,{tipo:'novo',lancamento:{descricao:'Conta de luz',pessoa_nome:'Copel',competencia:'2026-12-01',categoria_id:cEn,centro_id:ccF}});
  const regra=(await db.query(`select * from fin_cat_regras where chave like '%COPEL%'`)).rows;
  ok(regra.length===1&&regra[0].chave==='PAG BOLETO COPEL'&&regra[0].categoria_id===cEn&&regra[0].centro_id===ccF,'criar lançamento na conciliação: lembra a categoria e o centro de custo pela descrição (sem os números)',regra);
  P.st.tx['acc-cc'].push(tx('t11','2027-01-02T00:00:00.000Z',-401.1,'DEBIT','PAG BOLETO COPEL 11223'),tx('t12','2027-01-03T00:00:00.000Z',-90,'DEBIT','PIX ENVIADO 0301'),
    tx('t13','2027-01-04T00:00:00.000Z',300,'CREDIT','PAG BOLETO COPEL 5'));
  r=await roda('buscar',{},{agora:Date.parse('2027-01-05T13:00:00Z')});ok(r.novos===3,'janeiro: 3 linhas novas');
  let S=await f('fin2_cat_sugestoes',{conta_id:A,de:'2027-01-01',ate:'2027-01-31'});
  const jan=await linhaDe(/COPEL 11223/),pix=await linhaDe(/PIX ENVIADO 0301/),estorno=await linhaDe(/COPEL 5$/);
  ok(S[jan.id]&&S[jan.id].categoria==='Energia'&&S[jan.id].centro==='Fábrica','a conta de luz de janeiro já vem com "Energia" sugerida');
  ok(!S[pix.id],'"PIX ENVIADO" sozinho não diz quem é: não lembra nem sugere');
  ok(!S[estorno.id],'entrada com a mesma descrição não pega a categoria da saída (receita e despesa separadas)');
  // a pessoa trocou a categoria: passa a valer a nova
  await f('fin2_conciliar',jan.id,{tipo:'novo',lancamento:{descricao:'Luz',pessoa_nome:'Copel',competencia:'2027-01-01',categoria_id:cTec}});
  const rg=(await db.query(`select * from fin_cat_regras where chave='PAG BOLETO COPEL'`)).rows[0];
  ok(rg.categoria_id===cTec&&rg.usos===2&&rg.centro_id===null,'trocou a categoria: a próxima sugestão já é a nova');
  ok((await db.query(`select count(*)::int n from eventos where tipo='fin.categoria.lembrada' and dados->>'chave'='PAG BOLETO COPEL'`)).rows[0].n===2,'cada mudança da categoria lembrada fica no histórico');
  // conciliar com um lançamento que já existia também ensina
  const pv=await f('fin2_lancamento_criar',{tipo:'receita',descricao:'Uniformes escola',pessoa_nome:'Escola Estrela',valor:820,competencia:'2026-12-01',categoria_id:cVen,condicao:{modo:'avista',vencimento:'2026-11-20'}});
  const esc=await linhaDe(/Escola Estrela/);const L=await f('fin2_lancamento',pv.id);
  await f('fin2_conciliar',esc.id,{tipo:'parcela',id:L.parcelas[0].id});
  ok((await db.query(`select categoria_id from fin_cat_regras where tipo='receita' and chave='PIX RECEBIDO ESCOLA ESTRELA'`)).rows[0]?.categoria_id===cVen,'conciliar com uma conta que já existia também ensina a categoria');

  // banco pede senha de novo
  P.st.itens['it-1'].status='LOGIN_ERROR';const antes=P.st.pedidos.length;
  r=await roda('buscar');ok(r.novos===0&&/confirmar o acesso de novo/.test(r.erros[0])&&!P.st.pedidos.slice(antes).some(x=>/transactions/.test(x)),'banco pediu senha de novo: avisa e não busca');
  E=await f('fin2_pluggy_estado');ok(E.itens[0].situacao==='LOGIN_ERROR'&&/confirmar o acesso/.test(E.itens[0].erro),'a situação fica gravada para a tela mostrar');
  P.st.itens['it-1'].status='UPDATED';

  // permissões
  atual={email:'escritorio@teste.local'};
  ok(/Só a gestão/.test(await err('fin2_pluggy_salvar',{item_id:'x'}))&&(await f('fin2_pluggy_estado'))===null&&(await f('fin2_cat_sugestoes',{conta_id:A,de:'2027-01-01',ate:'2027-01-31'}))===null,'escritório não lê nem grava');
  atual={};ok(/Só a gestão/.test(await err('fin2_pluggy_importar',{id:'acc-cc',linhas:[]})),'sem login: recusado');
  const priv=(await db.query(`select has_function_privilege('authenticated','public.fin_cat_aprende(uuid,uuid)','execute') a, has_function_privilege('authenticated','public.fin_pluggy_noite()','execute') b,
     has_function_privilege('authenticated','public.fin_pluggy_cron_confere(text)','execute') c, has_function_privilege('anon','public.fin2_pluggy_estado()','execute') d, has_function_privilege('authenticated','public.fin2_pluggy_estado()','execute') e`)).rows[0];
  ok(!priv.a&&!priv.b&&!priv.c&&!priv.d&&priv.e,'as auxiliares não ficam para quem está logado; sem login não chama nada');
  // a busca da noite: chave do servidor
  atual=SRV;P.st.tx['acc-cc'].push(tx('t20','2027-01-06T00:00:00.000Z',-77,'DEBIT','PAG BOLETO COPEL 777'));
  r=await roda('buscar',{},{agora:Date.parse('2027-01-07T07:00:00Z'),noite:true});
  ok(r.novos===1&&!r.erros.length,'busca da noite com a chave do servidor: traz a linha nova',r);
  ok((await db.query(`select usuario from eventos where tipo='fin.ofx.importado' order by rec desc, ts desc limit 1`)).rows[0].usuario==='banco','o que a noite trouxe fica no histórico como "banco"');
  ok((await f('fin_pluggy_cron_confere','x'.repeat(30)))===false,'sem o Vault: o agendador não é reconhecido');
  atual=GEST;

  // desligar
  r=await roda('desligar',{item_id:'it-1'});
  ok(r.ok&&P.st.apagados.join()==='it-1','desligar: apaga a ligação no Pluggy (o banco para de mandar)');
  E=await f('fin2_pluggy_estado');ok(!E.itens.length,'some da tela');
  ok(/desligada|Escolha para qual conta/.test(await err('fin2_pluggy_importar',{id:'acc-cc',linhas:[]})),'ligação desligada não grava mais extrato');
  ok((await f('fin2_banco',{conta_id:A,de:'2026-12-01',ate:'2027-01-31'})).lista.length===7,'o extrato que já veio continua lá');
  const tipos=(await db.query(`select tipo, count(*)::int n from eventos where tipo like 'fin.pluggy%' group by tipo order by tipo`)).rows.map(x=>x.tipo).join(',');
  ok(tipos==='fin.pluggy.buscado,fin.pluggy.conta,fin.pluggy.desligado,fin.pluggy.ligado','ligar, escolher a conta, buscar e desligar ficam no histórico',tipos);
  await db.close()}

async function tela(){
  console.log('2) Telas (o app falando com o banco de teste e com o Pluggy falso)');
  const PG=pegaPG();if(!PG){console.log('  – pulado: PGlite não instalado');return}
  const {chromium}=require('playwright');const db=await novoBanco(PG);const PR=process.env.PRINTS;
  const {executar}=await import(pathToFileURL(path.join(R,'supabase/functions/pluggy/nucleo.js')).href);
  const ENV={PLUGGY_API:'https://pluggy.test',PLUGGY_CLIENT_ID:'cid',PLUGGY_CLIENT_SECRET:'csec',SUPABASE_URL:'https://sb.test'};
  const P=pluggyFalso();let agora=AGORA;
  const q1=async(fn,args)=>{const ks=Object.keys(args||{});return (await db.query(`select public.${fn}(${ks.map((k,i)=>`${k} => $${i+1}`).join(',')}) r`,ks.map(k=>{const v=args[k];return v!==null&&typeof v==='object'?JSON.stringify(v):v}))).rows[0].r};
  const A=(await q1('fin2_conta_salvar',{p:{nome:'Banco Principal',tipo:'corrente',saldo_inicial:1000,saldo_inicial_data:'2026-11-01',padrao:true}})).id;
  await q1('fin2_conta_salvar',{p:{nome:'Caixinha',tipo:'caixinha'}});
  const cEn=(await q1('fin2_categoria_salvar',{p:{tipo:'despesa',nome:'Energia'}})).id;await q1('fin2_categoria_salvar',{p:{tipo:'despesa',nome:'Aluguel'}});
  P.st.itens['it-1']={id:'it-1',status:'UPDATED',connector:{name:'Banco Teste PJ'},lastUpdatedAt:'2026-12-10T09:00:00Z',error:null};
  P.st.contas['it-1']=[{id:'acc-cc',type:'BANK',subtype:'CHECKING_ACCOUNT',name:'Conta Corrente',number:'12345-6',balance:2500.75},{id:'acc-pp',type:'BANK',subtype:'SAVINGS_ACCOUNT',name:'Poupança',number:'99',balance:10}];
  P.st.tx['acc-cc']=[tx('t1','2026-12-01T00:00:00.000Z',-350.4,'DEBIT','PAG BOLETO COPEL 98765'),tx('t2','2026-12-02T00:00:00.000Z',820,'CREDIT','PIX RECEBIDO',{paymentData:{payer:{name:'Escola Estrela'}}}),
    tx('t3','2026-12-04T00:00:00.000Z',-35,'DEBIT','TARIFA PACOTE SERVICOS')];
  const b=await chromium.launch();const er=[];const app=fs.readFileSync(path.join(R,'app.html'),'utf8');
  const html=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script>window.MARTINS_SB={url:'https://teste.supabase.co',key:'anon'}</script></head><body>${app}</body></html>`;
  const RESUMO={hoje:'2026-12-10',receber:{vencido:{n:0,v:0},hoje:{n:0,v:0},mes:{n:0,v:0},depois:{n:0,v:0}},pagar:{vencido:{n:0,v:0},hoje:{n:0,v:0},mes:{n:0,v:0},depois:{n:0,v:0}}};
  // janela do Pluggy falsa: "liga" o banco na hora
  const CONNECT=`window.PluggyConnect=class{constructor(o){this.o=o;window.__plugOpcoes={token:o.connectToken,updateItem:o.updateItem||null}}async init(){setTimeout(()=>this.o.onSuccess({item:{id:'it-1'}}),50)}}`;
  const ctx=await b.newContext({viewport:{width:360,height:640},timezoneId:'America/Sao_Paulo',isMobile:true,hasTouch:true});
  await ctx.route('https://app.martins.test/**',r=>r.fulfill({contentType:'text/html',body:html}));
  await ctx.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){}}})}'}));
  let cdn=[];await ctx.route('https://cdn.pluggy.ai/**',r=>{cdn.push(r.request().url());r.fulfill({contentType:'application/javascript',body:CONNECT})});
  const p=await ctx.newPage();p.on('pageerror',e=>er.push(e.message));
  let sem036=false;
  await p.exposeFunction('pgRpc',async(fn,args)=>{if(sem036&&/pluggy|cat_sug/.test(fn))return {erro:'sem',code:'sem-fin2'};try{return {d:await q1(fn,args)}}catch(e){return {erro:e.message}}});
  await p.exposeFunction('plugExec',async body=>{try{return {d:await executar({modo:body.modo,corpo:body,env:ENV,fetch:P.f,rpc:q1,agora})}}catch(e){return {erro:e.message}}});
  await p.clock.setFixedTime(new Date('2026-12-10T10:00:00-03:00'));
  await p.goto('https://app.martins.test/');await p.waitForFunction(()=>typeof seed==='function',null,{timeout:20000});await p.waitForTimeout(500);
  const entra=async(o={})=>{await p.evaluate(([o,RES])=>{seed();state=normalizar(state);if(o.off)state.modOff=[...(state.modOff||[]),'pluggy'];const u=state.usuarios.find(u=>u.perfil==='gestao');SESSAO={id:u.id,email:u.email};NV.pronto=true;NV.erro='';ui.inicio=null;ui.sheet=null;ui.fin=null;ui.fp=null;
      NV.db={ev:{metricas:async()=>({}),finResumo:async()=>RES,finLista:async()=>[],fin2:async(fn,args)=>{const r=await window.pgRpc(fn,args||{});if(r.erro)throw (r.code?{code:r.code}:{message:r.erro});return r.d},
        ...(o.semFuncao?{}:{pluggy:async body=>{const r=await window.plugExec(body);if(r.erro)throw {message:r.erro};return r.d}})}};
      ui.tela='fin';render();fpEst().aba='contas';render()},[o,RESUMO]);await p.waitForTimeout(500)};
  const txt=()=>p.evaluate(()=>(document.querySelector('.sheet')||document.getElementById('app')).innerText.replace(/\s+/g,' '));
  const espera=async(t,ms)=>{try{await p.waitForFunction(t=>{const e=document.querySelector('.sheet')||document.getElementById('app');return new RegExp(t,'i').test((e.innerText+' '+document.getElementById('toast').innerText).replace(/\s+/g,' '))},t.source||t,{timeout:ms||6000});return true}catch(e){return false}};
  const clica=async sel=>{await p.click(sel);await p.waitForTimeout(250)};
  const medidas=()=>p.evaluate(()=>{const fora=[];document.querySelectorAll('#app button:not(:disabled), .sheet button:not(:disabled), .sheet .campo, #app .campo').forEach(e=>{const r=e.getBoundingClientRect();if(!r.width)return;
      const fs=parseFloat(getComputedStyle(e).fontSize);if(r.height<47.5||fs<16)fora.push((e.dataset.a||e.dataset.fpplug||e.className)+' '+Math.round(r.height)+'px/'+fs)});
    const pf=[];document.querySelectorAll('.fp-plug p, .fp-plug small, .fp-lembra, .fp-pltx').forEach(e=>{if(parseFloat(getComputedStyle(e).fontSize)<16)pf.push(e.className||e.tagName)});
    return {fora:[...new Set(fora)].slice(0,8),letra:[...new Set(pf)],larg:document.documentElement.scrollWidth<=innerWidth+1}});
  const print=async nome=>{if(PR){await p.evaluate(()=>{document.getElementById('toast').innerHTML=''});await p.screenshot({path:path.join(PR,nome),fullPage:false})}};
  const rola=sel=>p.evaluate(s=>{const e=document.querySelector(s);if(e)e.scrollIntoView({block:'start'})},sel);

  await entra();
  ok(await espera(/Extrato automático do banco.*Ligar o banco/),'Contas e conciliação: a parte nova aparece, com "Ligar o banco"');
  let m=await medidas();ok(!m.fora.length&&!m.letra.length&&m.larg,'alvos de 48px, letra 16px, cabe em 360'+(m.fora.length||m.letra.length?' — '+m.fora.concat(m.letra).join(', '):''));
  await rola('.fp-h2');await print('pluggy-1-ligar-360.png');
  await clica('[data-a=fpPlugLigar]');
  ok(await espera(/Banco ligado \(2 contas\)\. Agora escolha para qual conta do app vai o extrato/),'ligar: a janela do Pluggy abre e, ao terminar, o banco aparece com as 2 contas');
  ok(cdn.length===1&&/pluggy-connect\/v2\.16\.0\//.test(cdn[0])&&(await p.evaluate(()=>window.__plugOpcoes.token))==='ct-novo','a janela vem do endereço oficial do Pluggy, com o token da função (a chave secreta não vem para o app)');
  let t=await txt();ok(/Banco Teste PJ.*Ligado.*Conta Corrente · conta 12345-6.*Saldo no banco: R\$ 2\.500,75.*Poupança/.test(t)&&!/Buscar extrato agora/.test(t),'mostra cada conta do banco com o saldo; sem conta escolhida, ainda não tem "Buscar"');
  await p.selectOption('[data-fpplug="acc-cc"]',A);
  ok(await espera(/O extrato vai para Banco Principal/),'escolher a conta do app grava na hora');
  ok(await espera(/Na primeira busca vêm os últimos 30 dias.*Buscar extrato agora/),'depois de escolher: aparece "Buscar extrato agora"');
  ok(!(await p.$$eval('[data-fpplug="acc-pp"] option',os=>os.map(o=>o.value))).includes(A),'a conta do app já usada não aparece para a outra conta do banco');
  m=await medidas();ok(!m.fora.length&&!m.letra.length&&m.larg,'banco ligado: alvos de 48px, letra 16px, cabe em 360'+(m.fora.length||m.letra.length?' — '+m.fora.concat(m.letra).join(', '):''));
  await rola('.fp-plug');await print('pluggy-2-ligado-360.png');
  await clica('[data-a=fpPlugBuscar]');
  ok(await espera(/3 linhas novas no extrato/),'Buscar extrato agora: "3 linhas novas no extrato"');
  ok(await espera(/Última busca 10\/12\/2026/)||/Última busca/.test(await txt()),'mostra quando foi a última busca');
  await rola('.fp-plug');await print('pluggy-3-buscou-360.png');
  // conciliar: criar o lançamento da Copel com a categoria Energia
  await p.evaluate(()=>window.scrollTo(0,0));await clica('[data-a=fpBancoAbre][data-v]');
  ok(await espera(/Esperando \(3\)/),'as 3 linhas chegaram na conciliação da conta');
  t=await txt();ok(!/Categoria de costume/.test(t),'nenhuma categoria de costume ainda');
  const copel=await p.$eval('.fp-bl:has-text("COPEL") [data-a=fpConcNovo]',e=>e.dataset.v);
  await clica(`[data-a=fpConcNovo][data-v="${copel}"]`);await p.waitForTimeout(300);
  await p.selectOption('.sheet [data-fpi=categoria_id]',cEn);await p.dispatchEvent('.sheet [data-fpi=categoria_id]','change');await p.waitForTimeout(150);
  await clica('[data-a=fpNovoOk]');
  ok(await espera(/Lançado e conciliado/)||await espera(/Esperando \(2\)/),'criou o lançamento da Copel com "Energia" e conciliou');
  // janeiro: chega outra conta da Copel
  P.st.tx['acc-cc'].push(tx('t11','2027-01-04T00:00:00.000Z',-401.1,'DEBIT','PAG BOLETO COPEL 11223'));agora=Date.parse('2027-01-05T13:00:00Z');
  await p.evaluate(()=>{ui.sheet=null;render()});await p.waitForTimeout(300);await clica('[data-a=fpPlugBuscar]');
  ok(await espera(/1 linha nova no extrato/),'janeiro: chegou a conta de luz nova');
  await p.evaluate(()=>window.scrollTo(0,0));await clica('[data-a=fpBancoAbre][data-v]');await clica('[data-a=fpBancoMes][data-v="1"]');
  ok(await espera(/PAG BOLETO COPEL 11223.*Categoria de costume: Energia\. Já vem escolhida em "Criar lançamento"/),'a linha nova da Copel mostra "Categoria de costume: Energia"');
  m=await medidas();ok(!m.fora.length&&!m.letra.length&&m.larg,'conciliação com a categoria de costume: alvos de 48px, letra 16px, cabe em 360'+(m.fora.length||m.letra.length?' — '+m.fora.concat(m.letra).join(', '):''));
  await print('pluggy-4-categoria-de-costume-360.png');
  await clica('.fp-bl:has-text("COPEL 11223") [data-a=fpConcNovo]');await p.waitForTimeout(300);
  ok((await p.$eval('.sheet [data-fpi=categoria_id]',e=>e.value))===cEn,'Criar lançamento: "Energia" já vem escolhida');
  await print('pluggy-5-criar-lancamento-360.png');
  await p.evaluate(()=>{ui.sheet=null;render()});await p.waitForTimeout(200);
  // desligar
  await clica('[data-a=fpPlugDesligar]');ok(/Desligar este banco\? O extrato para de chegar sozinho/.test(await p.evaluate(()=>(document.getElementById('confirma')||{}).innerText||'')),'desligar pede confirmação na tela');await print('pluggy-6-desligar-360.png');
  await clica('[data-a=confSim]');ok(await espera(/Banco desligado/)&&await espera(/Ligar o banco/),'desligado: volta a mostrar "Ligar o banco"');
  // quando não aparece
  await entra({off:true});ok(await espera(/Total nas contas/)&&!/Extrato automático do banco/.test(await txt()),'com "Extrato do banco pelo Pluggy" desligado em Partes do app: a parte some');
  await entra({semFuncao:true});ok(await espera(/Total nas contas/)&&!/Extrato automático do banco/.test(await txt()),'no modo sem Supabase (sem a função): a parte não aparece');
  sem036=true;await entra();ok(await espera(/Total nas contas/)&&!/Extrato automático do banco/.test(await txt())&&await p.evaluate(()=>!!document.querySelector('.fp-abas')),'sem a migração 036 no banco: a parte não aparece e o resto do Financeiro continua');
  const evs=(await db.query(`select distinct tipo from eventos order by 1`)).rows.map(x=>x.tipo),cat=await p.evaluate(()=>Object.keys(EV_TIPOS));
  ok(['fin.pluggy.ligado','fin.pluggy.conta','fin.pluggy.buscado','fin.pluggy.desligado','fin.categoria.lembrada'].every(x=>evs.includes(x))&&evs.every(x=>cat.includes(x)),'todo evento gravado tem nome no catálogo ('+evs.length+' tipos)',evs.filter(x=>!cat.includes(x)));
  ok(!er.length,'sem erro na página'+(er.length?': '+er.slice(0,3).join(' | '):''));
  await b.close();await db.close()}

module.exports={banco,tela};
if(require.main===module)(async()=>{await banco();await tela();console.log(falhas?`\n${falhas} falha(s)`:'\nTudo certo');process.exit(falhas?1:0)})().catch(e=>{console.error(e);process.exit(1)});
