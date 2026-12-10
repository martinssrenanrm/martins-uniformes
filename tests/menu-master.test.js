// Teste: menu master no computador (Início, Favoritos, Importações, Frente de caixa, Produtos, Compras, Financeiro, Estoque, Relatórios).
// Confere: as contas da migração 030 (produtos e estoque do Conta Azul, lista de vendas), quem vê o menu (só master, só no computador),
// quem marca o master (Ajustes › Acessos), favoritos, as telas novas em 360×640 e no computador, e que nada de serviço aparece.
// Rodar: NODE_PATH=$(npm root -g) node tests/menu-master.test.js
// PRINTS=<pasta> guarda os prints. PGLITE=<pasta com node_modules/@electric-sql/pglite> testa também o SQL da 030.
const fs=require('fs'),path=require('path');
const R=path.resolve(__dirname,'..');let falhas=0;const ok=(c,m,d)=>{console.log((c?'  ✔ ':'  ✘ ')+m+(!c&&d!==undefined?'\n      '+JSON.stringify(d).slice(0,400):''));if(!c)falhas++};
(async()=>{
  console.log('1) Banco (migração 030)');
  let PG=null;for(const d of [process.env.PGLITE,...(process.env.NODE_PATH||'').split(path.delimiter)].filter(Boolean)){try{PG=require(require.resolve('@electric-sql/pglite',{paths:[d,path.join(d,'node_modules')]}));break}catch(e){}}
  if(!PG)console.log('  – pulado: PGlite não instalado (defina PGLITE=<pasta> para testar o SQL)');
  else{const db=new PG.PGlite();
    await db.exec(`create role anon; create role authenticated;
      create table public.ca_registros(tipo text not null, id text not null, dados jsonb not null, data date, alterado_em timestamptz, sincronizado timestamptz not null default now(), primary key(tipo,id));
      create table public.ca_vendas(id uuid primary key, numero integer, data date, cliente_id text, cliente_nome text, situacao text, tipo text, total numeric(14,2),
        dados jsonb not null default '{}', sincronizado timestamptz not null default now(), vendedor text);
      create table public.permite(g boolean); insert into public.permite values (true);
      create function public.eh_gestao() returns boolean language sql stable as 'select g from public.permite';`);
    const P=(id,o)=>`('produtos','${id}','${JSON.stringify({tipo:'PRODUCT',status:'ATIVO',...o})}')`;
    await db.exec(`insert into public.ca_registros(tipo,id,dados) values
      ${P('p1',{codigo:'PC01',nome:'Camisa Polo Azul M',saldo:10,custo_medio:20,valor_venda:45,estoque_minimo:5,estoque_maximo:50})},
      ${P('p2',{codigo:'PC02',nome:'Camisa Polo Azul G',saldo:2,custo_medio:20,valor_venda:45,estoque_minimo:5})},
      ${P('p3',{codigo:'CA01',nome:'Calça Brim',saldo:0,custo_medio:30,valor_venda:80,estoque_minimo:0})},
      ${P('p4',{codigo:'JQ01',nome:'Jaleco',saldo:-1,custo_medio:25,valor_venda:70})},
      ${P('s1',{codigo:'SV01',nome:'Bordado no peito',tipo:'SERVICE',saldo:0})},
      ('contas_pagar','x1','{"nome":"Polo de outra tabela"}');
      insert into public.ca_vendas(id,numero,data,cliente_nome,situacao,tipo,total,vendedor) values
      ('00000000-0000-0000-0000-000000000001',101,'2026-12-10','Cliente A','FATURADO','SALE',300,'Paula'),
      ('00000000-0000-0000-0000-000000000002',102,'2026-12-09','Cliente B','APROVADO','SALE',200,null),
      ('00000000-0000-0000-0000-000000000003',103,'2026-12-10','Cliente C','CANCELADO','SALE',999,null),
      ('00000000-0000-0000-0000-000000000004',104,'2026-12-10','Cliente D','ORCAMENTO','SALE_PROPOSAL',50,null),
      ('00000000-0000-0000-0000-000000000005',90,'2026-10-01','Cliente E','FATURADO','SALE',80,null);`);
    const mig=fs.readFileSync(path.join(R,'supabase/migrations/030_produtos_estoque.sql'),'utf8');
    ok(!/\b(drop|truncate|delete|update|insert|alter)\b|create\s+or\s+replace/i.test(mig.replace(/--.*$/gm,'')),'a 030 só cria funções de leitura (sem drop, delete, update, insert, alter, create or replace)');
    await db.exec(mig);await db.exec(mig);ok(true,'roda duas vezes sem erro');
    const q=async s=>(await db.query(s)).rows[0].r;
    let r=await q(`select public.ca_produtos(null,'todos') r`);
    ok(r.resumo.n===4&&r.resumo.com_saldo===2&&+r.resumo.valor===240&&r.resumo.abaixo===1&&r.resumo.zerado===2,'resumo: 4 produtos (serviço fora), 2 com saldo, R$ 240 pelo custo médio, 1 abaixo do mínimo, 2 zerados',r.resumo);
    ok(r.achados===4&&r.lista.map(x=>x.codigo).join()==='CA01,PC02,PC01,JQ01','lista em ordem de nome, sem serviço',r.lista.map(x=>x.codigo));
    ok(+r.lista[1].saldo===2&&+r.lista[1].minimo===5&&+r.lista[1].preco===45&&+r.lista[1].custo===20,'cada produto: saldo, mínimo, preço e custo');
    r=await q(`select public.ca_produtos('polo','todos') r`);ok(r.achados===2,'busca pelo nome (sem diferença de maiúscula)');
    r=await q(`select public.ca_produtos('pc0','todos') r`);ok(r.achados===2,'busca pelo começo do código');
    r=await q(`select public.ca_produtos(null,'abaixo') r`);ok(r.achados===1&&r.lista[0].codigo==='PC02','filtro abaixo do mínimo');
    r=await q(`select public.ca_produtos(null,'zerado') r`);ok(r.achados===2,'filtro zerados (saldo zero ou negativo)');
    r=await q(`select public.ca_produtos(null,'com_saldo') r`);ok(r.achados===2,'filtro com saldo');
    r=await q(`select public.ca_produtos(null,'nenhum') r`);ok(r.achados===0&&!r.lista.length&&r.resumo.n===4,'"nenhum": só o resumo, sem lista (tela Início)');
    r=await q(`select public.vendas_lista('2026-12-01','2026-12-10') r`);
    ok(r.n===2&&+r.total===500&&r.lista.map(x=>x.numero).join()==='101,102'&&r.atualizado,'vendas do período: só aprovadas e faturadas (cancelada e orçamento fora), a mais nova primeiro, com total e atualizado',r);
    ok(await q(`select public.vendas_lista('2026-01-01','2026-12-10') r`)===null&&await q(`select public.vendas_lista('2026-12-10','2026-12-01') r`)===null,'período de mais de 62 dias ou invertido: nada');
    await db.exec(`update public.permite set g=false`);
    ok(await q(`select public.ca_produtos(null,'todos') r`)===null&&await q(`select public.vendas_lista('2026-12-01','2026-12-10') r`)===null,'quem não é da gestão não vê');
    ok((await db.query(`select (select count(*) from public.ca_registros)::int+(select count(*) from public.ca_vendas)::int n`)).rows[0].n===11,'nada foi apagado nem mudado');
  }

  console.log('2) Tela: menu master (só no computador, só master)');
  const { chromium } = require('playwright');
  const b=await chromium.launch();const er=[];
  const app=fs.readFileSync(path.join(R,'app.html'),'utf8');
  const html=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script>window.MARTINS_SB={url:'https://teste.supabase.co',key:'anon'}</script></head><body>${app}</body></html>`;
  const ctx=await b.newContext({viewport:{width:1280,height:800},timezoneId:'America/Sao_Paulo'});
  await ctx.route('https://app.martins.test/**',r=>r.fulfill({contentType:'text/html',body:html}));
  await ctx.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){}}})}'}));
  const p=await ctx.newPage();p.on('pageerror',e=>er.push(e.message));
  await p.clock.setFixedTime(new Date('2026-12-10T10:00:00-03:00'));
  await p.goto('https://app.martins.test/');await p.waitForFunction(()=>typeof seed==='function',null,{timeout:20000});await p.waitForTimeout(800);
  const abre=async(o={})=>{await p.evaluate(o=>{seed();state=normalizar(state);
      const gs=state.usuarios.filter(u=>u.perfil==='gestao');const u=gs[0];u.pessoa=state.pessoas[0].id;
      if(!gs[1])state.usuarios.push({id:'u-outra',email:'outra@teste.local',nome:'Outra Gestão',perfil:'gestao',hash:null,salt:null});
      if(o.master!==false)u.master=true;if(o.outroMaster)state.usuarios.find(x=>x.id!==u.id&&x.perfil==='gestao').master=true;if(o.perfil)u.perfil=o.perfil;if(o.favs)u.favs=o.favs;
      SESSAO={id:u.id,email:u.email};NV.pronto=true;NV.erro='';ui.inicio=null;ui.sheet=null;ui.fin=null;ui.finCx=null;ui.mmC=null;ui.mmP=null;ui.mmAb=null;ui.mmFavEd=false;ui.finVdSem=false;
      window.PED=[];const reg=(k,v)=>{window.PED.push(k);return v};
      const PRODS=[{id:'p1',codigo:'PC01',nome:'Camisa Polo Azul M',saldo:10,custo:20,preco:45,minimo:5,maximo:50},{id:'p2',codigo:'PC02',nome:'Camisa Polo Azul G',saldo:2,custo:20,preco:45,minimo:5,maximo:0},{id:'p3',codigo:'CA01',nome:'Calça Brim',saldo:0,custo:30,preco:80,minimo:0,maximo:0}];
      NV.db={ev:{metricas:async()=>({}),vendasPedido:async()=>[],orcAbertos:async()=>[],
        finResumo:async()=>reg('finResumo',{receber:{vencido:{n:2,v:500},hoje:{n:1,v:100}},pagar:{vencido:{n:0,v:0},hoje:{n:3,v:900}},atualizado:'2026-12-10T05:00:00Z'}),finLista:async()=>[],
        finCaixa:async(de,ate)=>reg('finCaixa:'+de+':'+ate,{entradas:{n:5,v:10000},saidas:{n:4,v:4000},contas:[]}),finDre:async()=>({}),
        vendasRel:async(de,ate)=>reg('vendasRel:'+de+':'+ate,{de,ate,total:25300.5,n:12,novos:{n:3,v:5200},orcamentos:{n:20},meses:[],vendedores:[],produtos:[],clientes:[],sem_detalhe:{n:0,v:0}}),
        ...(o.semFuncao?{}:{caProdutos:async(q,f)=>{const L=f==='nenhum'?[]:PRODS.filter(x=>!q||x.nome.toLowerCase().includes(q.toLowerCase())).filter(x=>f!=='abaixo'||x.minimo&&x.saldo<x.minimo);return reg('caProdutos:'+(q||'')+':'+f,{resumo:{n:3,com_saldo:2,valor:240,abaixo:1,zerado:1},achados:L.length,lista:L,atualizado:'2026-12-10T05:52:00Z'})},
          vendasLista:async(de,ate)=>reg('vendasLista:'+de+':'+ate,{n:2,total:500,atualizado:'2026-12-09T19:18:00Z',lista:[{numero:101,data:'2026-12-10',situacao:'FATURADO',total:300,cliente:'CLIENTE TESTE A',vendedor:'Vendedora Teste'},{numero:102,data:'2026-12-10',situacao:'APROVADO',total:200,cliente:'CLIENTE TESTE B',vendedor:null}]})})},sinal:{ouvir:()=>{}}};
      EV.fila=[];ui.tela=o.tela||'fabrica';render()},o);await p.waitForTimeout(200);await p.evaluate(()=>render());await p.waitForTimeout(60)};
  const texto=()=>p.evaluate(()=>document.getElementById('app').innerText.replace(/\s+/g,' '));
  const nav=()=>p.evaluate(()=>document.getElementById('mmNav').innerText.replace(/\s+/g,' '));
  const vis=sel=>p.evaluate(sel=>{const e=document.querySelector(sel);return !!e&&getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().height>0},sel);
  const medidas=sel=>p.evaluate(sel=>[...document.querySelectorAll(sel)].filter(e=>e.getBoundingClientRect().height>0).map(e=>{const r=e.getBoundingClientRect();return [Math.round(r.height),parseFloat(getComputedStyle(e).fontSize),r.right<=innerWidth+1,e.textContent.trim().slice(0,30)]}),sel);

  await abre();
  ok(await vis('#mmNav'),'master no computador: o menu aparece na barra lateral');
  let t=await nav();
  ok(/^master Início Favoritos Importações Frente de caixa Produtos Compras Financeiro Estoque Relatórios$/i.test(t),'itens na ordem pedida (sem Serviços e sem Antecipações)',t);
  ok(!/servi|antecipa/i.test(t),'nada de serviço nem antecipação');
  ok(await p.evaluate(()=>{const n=[...document.querySelectorAll('.nav .wrap > .nb')].map(b=>b.dataset.t||b.dataset.a);return n.join()==='hoje,fabrica,pedidos,novo,gestor,cadastros,menu'}),'os botões de sempre continuam no mesmo lugar (o menu fica embaixo deles)');
  ok(!(await p.evaluate(()=>window.PED.length)),'abrir o app não busca nada do menu (sem gastar tráfego)');
  let m=await medidas('#mmNav .nb');ok(m.length===9&&m.every(([h,f])=>h>=48&&f>=16),'botões do menu com 48px ou mais e letra 16px ou mais',m);
  if(process.env.PRINTS)await p.screenshot({path:path.join(process.env.PRINTS,'menu-master.png')});
  // abrir os grupos
  for(const g of ['imp','prod','compras','fin','est','rel'])await p.click(`#mmNav [data-a=mmGr][data-v=${g}]`);
  t=await nav();
  ok(/Importações Importar fichas \(PDF ou Word\) Importar mockups Vendas do Conta Azul sem pedido Orçamentos em aberto Clientes do Conta Azul \(planilha\) Quadro do Trello \(arquivo \.json\)/.test(t),'Importações: fichas, mockups, vendas e orçamentos do Conta Azul, clientes e Trello',t);
  ok(/Produtos Produtos da fábrica Produtos no Conta Azul Compras Lista de compras Contas a pagar Terceirizados/.test(t),'Produtos e Compras');
  ok(/Financeiro A receber e a pagar Entrou e saiu \(caixa\) Resultado \(DRE\) Estoque Tecidos e aviamentos Produtos prontos \(Conta Azul\) Abaixo do estoque mínimo Relatórios Vendas e orçamentos Resultado \(DRE\) Faturamento e produção Painel do gestor/.test(t),'Financeiro, Estoque e Relatórios');
  m=await medidas('#mmNav .nb');ok(m.every(([h,f])=>h>=48&&f>=16),'sub-itens também com 48px e 16px');
  ok(await p.evaluate(()=>{const w=document.querySelector('.nav .wrap');return w.scrollHeight>w.clientHeight?getComputedStyle(w).overflowY==='auto':true}),'com tudo aberto, a barra rola (nada fica escondido)');
  if(process.env.PRINTS)await p.screenshot({path:path.join(process.env.PRINTS,'menu-master-aberto.png')});
  await p.click('#mmNav [data-a=mmGr][data-v=imp]');ok(!/Importar fichas/.test(await nav()),'tocar de novo no grupo fecha');

  console.log('3) Início');
  await p.click('#mmNav [data-v=inicio]');await p.waitForTimeout(150);t=await texto();
  ok(await p.evaluate(()=>ui.tela==='mm'&&document.querySelector('#mmNav [data-v=inicio]').getAttribute('aria-current')==='page'),'Início fica marcado na barra');
  ok(/Contas de hoje A receber vencido 2 contas R\$ 500,00 A receber hoje 1 conta R\$ 100,00 A pagar vencido 0 contas — A pagar hoje 3 contas R\$ 900,00/.test(t),'contas de hoje: a receber e a pagar, vencido e hoje',t.slice(0,400));
  ok(/Caixa de dezembro de 2026 Entrou R\$ 10\.000,00 Saiu R\$ 4\.000,00 Resultado R\$ 6\.000,00/.test(t),'caixa do mês: entrou, saiu e resultado');
  ok(/Vendas do mês R\$ 25\.300,50 Vendas 12 Clientes novos 3 Orçamentos feitos 20/.test(t),'vendas do mês, clientes novos e orçamentos');
  ok(/Produção \d+ pedidos? Atrasando \d+ Atenção \d+ Em dia \d+/.test(t),'produção: pedidos atrasando, em atenção e em dia');
  ok(/Estoque de produtos \(Conta Azul\) R\$ 240,00 pelo custo médio Produtos com saldo 2 Abaixo do estoque mínimo 1/.test(t),'estoque de produtos do Conta Azul');
  let pd=await p.evaluate(()=>window.PED.slice());
  ok(pd.includes('finCaixa:2026-12-01:2026-12-31')&&pd.includes('vendasRel:2026-12-01:2026-12-31')&&pd.includes('caProdutos::nenhum'),'busca o mês de hoje e só o resumo do estoque',pd);
  const n0=pd.length;await p.evaluate(()=>{render();render()});await p.waitForTimeout(80);
  ok(await p.evaluate(()=>window.PED.length)===n0,'desenhar a tela de novo não busca de novo (guarda 10 minutos)');
  if(process.env.PRINTS)await p.screenshot({path:path.join(process.env.PRINTS,'menu-master-inicio.png')});
  await p.click('[data-a=mmIr][data-v="est:abaixo"]');await p.waitForTimeout(150);t=await texto();
  ok(/Abaixo do estoque mínimo/i.test(t)&&/Camisa Polo Azul G Código PC02 · Mínimo 5 un\. · Preço R\$ 45,00 2 un\./.test(t)&&!/Camisa Polo Azul M/.test(t),'"Ver o que está abaixo do mínimo" abre a lista filtrada',t.slice(0,500));

  console.log('4) Produtos no Conta Azul');
  await p.evaluate(()=>A.mmIr({v:'prod:ca'}));await p.waitForTimeout(150);t=await texto();
  ok(/Produtos no Conta Azul/i.test(t)&&/Produtos cadastrados 3 Com saldo 2 Valor em estoque \(custo médio\) R\$ 240,00 Abaixo do mínimo 1/.test(t)&&/3 produtos\./.test(t),'resumo e a lista toda');
  ok(await p.evaluate(()=>document.querySelector('#mmNav [data-v="prod:ca"]').getAttribute('aria-current')==='page'),'o item fica marcado na barra');
  await p.fill('#mmPq','polo');await p.click('[data-a=mmPq]');await p.waitForTimeout(150);t=await texto();
  ok(/2 produtos com "polo"/.test(t)&&!/Calça Brim/.test(t),'busca pelo nome');
  ok(await p.evaluate(()=>window.PED.includes('caProdutos:polo:todos')),'a busca vai ao banco (nome ou código)');
  await p.click('[data-a=mmPlimpa]');await p.waitForTimeout(150);ok(/3 produtos\./.test(await texto()),'Limpar volta à lista toda');
  ok(await p.evaluate(()=>!document.querySelector('#app [data-a*=Salva],#app [data-a*=salva]')),'só para ver: nada de mudar preço ou saldo no app');

  console.log('5) Frente de caixa');
  await p.evaluate(()=>A.mmIr({v:'caixa'}));await p.waitForTimeout(150);t=await texto();
  ok(/Vender no balcão \(com nota e recebimento\) continua no Conta Azul por enquanto/.test(t),'avisa que vender no balcão continua no Conta Azul');
  ok(/R\$ 500,00 2 vendas aprovadas ou faturadas hoje\. Atualizado em \S* ?09\/12 às 16:18\./.test(t),'total do dia e quando as vendas foram atualizadas',t.slice(0,400));
  ok(/CLIENTE TESTE A Venda 101 · 10\/12\/2026 · Faturada · Vendedora Teste R\$ 300,00/.test(t),'cada venda: cliente, número, dia, situação, quem vendeu e valor');
  ok(await p.evaluate(()=>window.PED.includes('vendasLista:2026-12-10:2026-12-10')),'Hoje: busca só o dia');
  await p.click('[data-a=mmCxP][data-v="7"]');await p.waitForTimeout(150);
  ok(await p.evaluate(()=>window.PED.includes('vendasLista:2026-12-04:2026-12-10')),'7 dias');
  await p.click('[data-a=mmCxP][data-v=mes]');await p.waitForTimeout(150);
  ok(await p.evaluate(()=>window.PED.includes('vendasLista:2026-12-01:2026-12-10')),'Este mês');
  if(process.env.PRINTS)await p.screenshot({path:path.join(process.env.PRINTS,'menu-master-caixa.png')});

  console.log('6) Favoritos');
  await p.evaluate(()=>A.mmIr({v:'fav'}));await p.waitForTimeout(100);t=await texto();
  ok(/Você ainda não tem atalhos/.test(t),'sem atalhos: mostra a lista para escolher');
  await p.click('[data-a=mmFavTog][data-v="fin:dre"]');await p.click('[data-a=mmFavTog][data-v="compras:lista"]');await p.waitForTimeout(80);
  ok(await p.evaluate(()=>JSON.stringify(usuarioAtual().favs))==='["fin:dre","compras:lista"]','guarda os atalhos da pessoa (no usuário dela)');
  await p.click('[data-a=mmFavEd]');await p.waitForTimeout(80);t=await texto();
  ok(/Seus atalhos\. Só você vê\. Resultado \(DRE\) Lista de compras Mudar os atalhos/.test(t),'mostra os atalhos escolhidos');
  if(process.env.PRINTS)await p.screenshot({path:path.join(process.env.PRINTS,'menu-master-favoritos.png')});
  await p.click('.mm-fav[data-v="compras:lista"]');await p.waitForTimeout(120);
  ok(await p.evaluate(()=>ui.sheet&&ui.sheet.t==='compras'),'o atalho abre a Lista de compras');
  await p.evaluate(()=>{ui.sheet=null;usuarioAtual().favs=Array.from({length:12},(_,i)=>MM_ITENS()[i+2].id);ui.mmFavEd=true;render()});
  await p.evaluate(()=>A.mmFavTog({v:'rel:painel'}));ok(await p.evaluate(()=>usuarioAtual().favs.length===12),'no máximo 12 atalhos');

  console.log('7) Os itens levam às telas que já existem');
  const vai=async(id,f)=>{await p.evaluate(id=>A.mmIr({v:id}),id);await p.waitForTimeout(120);return p.evaluate(f)};
  ok(await vai('prod:fab',()=>ui.tela==='cadastros'&&ui.cad==='produtos'),'Produtos da fábrica → Cadastros › Produtos');
  ok(await vai('est:ins',()=>ui.tela==='cadastros'&&ui.cad==='estoque'),'Tecidos e aviamentos → Cadastros › Estoque');
  ok(await vai('compras:terc',()=>ui.tela==='cadastros'&&ui.cad==='forn'),'Terceirizados → Cadastros › Terceirizados');
  ok(await vai('fin:resumo',()=>ui.tela==='fin'),'A receber e a pagar → Financeiro');
  ok(await vai('fin:dre',()=>ui.sheet&&ui.sheet.t==='finDre'),'Resultado (DRE)');
  ok(await vai('rel:vendas',()=>ui.sheet&&ui.sheet.t==='finVd'),'Vendas e orçamentos');
  ok(await vai('rel:fat',()=>ui.tela==='gestor'&&ui.gt==='res'),'Faturamento e produção → Painel do gestor › Resultados');
  ok(await vai('imp:orc',()=>ui.sheet&&ui.sheet.t==='orc'),'Orçamentos em aberto');
  ok(await vai('imp:vendas',()=>ui.sheet&&ui.sheet.t==='cav'),'Vendas do Conta Azul sem pedido');

  console.log('8) Quem vê e quem marca o master');
  await p.setViewportSize({width:360,height:640});await p.waitForTimeout(100);
  ok(!(await vis('#mmNav')),'no celular o menu master não aparece');
  await p.evaluate(()=>A.mmIr({v:'inicio'}));await p.waitForTimeout(150);
  m=await medidas('#app button');
  ok(m.every(([h,f,d])=>h>=48&&f>=16&&d),'Início em 360×640: botões com 48px ou mais, letra 16px ou mais',m.filter(([h,f,d])=>!(h>=48&&f>=16&&d)));
  ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Início cabe em 360');
  if(process.env.PRINTS)await p.screenshot({path:path.join(process.env.PRINTS,'menu-master-inicio-360.png')});
  for(const v of ['prod:ca','caixa','fav']){await p.evaluate(v=>{ui.mmFavEd=false;A.mmIr({v})},v);await p.waitForTimeout(150);
    m=await medidas('#app button');ok(m.every(([h,f,d])=>h>=48&&f>=16&&d)&&await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),v+' em 360×640: botões 48px/16px e cabe',m.filter(([h,f,d])=>!(h>=48&&f>=16&&d)))}
  if(process.env.PRINTS){await p.evaluate(()=>{A.mmIr({v:'prod:ca'});document.getElementById('toast').innerHTML='';window.scrollTo(0,0)});await p.waitForTimeout(150);await p.screenshot({path:path.join(process.env.PRINTS,'menu-master-produtos-360.png')})}
  await p.setViewportSize({width:1280,height:800});
  await abre({master:false,outroMaster:true});
  ok(!(await vis('#mmNav'))&&!(await nav()),'gestão que não é master não vê o menu');
  await p.evaluate(()=>{ui.tela='mm';ui.mm='inicio';render()});ok(await p.evaluate(()=>ui.tela==='fabrica'),'e não abre a tela do menu nem pelo endereço');
  await p.evaluate(()=>{ui.tela='cadastros';ui.cad='ajustes';render()});await p.waitForTimeout(100);t=await texto();
  ok(!(await p.evaluate(()=>!!document.querySelector('[data-a=acsMaster]')))&&/Só quem é master marca ou tira: /.test(t),'gestão comum não marca nem tira master (vê quem é)');
  ok(await p.evaluate(()=>{const u=state.usuarios.find(x=>x.master);A.acsMaster({id:usuarioAtual().id});return !usuarioAtual().master&&!!u.master}),'nem chamando a ação direto');
  await abre({master:false});
  ok(await p.evaluate(()=>!state.usuarios.some(u=>u.master)),'banco novo: ninguém é master');
  await p.evaluate(()=>{ui.tela='cadastros';ui.cad='ajustes';render()});await p.waitForTimeout(100);
  ok(await p.evaluate(()=>document.querySelectorAll('[data-a=acsMaster]').length===state.usuarios.filter(u=>u.perfil==='gestao').length),'sem nenhum master, a gestão marca o primeiro (só em quem é da gestão)');
  await p.evaluate(()=>A.acsMaster({id:usuarioAtual().id}));await p.waitForTimeout(80);
  ok(await p.evaluate(()=>usuarioAtual().master===true&&document.body.classList.contains('master')),'tornou-se master: o menu aparece');
  ok(await p.evaluate(()=>{const e=EV.fila.filter(e=>e.tipo==='acesso.alterado').pop();return !!e&&e.ref===usuarioAtual().id&&e.de==='gestao'&&e.para==='master'}),'fica registrado (evento acesso.alterado, de gestão para master)');
  if(process.env.PRINTS){await p.evaluate(()=>document.getElementById('Permissoes').previousElementSibling?.scrollIntoView());await p.evaluate(()=>[...document.querySelectorAll('#app h2')].find(h=>/Acessos ao sistema/.test(h.textContent)).scrollIntoView());await p.screenshot({path:path.join(process.env.PRINTS,'menu-master-acessos.png')})}
  const outra=await p.evaluate(()=>state.usuarios.find(x=>x.perfil==='gestao'&&x.id!==usuarioAtual().id).id);
  await p.evaluate(id=>A.acsMaster({id}),outra);ok(await p.evaluate(id=>state.usuarios.find(x=>x.id===id).master===true,outra),'master marca outra pessoa da gestão');
  await p.evaluate(id=>A.acsMaster({id}),outra);ok(await p.evaluate(id=>!state.usuarios.find(x=>x.id===id).master,outra),'e tira');
  await p.evaluate(()=>A.acsMaster({id:usuarioAtual().id}));ok(await p.evaluate(()=>usuarioAtual().master===true),'o único master não se tira (precisa ficar pelo menos um)');
  ok(await p.evaluate(()=>{const u=usuarioAtual();A.acsPerfilSel({id:u.id,v:'escritorio'});return u.perfil==='gestao'}),'o único master não sai da gestão');
  const esc_=await p.evaluate(()=>{const u=state.usuarios.find(x=>x.perfil==='escritorio')||state.usuarios.find(x=>x.perfil!=='gestao');return u&&u.id});
  if(esc_){await p.evaluate(id=>A.acsMaster({id}),esc_);ok(await p.evaluate(id=>!state.usuarios.find(x=>x.id===id).master,esc_),'quem não é da gestão não vira master')}
  await abre({perfil:'escritorio'});ok(!(await vis('#mmNav')),'escritório não vê o menu (mesmo marcado no banco)');
  await abre({semFuncao:true});await p.evaluate(()=>{ui.mmAb={prod:true,est:true};render()});t=await nav();
  ok(!/Produtos no Conta Azul|Produtos prontos|Frente de caixa/.test(t)&&/Produtos da fábrica/.test(t),'banco sem a migração 030: os itens que dependem dela não aparecem');
  ok(!er.length,'sem erros de JavaScript'+(er.length?': '+er.slice(0,3).join(' | '):''));
  await b.close();
  console.log(falhas?`\n${falhas} FALHA(S)`:'\nTudo certo.');process.exit(falhas?1:0)
})().catch(e=>{console.error(e);process.exit(1)});
