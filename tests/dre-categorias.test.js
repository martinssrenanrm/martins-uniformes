// Teste: onde cada categoria entra na DRE (migração 035; menu › Financeiro › Resultado (DRE) › Onde cada categoria entra). Só gestão.
// Banco: a escolha do app vale antes da do Conta Azul, "Fora da DRE" fica fora dos totais, voltar para a do Conta Azul, evento no histórico,
// permissões. Tela: o app de verdade falando com o banco de teste, em 360×640: escolher a linha, voltar para a DRE com os totais novos.
// Rodar: PGLITE=<pasta com node_modules/@electric-sql/pglite> NODE_PATH=$(npm root -g) node tests/dre-categorias.test.js   (PRINTS=<pasta> guarda os prints)
const fs=require('fs'),path=require('path');
const R=path.resolve(__dirname,'..');let falhas=0;const ok=(c,m)=>{console.log((c?'  ✔ ':'  ✘ ')+m);if(!c)falhas++};
const M=n=>fs.readFileSync(path.join(R,'supabase/migrations',fs.readdirSync(path.join(R,'supabase/migrations')).find(f=>f.startsWith(n+'_'))),'utf8');

async function novoBanco(PG){const db=new PG.PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select case when auth.jwt()->>'email' is null then null else '00000000-0000-0000-0000-000000000001'::uuid end $$;
    create table public.docs (path text primary key, col text generated always as (split_part(path, '/', 1)) stored, data jsonb not null, updated_at timestamptz not null default now());
    create function public.eh_gestao() returns boolean language sql stable security definer set search_path = public as $$
      select exists (select 1 from public.docs where col = 'usuarios' and data->>'perfil' = 'gestao' and lower(data->>'email') = lower(coalesce(auth.jwt()->>'email', ''))) $$;
    create table public.eventos (id uuid primary key, ts timestamptz not null, reg timestamptz, rec timestamptz not null default now(), acao uuid, tipo text not null,
      usuario text, pessoa text, dv text, tela text, ped text, lote text, ref text, de text, para text, q numeric, dur integer, retro boolean not null default false, dados jsonb, v smallint not null default 1, app text);
    create table public.ca_registros(tipo text not null, id text not null, dados jsonb not null, data date, alterado_em timestamptz, sincronizado timestamptz not null default now(), primary key(tipo,id));
    insert into public.docs(path, data) values ('usuarios/ug', '{"perfil":"gestao","email":"gestao@teste.local"}'), ('usuarios/ue', '{"perfil":"escritorio","email":"escritorio@teste.local"}');`);
  const J=o=>JSON.stringify(o).replace(/'/g,"''");
  const GD=(cod,pos,descr,tot,subs)=>`('categorias_dre','g${pos}${tot?'t':''}','${J({codigo:cod,posicao:pos,descricao:descr,indica_totalizador:tot,subitens:subs})}'::jsonb,null)`;
  const S=(cod,pos,descr,cats)=>({codigo:cod,posicao:pos,descricao:descr,categorias_financeiras:cats.map(id=>({id}))});
  const K=(id,nome,tipo)=>`('categorias','${id}','${J({id,nome,tipo,entrada_dre:null,categoria_pai:null})}'::jsonb,null)`;
  const CT=(tipo,id,comp,total,cat)=>`('${tipo}','${id}','${J({id,data_competencia:comp,status:'ACQUITTED',total,pago:total,categorias:[{id:cat}],cliente:{id:'q',nome:'Q'}})}'::jsonb,'${comp}')`;
  await db.exec(`insert into public.ca_registros(tipo,id,dados,data) values
    ${GD('01',1,'Receitas Operacionais',false,[S('01.1',1,'Receita de Vendas',['kv'])])},${GD(null,1,'Receita Bruta de Vendas',true,[])},
    ${GD('04',4,'Despesas Operacionais',false,[S('04.1',1,'Despesas Comerciais',[]),S('04.2',2,'Despesas Administrativas',['ka'])])},${GD(null,4,'Lucro / Prejuízo Operacional',true,[])},
    ${K('kv','Vendas','RECEITA')},${K('ka','Aluguel','DESPESA')},${K('kp','Linha Profissional','RECEITA')},${K('ks','Retirada dos sócios','DESPESA')},${K('kn','Nunca usada','DESPESA')},
    ${CT('contas_a_receber','v1','2026-11-10',1000,'kv')},${CT('contas_a_receber','v2','2026-11-11',500,'kp')},
    ${CT('contas_a_pagar','a1','2026-11-05',200,'ka')},${CT('contas_a_pagar','s1','2026-11-06',300,'ks')};`);
  await db.exec(M('031'));await db.exec(M('032'));await db.exec(M('028'));
  return db}

async function banco(PG){
  console.log('1) Banco (migração 035)');
  const m35=M('035'),sem=m35.replace(/--.*$/gm,'');
  ok(!/\b(truncate|drop)\b/i.test(sem),'a 035 não apaga tabela nem função');
  ok([...sem.matchAll(/\bdelete\s+from\s+([\w.]+)/gi)].every(m=>m[1]==='public.fin_dre_categoria')&&![...sem.matchAll(/\bupdate\s+(?!excluded)([\w.]+)\s+set/gi)].length,'só apaga a própria escolha (quando volta para a do Conta Azul); não muda dado nenhum');
  ok([...sem.matchAll(/create\s+or\s+replace\s+function\s+([\w.]+)/gi)].map(m=>m[1]).sort().join(',')==='public.fin2_dre_categoria_salvar,public.fin2_dre_categorias,public.fin_dre','das funções que já existem, só substitui a fin_dre');
  const m28=M('028');const corpo=t=>{const i=t.indexOf('returns jsonb');return t.slice(i,t.indexOf('end $f$;',i)).replace(/create( or replace)? function/,'')};
  ok(corpo(m35).replace(/ *-- 035:.*\n/,'').replace(/\n\s+left join public\.fin_dre_categoria e on e\.cat_id = cat\.id/,'').replace('coalesce(e.linha, d1.scod','coalesce(d1.scod')===corpo(m28),'a fin_dre nova é a da 028 com uma única mudança (a escolha do app vale antes)');
  if(!PG){console.log('  – pulado: PGlite não instalado (defina PGLITE=<pasta> para testar o SQL)');return}
  const db=await novoBanco(PG);
  const quem=e=>db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({email:e})}', false)`);
  await quem('gestao@teste.local');
  const q=async(s,a)=>(await db.query(s,a)).rows[0].r;
  const f=async(fn,...a)=>q(`select public.${fn}(${a.map((x,i)=>'$'+(i+1)).join(',')}) r`,a.map(x=>typeof x==='object'&&x!==null?JSON.stringify(x):x));
  const err=async(fn,...a)=>{try{await f(fn,...a);return ''}catch(e){return e.message}};
  const dre=async()=>{const d=await f('fin_dre','2026-11-01','2026-11-30',null);const o={};d.cats.forEach(c=>o[c.id]=c.scod);return o};
  const antes=await dre();
  await db.exec(m35);await db.exec(m35);ok(true,'a 035 roda duas vezes sem erro');
  ok(JSON.stringify(await dre())===JSON.stringify(antes)&&antes.kp===''&&antes.ks===''&&antes.kv==='01.1','sem escolha nenhuma, a DRE fica igual à de antes');
  const L=await f('fin2_dre_categorias');
  ok(L.linhas.map(x=>x.cod).join(',')==='01.1,04.1,04.2'&&L.linhas[2].grupo==='Despesas Operacionais','manda as linhas da DRE, na ordem, com o grupo');
  ok(L.cats.slice(0,2).map(c=>c.id).sort().join(',')==='kp,ks'&&L.cats[2].id==='kn'&&L.cats.find(c=>c.id==='kv').auto==='01.1'&&L.cats.find(c=>c.id==='kp').n===1,'primeiro as sem linha (as usadas antes da nunca usada), com a linha do Conta Azul e quantas contas usam');
  let r=await f('fin2_dre_categoria_salvar',{id:'kp',linha:'01.1'});
  await f('fin2_dre_categoria_salvar',{id:'ks',linha:'fora'});
  let d=await f('fin_dre','2026-11-01','2026-11-30',null);
  ok(r.mudou&&d.cats.find(c=>c.id==='kp').scod==='01.1'&&d.cats.find(c=>c.id==='ks').scod==='fora','escolhida a linha: a receita entra na linha escolhida e a retirada dos sócios vai para "Fora da DRE"');
  await f('fin2_dre_categoria_salvar',{id:'kv',linha:'04.1'});
  ok((await dre()).kv==='04.1','a escolha do app vale antes da do Conta Azul');
  r=await f('fin2_dre_categoria_salvar',{id:'kv',linha:''});
  ok(r.mudou&&(await dre()).kv==='01.1'&&(await q(`select count(*)::int r from public.fin_dre_categoria where cat_id='kv'`))===0,'vazio: volta para a linha do Conta Azul');
  ok((await f('fin2_dre_categoria_salvar',{id:'kp',linha:'01.1'})).mudou===false,'escolher a mesma linha de novo não muda nada');
  const ev=(await db.query(`select ref, dados, usuario from public.eventos where tipo='fin.dre.categoria' order by ts, rec`)).rows;
  ok(ev.length===4&&ev[0].ref==='kp'&&ev[0].dados.para==='01.1'&&ev[0].dados.de===null&&ev[0].dados.nome==='Linha Profissional'&&ev[3].dados.de==='04.1'&&ev[3].dados.para===null&&ev.every(e=>e.usuario==='ug'),'cada mudança vira evento no histórico, com o antes, o depois e quem fez');
  ok(/Linha da DRE não encontrada/.test(await err('fin2_dre_categoria_salvar',{id:'kp',linha:'99.9'}))&&/Categoria não encontrada/.test(await err('fin2_dre_categoria_salvar',{id:'zz',linha:'01.1'})),'linha ou categoria que não existe: recusa');
  await quem('escritorio@teste.local');
  ok(/gestão/.test(await err('fin2_dre_categorias'))&&/gestão/.test(await err('fin2_dre_categoria_salvar',{id:'kp',linha:'04.2'}))&&await f('fin_dre','2026-11-01','2026-11-30',null)===null,'quem não é da gestão não vê nem muda');
  const pr=(await db.query(`select has_function_privilege('anon','public.fin2_dre_categorias()','execute') a1, has_function_privilege('anon','public.fin2_dre_categoria_salvar(jsonb)','execute') a2,
      has_function_privilege('authenticated','public.fin2_dre_categoria_salvar(jsonb)','execute') u, has_function_privilege('anon','public.fin_dre(date,date,text)','execute') a3,
      has_function_privilege('authenticated','public.fin_dre(date,date,text)','execute') u3, has_table_privilege('authenticated','public.fin_dre_categoria','select') t1, has_table_privilege('anon','public.fin_dre_categoria','insert') t2`)).rows[0];
  ok(!pr.a1&&!pr.a2&&pr.u&&!pr.a3&&pr.u3,'sem login não chama nada; a fin_dre mantém as permissões de antes');
  ok(!pr.t1&&!pr.t2,'a tabela da escolha não se lê nem se grava direto, só pelas funções');
  await db.close()}

