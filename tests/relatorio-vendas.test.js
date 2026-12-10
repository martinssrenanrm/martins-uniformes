// Teste: relatório de vendas e orçamentos em aberto (migração 029; menu › Financeiro › Vendas e orçamentos; Escritório › Orçamentos em aberto).
// Confere: as contas do banco (total, por mês, vendedor, peças, clientes novos, orçamentos que viraram venda), quem vê,
// a tela em 360×640 e o orçamento que vira pedido (a mesma conferência da venda do Conta Azul).
// Rodar: NODE_PATH=$(npm root -g) node tests/relatorio-vendas.test.js
// PRINTS=<pasta> guarda os prints. PGLITE=<pasta com node_modules/@electric-sql/pglite> testa também o SQL da 029.
const fs=require('fs'),path=require('path');
const R=path.resolve(__dirname,'..');let falhas=0;const ok=(c,m,d)=>{console.log((c?'  ✔ ':'  ✘ ')+m+(!c&&d!==undefined?'\n      '+JSON.stringify(d).slice(0,400):''));if(!c)falhas++};
(async()=>{
  console.log('1) Banco (migração 029)');
  let PG=null;for(const d of [process.env.PGLITE,...(process.env.NODE_PATH||'').split(path.delimiter)].filter(Boolean)){try{PG=require(require.resolve('@electric-sql/pglite',{paths:[d,path.join(d,'node_modules')]}));break}catch(e){}}
  if(!PG)console.log('  – pulado: PGlite não instalado (defina PGLITE=<pasta> para testar o SQL)');
  else{const db=new PG.PGlite();
    await db.exec(`create role anon; create role authenticated;
      create table public.ca_vendas(id uuid primary key, numero integer, data date, criado_em timestamp, alterado_em timestamp, cliente_id text, cliente_nome text,
        situacao text, tipo text, origem text, total numeric(14,2), dados jsonb not null default '{}', sincronizado timestamptz not null default now(),
        vendedor text, itens jsonb, detalhe jsonb, detalhe_em timestamptz);
      create table public.permite(g boolean, e boolean); insert into public.permite values (true, true);
      create function public.eh_gestao() returns boolean language sql stable as 'select g from public.permite';
      create function public.ca_pode_buscar() returns boolean language sql stable as 'select e from public.permite';`);
    let k=0;const uid=()=>'00000000-0000-0000-0000-'+String(++k).padStart(12,'0');
    const V=(n,data,sit,total,cli,o={})=>`('${uid()}',${n},'${data}','${sit}','${/ORCAMENTO/.test(sit)?'SALE_PROPOSAL':'SALE'}',${total},'${cli}','Cliente ${cli}',${o.vend===undefined?'null':`'${o.vend}'`},${o.itens?`'${JSON.stringify(o.itens)}'`:'null'},${o.det?"now()":'null'})`;
    await db.exec(`insert into public.ca_vendas(id,numero,data,situacao,tipo,total,cliente_id,cliente_nome,vendedor,itens,detalhe_em) values
      ${V(1,'2026-10-05','FATURADO',300,'a',{vend:'Paula',det:1,itens:[{nome:'Polo',quantidade:10,valor:20,tipo:'PRODUTO'},{nome:'Bordado',quantidade:1,valor:100,tipo:'SERVICO'}]})},
      ${V(2,'2026-12-02','APROVADO',1000,'a',{vend:'Paula',det:1,itens:[{nome:'Polo',quantidade:30,valor:20,tipo:'PRODUTO'},{nome:'Calça',quantidade:10,valor:40,tipo:'PRODUTO'}]})},
      ${V(3,'2026-12-05','FATURADO',500,'b',{vend:'',det:1,itens:[]})},
      ${V(4,'2026-12-09','APROVADO',200,'c')},
      ${V(5,'2026-12-10','CANCELADO',999,'c')},
      ${V(6,'2026-11-28','ORCAMENTO',800,'b')},
      ${V(7,'2026-12-01','ORCAMENTO',1200,'a',{det:1,itens:[{nome:'Polo',quantidade:40,valor:30,tipo:'PRODUTO'}]})},
      ${V(8,'2026-12-03','ORCAMENTO_RECUSADO',50,'d')},
      ${V(9,'2026-12-08','ORCAMENTO',70,'e')},
      ${V(10,'2026-06-01','ORCAMENTO',10,'f')};`);
    const mig=fs.readFileSync(path.join(R,'supabase/migrations/029_vendas_relatorio.sql'),'utf8');
    ok(!/\b(drop|truncate|delete|update|insert|alter)\b|create\s+or\s+replace/i.test(mig.replace(/--.*$/gm,'')),'a 029 só cria funções de leitura (sem drop, delete, update, insert, alter, create or replace)');
    await db.exec(mig);await db.exec(mig);ok(true,'roda duas vezes sem erro');
    const q=async s=>(await db.query(s)).rows[0].r;
    const r=await q(`select public.vendas_relatorio('2026-12-01','2026-12-31') r`);
    ok(+r.total===1700&&r.n===3,'dezembro: 3 vendas aprovadas/faturadas, R$ 1.700 (cancelada e orçamentos ficam de fora)',r);
    ok(r.meses.length===1&&r.meses[0].mes==='2026-12'&&+r.meses[0].total===1700,'por mês');
    ok(r.sem_detalhe.n===1&&+r.sem_detalhe.v===200,'1 venda ainda sem vendedor e peças (chegam de madrugada)',r.sem_detalhe);
    ok(r.vendedores.length===2&&r.vendedores[0].nome==='Paula'&&+r.vendedores[0].total===1000&&r.vendedores[1].nome===null&&+r.vendedores[1].total===500,'por vendedor (sem vendedor no Conta Azul = null), só das que têm detalhe',r.vendedores);
    ok(r.produtos.length===2&&r.produtos[0].nome==='Polo'&&+r.produtos[0].qt===30&&+r.produtos[0].v===600&&r.produtos[1].nome==='Calça'&&+r.produtos[1].v===400,'peças mais vendidas, pela quantidade × valor',r.produtos);
    ok(r.clientes_n===3&&r.clientes[0].nome==='Cliente a'&&r.clientes[0].novo===false&&r.clientes.find(c=>c.nome==='Cliente b').novo===true,'clientes: quem já comprava antes do período não é novo',r.clientes);
    ok(r.novos.n===2&&+r.novos.v===700,'clientes novos no período: 2, R$ 700');
    ok(r.orcamentos.n===3&&+r.orcamentos.v===1320&&r.orcamentos.recusados===1&&r.orcamentos.comprou===1&&+r.orcamentos.comprou_v===1200,'orçamentos de dezembro: 3, 1 recusado, 1 em que o cliente comprou em até 60 dias',r.orcamentos);
    const nov=await q(`select public.vendas_relatorio('2026-11-01','2026-11-30') r`);
    ok(nov.orcamentos.n===1&&nov.orcamentos.comprou===1,'orçamento de novembro com venda do mesmo cliente em dezembro conta como "comprou"',nov.orcamentos);
    ok(await q(`select public.vendas_relatorio('2025-01-01','2026-12-31') r`)===null&&await q(`select public.vendas_relatorio('2026-12-31','2026-12-01') r`)===null,'período de mais de 400 dias ou invertido: nada');
    const A=await q(`select public.orcamentos_abertos('2026-09-01') r`);
    ok(A.map(x=>x.numero).join(',')==='9,7,6','orçamentos em aberto desde a data, o mais novo primeiro (recusado e muito antigo ficam de fora)',A.map(x=>x.numero));
    ok(A[1].itens.length===1&&A[1].cliente==='Cliente a'&&A[1].comprou===2&&A[0].comprou===null,'cada orçamento traz as peças e o número da venda se o cliente comprou depois',A);
    await db.exec(`update public.permite set g=false`);
    ok(await q(`select public.vendas_relatorio('2026-12-01','2026-12-31') r`)===null,'quem não é da gestão não vê o relatório');
    ok(Array.isArray(await q(`select public.orcamentos_abertos('2026-09-01') r`)),'o escritório vê os orçamentos em aberto');
    await db.exec(`update public.permite set e=false`);
    ok(await q(`select public.orcamentos_abertos('2026-09-01') r`)===null,'o chão de fábrica não vê os orçamentos');
    ok((await db.query(`select count(*)::int n from public.ca_vendas`)).rows[0].n===10,'nada foi apagado nem mudado');
  }
  if(process.argv.includes('--so-sql')){console.log(falhas?`\n${falhas} FALHA(S)`:'\nTudo certo.');process.exit(falhas?1:0)}
  console.log('2) Tela: Financeiro › Vendas e orçamentos (só gestão)');
  const { chromium } = require('playwright');
  const REL={de:'2026-12-01',ate:'2026-12-31',total:25300.5,n:12,meses:[{mes:'2026-12',total:25300.5,n:12}],sem_detalhe:{n:2,v:1300},
    vendedores:[{nome:'Vendedora Teste',total:18000,n:7},{nome:null,total:6000.5,n:3}],
    produtos:Array.from({length:14},(_,i)=>({nome:i?'Peça teste '+i:'Camisa Polo Piquet Manga Curta com Bordado no Peito',qt:100-i*5,v:9000-i*500,n:5})),
    clientes:[{nome:'ESCOLA TESTE',total:12000,n:2,novo:false},{nome:'EMPRESA NOVA TESTE',total:3000,n:1,novo:true}],clientes_n:9,novos:{n:3,v:5200},
    orcamentos:{n:20,v:90000,recusados:1,comprou:5,comprou_v:21000},atualizado:'2026-12-10T05:52:00Z'};
  const ORCS=it=>[{id:'o1',numero:9301,data:'2026-12-08',situacao:'ORCAMENTO',total:2400,cliente_id:'c1',cliente:'EMPRESA NOVA TESTE',vendedor:'Vendedora Teste',
      itens:[it('PCPV - Camisa Polo Viena','Na cor MARINHO - UNISSEX: M/5 - G/5',10,240)],detalhe:{cliente:{nome:'EMPRESA NOVA TESTE',documento:'33.333.333/0001-33'},observacoes:'Orçamento para janeiro',composicao_valor:{valor_liquido:2400},parcelas:[]},comprou:null},
    {id:'o2',numero:9302,data:'2026-12-07',situacao:'ORCAMENTO',total:900,cliente:'ESCOLA SEM PEÇAS',vendedor:null,itens:null,detalhe:null,comprou:null},
    {id:'o3',numero:9290,data:'2026-11-20',situacao:'ORCAMENTO',total:500,cliente:'CLIENTE QUE COMPROU',vendedor:null,itens:[it('Camiseta','P/10',10,50)],detalhe:{},comprou:9310}];
  const b=await chromium.launch();const er=[];
  const app=fs.readFileSync(path.join(R,'app.html'),'utf8');
  const html=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script>window.MARTINS_SB={url:'https://teste.supabase.co',key:'anon'}</script></head><body>${app}</body></html>`;
  const ctx=await b.newContext({viewport:{width:360,height:640},timezoneId:'America/Sao_Paulo'});
  await ctx.route('https://app.martins.test/**',r=>r.fulfill({contentType:'text/html',body:html}));
  await ctx.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){}}})}'}));
  const p=await ctx.newPage();p.on('pageerror',e=>er.push(e.message));
  await p.clock.setFixedTime(new Date('2026-12-10T10:00:00-03:00'));
  await p.goto('https://app.martins.test/');await p.waitForFunction(()=>typeof seed==='function',null,{timeout:20000});await p.waitForTimeout(800);
  const abre=async(perfil,o={})=>{await p.evaluate(([perfil,o,REL,ORCS])=>{seed();state=normalizar(state);
      const u=state.usuarios.find(u=>u.perfil==='gestao');u.perfil=perfil;u.pessoa=state.pessoas[0].id;SESSAO={id:u.id,email:u.email};NV.pronto=true;NV.erro='';ui.inicio=null;ui.sheet=null;ui.fin=null;ui.finCx=null;ui.orc=null;ui.cav=null;ui.finVdSem=false;ui.orcSem=false;
      const it=(nome,descricao,quantidade,valor)=>({id_item:'x',nome,descricao,tipo:'PRODUTO',quantidade,valor});window.OS=eval(ORCS)(it);window.PED=[];
      NV.db={ev:{metricas:async()=>({}),finResumo:async()=>({receber:{},pagar:{}}),finLista:async()=>[],vendasPedido:async()=>[],
        ...(o.semFuncao?{}:{vendasRel:async(de,ate)=>{window.PED.push(['rel',de,ate]);await new Promise(r=>setTimeout(r,40));return {...REL,de,ate}},orcAbertos:async desde=>{window.PED.push(['orc',desde]);return JSON.parse(JSON.stringify(window.OS))}})},sinal:{ouvir:()=>{}}};
      EV.fila=[];ui.tela=o.tela||'fin';if(o.tela==='fabrica'){ui.fz='esc';ui.escVer='ped'}render()},[perfil,o,REL,ORCS.toString()]);await p.waitForTimeout(250);await p.evaluate(()=>render());await p.waitForTimeout(80)};
  const texto=()=>p.evaluate(()=>document.getElementById('app').innerText.replace(/\s+/g,' '));
  const st=()=>p.evaluate(()=>document.querySelector('.sheet').innerText.replace(/\s+/g,' '));
  const medidas=sel=>p.evaluate(sel=>[...document.querySelectorAll(sel)].map(e=>{const r=e.getBoundingClientRect();return [r.height,parseFloat(getComputedStyle(e).fontSize),r.right<=innerWidth+1]}),sel);
  await abre('gestao');
  let t=await texto();
  ok(/Resultado \(DRE\).*Vendas e orçamentos/.test(t)||/Vendas e orçamentos/.test(t)&&/Ver as vendas/.test(t),'cartão "Vendas e orçamentos" no fim do Financeiro');
  ok(!(await p.evaluate(()=>window.PED.length)),'não busca nada antes de tocar (sem gastar tráfego)');
  await p.click('[data-a=finVdAbre]');await p.waitForTimeout(150);t=await st();
  ok(JSON.stringify(await p.evaluate(()=>window.PED.pop()))===JSON.stringify(['rel','2026-12-01','2026-12-31']),'abre no mês de hoje (01/12 a 31/12)');
  ok(/R\$ 25\.300,50 vendido 12 vendas/.test(t)&&/Valor médio por venda R\$ 2\.108,38/.test(t)&&/Clientes que compraram 3 novos \(primeira compra\), R\$ 5\.200,00 9/.test(t),'total, vendas, valor médio e clientes novos');
  ok(/Por vendedor Vendedora Teste 7 vendas · 75% R\$ 18\.000,00 Sem vendedor no Conta Azul 3 vendas · 25% R\$ 6\.000,50/.test(t),'por vendedor, com a parte de cada um');
  ok(/2 vendas \(R\$ 1\.300,00\) ainda sem vendedor e peças/.test(t),'avisa as vendas que ainda não têm vendedor e peças');
  ok(/Peças que mais saíram Camisa Polo Piquet/.test(t)&&/100 peças · 5 vendas R\$ 9\.000,00/.test(t)&&/Ver as 14 peças/.test(t)&&!/Peça teste 10/.test(t),'as 10 peças que mais saíram, com "Ver as 14 peças"');
  ok(/Quem mais comprou ESCOLA TESTE 2 vendas R\$ 12\.000,00 EMPRESA NOVA TESTE 1 venda · cliente novo R\$ 3\.000,00/.test(t),'quem mais comprou, marcando o cliente novo');
  ok(/Orçamentos feitos no período Orçamentos 20 orçamentos R\$ 90\.000,00 O cliente comprou depois 5 de 20 \(25%\) · em até 60 dias R\$ 21\.000,00 Recusados 1 orçamento/.test(t),'orçamentos: quantos, quantos viraram venda (%) e recusados');
  ok(/Ver os orçamentos em aberto/.test(t),'leva aos orçamentos em aberto');
  let m=await medidas('.sheet button');
  ok(m.length>=6&&m.every(([h,f,d])=>h>=48&&f>=16&&d),'botões com 48px ou mais, letra 16px ou mais, dentro da tela');
  ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&document.querySelector('.sheet').scrollWidth<=document.querySelector('.sheet').clientWidth+1),'cabe em 360');
  if(process.env.PRINTS){await p.screenshot({path:path.join(process.env.PRINTS,'vendas-relatorio.png')});await p.evaluate(()=>document.querySelector('.fin-h3:nth-of-type(2)')?.scrollIntoView());await p.evaluate(()=>[...document.querySelectorAll('.sheet .fin-h3')].find(e=>/Peças/.test(e.textContent)).scrollIntoView());await p.screenshot({path:path.join(process.env.PRINTS,'vendas-relatorio-pecas.png')})}
  await p.click('[data-a=finVdTodas]');await p.waitForTimeout(60);ok(/Peça teste 13/.test(await st()),'"Ver as 14 peças" mostra todas');
  await p.click('[data-a=finDreModo][data-v=ano]');await p.waitForTimeout(150);t=await st();
  ok(JSON.stringify(await p.evaluate(()=>window.PED.pop()))===JSON.stringify(['rel','2026-01-01','2026-12-31'])&&/Por mês dez\/26/.test(t),'Ano: busca o ano todo e mostra mês a mês');
  await p.click('[data-a=finDreMove][data-v="-1"]');await p.waitForTimeout(150);
  ok(JSON.stringify(await p.evaluate(()=>window.PED.pop()))===JSON.stringify(['rel','2025-01-01','2025-12-31']),'‹ volta um ano');
  ok(await p.evaluate(()=>!document.querySelector('.sheet input')),'só para ver: nenhum campo de lançar');
  await abre('escritorio');
  ok(!(await p.evaluate(()=>!!document.querySelector('[data-a=finVdAbre]'))),'o escritório não vê o relatório de vendas');
  await abre('gestao',{semFuncao:true});
  ok(!(await p.evaluate(()=>!!document.querySelector('[data-a=finVdAbre]'))),'banco sem a migração 029: o cartão não aparece');

  console.log('3) Escritório › Orçamentos em aberto: vira pedido');
  await abre('escritorio',{tela:'fabrica'});
  ok(await p.evaluate(()=>{const c=document.querySelector('[data-a=compras]'),v=document.querySelector('[data-a=orcAbrir]');return !!c&&!!v&&(c.compareDocumentPosition(v)&Node.DOCUMENT_POSITION_FOLLOWING)}),'botão "Orçamentos em aberto" embaixo da Lista de compras');
  ok(!(await p.evaluate(()=>window.PED.length)),'só busca os orçamentos quando alguém toca');
  await p.click('[data-a=orcAbrir]');await p.waitForTimeout(200);t=await st();
  ok(JSON.stringify(await p.evaluate(()=>window.PED.pop()))===JSON.stringify(['orc','2026-09-11']),'busca os orçamentos dos últimos 90 dias');
  ok(/Orçamentos em aberto/.test(t)&&/EMPRESA NOVA TESTE R\$ 2\.400,00 Orçamento 9301 · 08\/12 · vendeu: Vendedora Teste 10 Camisa Polo Viena/.test(t),'cada orçamento: cliente, valor, número, dia, quem vendeu e as peças');
  ok(/ESCOLA SEM PEÇAS.*As peças deste orçamento chegam do Conta Azul em alguns minutos/.test(t),'orçamento ainda sem peças avisa que elas estão chegando');
  ok(/O cliente já comprou depois \(1\)/.test(t)&&!/CLIENTE QUE COMPROU R\$/.test(t.split('O cliente já comprou depois')[0]),'o que o cliente já comprou depois fica separado, fechado');
  m=await medidas('.sheet button');
  ok(m.every(([h,f,d])=>h>=48&&f>=16&&d)&&await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'botões com 48px ou mais, letra 16px ou mais; cabe em 360');
  if(process.env.PRINTS)await p.screenshot({path:path.join(process.env.PRINTS,'orcamentos-abertos.png')});
  await p.click('[data-a=orcCriar][data-n="9301"]');await p.waitForTimeout(250);
  let r=await p.evaluate(()=>{const g=ui.sheet.grupos[0];return {t:ui.sheet.t,h:document.querySelector('#sheet h1').textContent,volta:!!document.querySelector('#sheet [data-a=orcAbrir]'),num:g.num,cli:g.cliente,cnpj:g.cnpj,n:g.itens.length,gr:g.itens[0]&&g.itens[0].g,obs:g.obs}});
  ok(r.t==='imp'&&/Criar pedido do orçamento 9301/.test(r.h)&&r.volta,'abre a conferência "Criar pedido do orçamento 9301", com "Voltar aos orçamentos"');
  ok(r.num==='9301'&&r.cli==='EMPRESA NOVA TESTE'&&r.cnpj==='33.333.333/0001-33'&&r.n===1&&JSON.stringify(r.gr)==='{"M":5,"G":5}'&&/janeiro/.test(r.obs),'número, empresa, CNPJ, peças, tamanhos e observação vêm prontos');
  if(process.env.PRINTS)await p.screenshot({path:path.join(process.env.PRINTS,'orcamento-criar.png')});
  const n0=await p.evaluate(()=>state.pedidos.length);
  await p.evaluate(()=>{const g=ui.sheet.grupos[0];g.entrega=new Date('2027-01-20T17:00').getTime();g.itens.forEach(x=>{if(!x.prod)x.prod=state.produtos[0].id});A.impWizard();A.wCriar()});await p.waitForTimeout(300);
  r=await p.evaluate(()=>{const ps=state.pedidos.filter(x=>fichasDe(x).includes('9301')),x=ps[0];return {n:ps.length,tot:state.pedidos.length,id:x&&x.id,dv:x&&x.daVenda,orc:x&&x.deOrc,q:state.lotes.filter(l=>x&&l.ped===x.id).reduce((a,l)=>a+l.qtd,0)}});
  ok(r.n===1&&r.tot===n0+1&&r.id==='9301'&&r.orc==='9301'&&r.q===10,'cria 1 pedido com o número do orçamento, marcado como feito do orçamento, com as 10 peças');
  await p.evaluate(()=>{ui.sheet=null;A.orcAbrir()});await p.waitForTimeout(200);t=await st();
  ok(/Já têm pedido \(1\)/.test(t)&&!/Criar pedido.*9301/.test(t.split('Já têm pedido')[0].replace(/ESCOLA SEM PEÇAS.*/,'')),'o orçamento sai dos em aberto e vai para "Já têm pedido"');
  await p.evaluate(()=>A.orcCriar({n:'9301'}));await p.waitForTimeout(150);
  ok(await p.evaluate(()=>state.pedidos.filter(x=>fichasDe(x).includes('9301')).length===1&&(!ui.sheet||ui.sheet.t!=='imp')),'tentar criar de novo não abre a conferência nem cria outro');
  // a venda do mesmo cliente chega depois, com outro número: avisa do pedido feito do orçamento
  await p.evaluate(()=>{ui.cav={ts:Date.now(),L:[{id:'v9',numero:9311,data:'2026-12-10',situacao:'APROVADO',total:2400,cliente:'EMPRESA NOVA TESTE',vendedor:null,itens:[],detalhe:{}}]};openSheet({t:'cav',lig:null})});await p.waitForTimeout(150);
  t=await st();ok(/O pedido 9301 foi feito do orçamento 9301 deste cliente\. Se esta venda é desse orçamento, toque em Já tem pedido no app/.test(t),'a venda que veio do orçamento avisa: "o pedido 9301 foi feito do orçamento…"');
  if(process.env.PRINTS)await p.screenshot({path:path.join(process.env.PRINTS,'venda-do-orcamento.png')});
  await p.evaluate(()=>A.cavLiga({n:'9311'}));await p.waitForTimeout(100);
  ok(await p.evaluate(()=>!!document.querySelector('[data-a=cavLigaOk][data-id="9301"]')),'em "Já tem pedido no app" o pedido do orçamento aparece para ligar');
  await p.evaluate(()=>A.cavLigaOk({n:'9311',id:'9301'}));await p.waitForTimeout(100);
  ok(await p.evaluate(()=>fichasDe(pedById('9301')).join()==='9301,9311'),'ligado: o pedido fica com os dois números (orçamento e venda)');
  // ligar um orçamento a um pedido que já existe
  await p.evaluate(()=>{ui.sheet=null;A.orcAbrir()});await p.waitForTimeout(200);
  await p.evaluate(()=>A.orcLiga({n:'9302'}));await p.waitForTimeout(100);
  const alvo=await p.evaluate(()=>{const b=document.querySelector('[data-a=orcLigaOk]');return b?b.dataset.id:null});
  ok(!!alvo,'"Já tem pedido no app" mostra pedidos para escolher');
  if(alvo){await p.evaluate(id=>{window.ORIG=JSON.parse(JSON.stringify(pedById(id)))},alvo);await p.evaluate(id=>A.orcLigaOk({n:'9302',id}),alvo);await p.waitForTimeout(100);
    const dif=await p.evaluate(id=>{const x=pedById(id),o=window.ORIG;return Object.keys({...x,...o}).filter(k=>!['ficha','marcos','qdc'].includes(k)&&JSON.stringify(x[k])!==JSON.stringify(o[k]))},alvo);
    ok(await p.evaluate(id=>fichasDe(pedById(id)).includes('9302'),alvo)&&!dif.length,'ligar só acrescenta o número do orçamento; nada mais do pedido muda'+(dif.length?': '+dif.join(','):''));
    ok(await p.evaluate(()=>{const e=EV.fila.filter(e=>e.tipo==='venda.ligada').pop();return !!e&&e.ref==='9302'&&e.dados.orc===1}),'fica registrado (evento venda.ligada, marcado como orçamento)')}
  await abre('producao',{tela:'fabrica'});
  ok(!(await p.evaluate(()=>!!document.querySelector('[data-a=orcAbrir]'))),'quem não é do escritório nem da gestão não vê os orçamentos');
  await abre('escritorio',{tela:'fabrica'});await p.evaluate(()=>{state.modOff=['cav'];render()});await p.waitForTimeout(80);
  ok(!(await p.evaluate(()=>!!document.querySelector('[data-a=orcAbrir]'))),'com "Vendas do Conta Azul" desligado em Partes do app, não aparece');
  ok(!er.length,'sem erros de JavaScript'+(er.length?': '+er.slice(0,3).join(' | '):''));
  await b.close();
  console.log(falhas?`\n${falhas} FALHA(S)`:'\nTudo certo.');process.exit(falhas?1:0)
})().catch(e=>{console.error(e);process.exit(1)});