async function tela(PG){
  console.log('2) Tela (o app falando com o banco de teste)');
  if(!PG){console.log('  – pulado: PGlite não instalado');return}
  const {chromium}=require('playwright');const db=await novoBanco(PG);await db.exec(M('035'));const PR=process.env.PRINTS;
  await db.exec(`select set_config('request.jwt.claims', '{"email":"gestao@teste.local"}', false)`);
  const b=await chromium.launch();const er=[];const app=fs.readFileSync(path.join(R,'app.html'),'utf8');
  const html=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script>window.MARTINS_SB={url:'https://teste.supabase.co',key:'anon'}</script></head><body>${app}</body></html>`;
  const ctx=await b.newContext({viewport:{width:360,height:640},timezoneId:'America/Sao_Paulo',isMobile:true,hasTouch:true});
  await ctx.route('https://app.martins.test/**',r=>r.fulfill({contentType:'text/html',body:html}));
  await ctx.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){}}})}'}));
  const p=await ctx.newPage();p.on('pageerror',e=>er.push(e.message));
  await p.exposeFunction('pgRpc',async(fn,args)=>{const ks=Object.keys(args||{});
    try{const r=await db.query(`select public.${fn}(${ks.map((k,i)=>`${k} => $${i+1}`).join(',')}) r`,ks.map(k=>{const v=args[k];return v!==null&&typeof v==='object'?JSON.stringify(v):v}));return {d:r.rows[0].r}}
    catch(e){return {erro:e.message}}});
  await p.clock.setFixedTime(new Date('2026-11-20T10:00:00-03:00'));
  await p.goto('https://app.martins.test/');await p.waitForFunction(()=>typeof seed==='function',null,{timeout:20000});await p.waitForTimeout(500);
  const entra=(o={})=>p.evaluate(o=>{seed();state=normalizar(state);const u=state.usuarios.find(u=>u.perfil==='gestao');SESSAO={id:u.id,email:u.email};NV.pronto=true;NV.erro='';ui.inicio=null;ui.sheet=null;ui.fin=null;ui.fp=null;
    const rpc=async(fn,a)=>{const r=await window.pgRpc(fn,a||{});if(r.erro)throw {message:r.erro};return r.d};
    NV.db={ev:{metricas:async()=>({}),finResumo:async()=>null,finLista:async()=>[],finDre:(de,ate,cc)=>rpc('fin_dre',{de,ate,cc}),...(o.sem2?{}:{fin2:rpc})}};ui.tela='fin';render();A.finDreAbre()},o);
  const txt=()=>p.evaluate(()=>(document.querySelector('.sheet')||document.getElementById('app')).innerText.replace(/\s+/g,' '));
  const espera=async(t,ms)=>{try{await p.waitForFunction(t=>new RegExp(t,'i').test(((document.querySelector('.sheet')||document.body).innerText+' '+document.getElementById('toast').innerText).replace(/\s+/g,' ')),t.source||t,{timeout:ms||6000});return true}catch(e){return false}};
  const medidas=()=>p.evaluate(()=>{const fora=[];document.querySelectorAll('.sheet button:not(:disabled), .sheet select').forEach(e=>{const r=e.getBoundingClientRect();if(!r.width)return;
      const fs=parseFloat(getComputedStyle(e).fontSize);if(r.height<47.5||fs<16||r.right>innerWidth+1)fora.push((e.dataset.a||e.dataset.sel||e.className)+' '+Math.round(r.height)+'px/'+fs)});
    return {fora:[...new Set(fora)].slice(0,8),larg:document.documentElement.scrollWidth<=innerWidth+1&&document.querySelector('.sheet').scrollWidth<=document.querySelector('.sheet').clientWidth+1}});
  const print=async n=>{if(PR){await p.evaluate(()=>{document.getElementById('toast').innerHTML=''});await p.screenshot({path:path.join(PR,n)})}};

  await entra();
  ok(await espera(/Receita Bruta de Vendas R\$ 1\.000,00/),'abre a DRE de novembro com os valores do banco');
  let t=await txt();
  ok(/Sem lugar na DRE .*− R\$ 300,00|Sem lugar na DRE .*R\$ 200,00/.test(t)&&/Linha Profissional/.test(t)&&/Retirada dos sócios/.test(t)&&/Onde cada categoria entra/.test(t),'"Sem lugar na DRE" com as duas categorias e o botão "Onde cada categoria entra"');
  await p.click('[data-a="finDreCats"]');
  ok(await espera(/Sem linha \(3\).*Todas \(5\)/),'abre a lista com "Sem linha (3)" escolhido');
  t=await txt();
  ok(/Linha Profissional.*Receita · 1 conta.*Sem linha: não entra nos totais/.test(t)&&!/Aluguel/.test(t),'cada categoria diz o tipo, quantas contas usam e onde entra hoje; as que já têm linha ficam em "Todas"');
  let md=await medidas();ok(!md.fora.length&&md.larg,'botões e listas com 48px ou mais, letra 16px ou mais, tudo dentro dos 360'+(md.fora.length?' ('+md.fora.join(', ')+')':''));
  await print('dre-categorias.png');
  await p.selectOption('[data-sel="finDreCatSalva"][data-id="kp"]','01.1');
  ok(await espera(/Guardado: Linha Profissional/),'escolher a linha guarda na hora e avisa');
  t=await txt();ok(/Linha Profissional.*Receita de Vendas \(escolhido aqui\)/.test(t)&&/Sem linha \(2\)/.test(t),'a categoria continua na lista (não some da tela), mostrando a linha escolhida, e a conta de "Sem linha" baixa');
  await print('dre-categorias-escolhida.png');
  await p.selectOption('[data-sel="finDreCatSalva"][data-id="ks"]','fora');
  ok(await espera(/Guardado: Retirada dos sócios/),'"Fora da DRE" também se escolhe na lista');
  await p.click('[data-a="finDreCatsF"][data-v="todas"]');await p.waitForTimeout(200);
  ok(/Aluguel.*Despesas Administrativas \(como no Conta Azul\)/.test(await txt()),'"Todas" mostra também as que vêm do Conta Azul');
  await p.click('[data-a="finDreCatsVolta"]');
  ok(await espera(/Receita Bruta de Vendas R\$ 1\.500,00/),'voltando para a DRE, os totais já saem com a mudança');
  t=await txt();
  ok(/Fora da DRE .*R\$ 300,00 Retirada dos sócios/.test(t)&&!/Sem lugar na DRE/.test(t)&&/Lucro \/ Prejuízo Operacional R\$ 1\.300,00/.test(t),'"Fora da DRE" à parte e fora do resultado (1.500 − 200 = 1.300)');
  await print('dre-fora.png');
  ok((await db.query(`select count(*)::int n from public.eventos where tipo='fin.dre.categoria'`)).rows[0].n===2,'as duas mudanças ficaram no histórico');
  // voltar para a do Conta Azul
  await p.click('[data-a="finDreCats"]');await espera(/Todas \(5\)/);
  await p.click('[data-a="finDreCatsF"][data-v="todas"]');await p.waitForTimeout(200);
  await p.selectOption('[data-sel="finDreCatSalva"][data-id="kp"]','__auto');
  ok(await espera(/Guardado: Linha Profissional/)&&/Linha Profissional.*Sem linha: não entra nos totais/.test(await txt()),'a primeira opção volta para a do Conta Azul');
  // sem o financeiro próprio (031): a DRE abre, sem o botão
  await entra({sem2:true});await espera(/Receita Bruta/);
  ok(!/Onde cada categoria entra/.test(await txt()),'banco sem a 031: a DRE continua, sem o botão');
  ok(!er.length,'sem erro na página'+(er.length?': '+er[0]:''));
  await b.close();await db.close()}

(async()=>{
  let PG=null;for(const d of [process.env.PGLITE,...(process.env.NODE_PATH||'').split(path.delimiter)].filter(Boolean)){try{PG=require(require.resolve('@electric-sql/pglite',{paths:[d,path.join(d,'node_modules')]}));break}catch(e){}}
  await banco(PG);await tela(PG);
  console.log(falhas?`\n${falhas} falha(s)`:'\nTudo certo');process.exit(falhas?1:0)})().catch(e=>{console.error(e);process.exit(1)});
