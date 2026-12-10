// Teste: Financeiro do dia (menu › Financeiro; migração 024). Só gestão, só leitura; a baixa continua no Conta Azul.
// Confere: as contas do banco (vencido, hoje, resto do mês, depois, atrasados por pessoa), quem vê, a tela em 360×640 e as listas.
// Rodar: NODE_PATH=$(npm root -g) node tests/financeiro.test.js
// PRINTS=<pasta> guarda os prints. PGLITE=<pasta com node_modules/@electric-sql/pglite> testa também o SQL da 024.
const { chromium } = require('playwright');const fs=require('fs'),path=require('path');
const R=path.resolve(__dirname,'..');let falhas=0;const ok=(c,m)=>{console.log((c?'  ✔ ':'  ✘ ')+m);if(!c)falhas++};
const RESUMO={hoje:'2026-12-10',fim_mes:'2026-12-31',atualizado:'2026-12-10T05:52:00Z',
  receber:{vencido:{n:3,v:5850.5},hoje:{n:1,v:1200},mes:{n:4,v:9000},depois:{n:10,v:40000},pessoas_atrasadas:2},
  pagar:{vencido:{n:0,v:0},hoje:{n:2,v:300},mes:{n:5,v:7000},depois:{n:0,v:0},pessoas_atrasadas:0}};
const CAIXA={de:'2026-12-01',ate:'2026-12-31',faltam:120,entradas:{n:2,v:13450.75},saidas:{n:3,v:4200},contas:[{id:'A',nome:'Banco Principal',entradas:13450.75,saidas:3700,transf:-500,n:5},{id:'B',nome:'Caixinha',entradas:0,saidas:500,transf:500,n:2},{id:'C',nome:'Parada',entradas:0,saidas:0,transf:0,n:0}],dias:[]};
const CXLISTA=[{dia:'2026-12-09',v:12000,conta:'Banco Principal',transf:false,descr:'Venda 9200',pessoa:'ESCOLA TESTE',cat:'Vendas',metodo:'PIX'},{dia:'2026-12-05',v:-500,conta:'Banco Principal',transf:true,descr:'Transferência',pessoa:'Para Caixinha',cat:'',metodo:''}];
const LISTA=[{id:'r1',venc:'2026-12-08',aberto:850.5,total:850.5,descr:'Venda 9101 parcela 2/3',pessoa:'EMPRESA TESTE LTDA',cat:'Vendas de produtos'},{id:'r2',venc:'2026-11-10',aberto:5000,total:5000,descr:'Venda 9001',pessoa:'ESCOLA TESTE',cat:''}];
(async()=>{
  console.log('1) Banco (migrações 024 e 026)');
  let PG=null;for(const d of [process.env.PGLITE,...(process.env.NODE_PATH||'').split(path.delimiter)].filter(Boolean)){try{PG=require(require.resolve('@electric-sql/pglite',{paths:[d,path.join(d,'node_modules')]}));break}catch(e){}}
  if(!PG)console.log('  – pulado: PGlite não instalado (defina PGLITE=<pasta> para testar o SQL)');
  else{const db=new PG.PGlite();
    await db.exec(`create role anon; create role authenticated;
      create table public.ca_registros(tipo text not null, id text not null, dados jsonb not null, data date, alterado_em timestamptz, sincronizado timestamptz not null default now(), primary key(tipo,id));
      create table public.permite(ok boolean); insert into public.permite values (true);
      create function public.eh_gestao() returns boolean language sql stable as 'select ok from public.permite';`);
    const C=(id,venc,st,np,cli)=>`('contas_a_receber','${id}','${JSON.stringify({id,data_vencimento:venc,status:st,nao_pago:np,total:np||100,descricao:'Venda '+id,cliente:{id:cli,nome:'Cliente '+cli},categorias:[{id:'c',nome:'Vendas'}]})}'::jsonb,'${venc}')`;
    const P=(id,venc,st,np)=>`('contas_a_pagar','${id}','${JSON.stringify({id,data_vencimento:venc,status:st,nao_pago:np,total:np,descricao:'Conta '+id,fornecedor:{id:null,nome:null}})}'::jsonb,'${venc}')`;
    await db.exec(`insert into public.ca_registros(tipo,id,dados,data) values
      ${C('a','2026-12-01','OVERDUE',100,'x')},${C('b','2026-11-20','OVERDUE',50.5,'x')},${C('c','2026-12-09','OVERDUE',200,'y')},
      ${C('d','2026-12-10','PENDING',300,'z')},${C('e','2026-12-31','PENDING',400,'z')},${C('f','2027-01-01','PENDING',500,'z')},
      ${C('g','2026-12-02','ACQUITTED',0,'x')},${C('h','2026-11-01','LOST',0,'x')},${C('i','2026-12-05','PENDING',0,'x')},
      ${P('p1','2026-12-03','OVERDUE',70)},${P('p2','2026-12-15','PENDING',30)},${P('p3','2026-12-01','ACQUITTED',0)};`);
    const mig=fs.readFileSync(path.join(R,'supabase/migrations/024_financeiro_dia.sql'),'utf8');
    ok(!/\b(drop|truncate|delete|update|insert)\b|create\s+or\s+replace/i.test(mig.replace(/--.*$/gm,'')),'a 024 só cria funções de leitura (sem drop, delete, update, insert, create or replace)');
    await db.exec(mig);await db.exec(mig);
    ok(true,'roda duas vezes sem erro');
    const q=async s=>(await db.query(s)).rows[0].r;
    const r=await q(`select public.fin_resumo('2026-12-10') r`);
    ok(r.receber.vencido.n===3&&+r.receber.vencido.v===350.5,'a receber vencido: 3 contas, R$ 350,50 (só o que falta pagar)');
    ok(r.receber.hoje.n===1&&r.receber.mes.n===1&&r.receber.depois.n===1,'vence hoje, até o fim do mês (31/12 entra) e depois');
    ok(r.receber.pessoas_atrasadas===2,'2 clientes atrasados');
    ok(r.pagar.vencido.n===1&&r.pagar.mes.n===1&&r.pagar.pessoas_atrasadas===1,'a pagar: fornecedor sem cadastro também conta');
    ok(r.receber.vencido.n+r.receber.hoje.n+r.receber.mes.n+r.receber.depois.n===6,'recebida, perdida e com zero a pagar ficam de fora');
    const L=await q(`select public.fin_lista('receber','vencido','2026-12-10') r`);
    ok(L.map(x=>x.id).join(',')==='c,a,b','lista de vencidos: o atraso mais recente primeiro');
    ok(L[0].pessoa==='Cliente y'&&+L[0].aberto===200&&L[0].cat==='Vendas'&&L[0].venc==='2026-12-09','cada conta traz cliente, valor em aberto, categoria e vencimento');
    const G=await q(`select public.fin_lista('receber','por_pessoa','2026-12-10') r`);
    ok(G.length===2&&G[0].pessoa==='Cliente y'&&G[1].n===2&&+G[1].v===150.5&&G[1].desde==='2025-11-20'.replace('2025','2026'),'atrasados por cliente: soma, quantas e desde quando');
    ok(JSON.stringify(await q(`select public.fin_lista('outro','vencido','2026-12-10') r`))==='[]'&&JSON.stringify(await q(`select public.fin_lista('receber','x','2026-12-10') r`))==='[]','pedido inválido: lista vazia');
    // 026: caixa realizado (pagamentos das parcelas e transferências)
    const B=(id,de,dia,liq,conta,tev)=>`('parcelas','${id}','${JSON.stringify({id,de,baixas:[{id:'b'+id,data_pagamento:dia,tipo_evento_financeiro:tev,metodo_pagamento:'PIX',valor_composicao:{valor_bruto:liq+3.5,taxa:3.5,valor_liquido:liq},conta_financeira:{id:conta,nome:'Banco '+conta,tipo:'CONTA_CORRENTE'}}],ultima_baixa:dia})}'::jsonb,'${dia}')`;
    await db.exec(`insert into public.ca_registros(tipo,id,dados,data) values
      ${B('g','receber','2026-12-02',96.5,'A','RECEITA')},${B('p3','pagar','2026-12-01',70,'B','DESPESA')},${B('h','receber','2026-11-30',10,'A','RECEITA')},
      ('parcelas','x2','${JSON.stringify({id:'x2',de:'receber',baixas:[{data_pagamento:'2026-12-20',valor_composicao:{valor_bruto:40}},{data_pagamento:'2026-11-05',valor_composicao:{valor_liquido:5}},{data_pagamento:'lixo'}],ultima_baixa:'2026-12-20'})}'::jsonb,'2026-12-20'),
      ('transferencias','t1','${JSON.stringify({id:'t1',data:'2026-12-05',valor:500,descricao:'',origem:{conta_financeira:{id:'A',nome:'Banco A'},composicao_valor:{valor_liquido:500}},destino:{conta_financeira:{id:'B',nome:'Banco B'}}})}'::jsonb,'2026-12-05');
      update public.ca_registros set dados = dados || '{"pago":1}' where id in ('g','p3','h','b');`);
    const mig26=fs.readFileSync(path.join(R,'supabase/migrations/026_financeiro_caixa.sql'),'utf8');
    ok(!/\b(drop|truncate|delete|update|insert)\b|create\s+or\s+replace/i.test(mig26.replace(/--.*$/gm,'')),'a 026 só cria funções de leitura');
    await db.exec(mig26);await db.exec(mig26);ok(true,'a 026 roda duas vezes sem erro');
    const cx=await q(`select public.fin_caixa('2026-12-01','2026-12-31') r`);
    ok(+cx.entradas.v===136.5&&cx.entradas.n===2&&+cx.saidas.v===70&&cx.saidas.n===1,'dezembro: entrou R$ 136,50 (valor líquido, sem a tarifa), saiu R$ 70; fora do mês e data inválida ficam de fora');
    const cA=cx.contas.find(x=>x.id==='A'),cB=cx.contas.find(x=>x.id==='B');
    ok(cA&&+cA.entradas===96.5&&+cA.transf===-500&&cB&&+cB.saidas===70&&+cB.transf===500,'por conta: a transferência sai de uma e entra na outra, sem mudar o total');
    ok(cx.dias.length===3&&cx.dias[0].dia==='2026-12-01'&&+cx.dias[0].s===70,'por dia');
    ok(cx.faltam===1,'avisa quantas contas pagas ainda não trouxeram o pagamento ('+cx.faltam+')');
    const cxPadrao=await q(`select public.fin_caixa() r`);ok(cxPadrao&&cxPadrao.de&&cxPadrao.ate>cxPadrao.de,'sem datas: o mês de hoje');
    ok(await q(`select public.fin_caixa('2026-12-31','2026-12-01') r`)===null,'período invertido: nada');
    let LC=await q(`select public.fin_caixa_lista('2026-12-01','2026-12-31',null,'entrada') r`);
    ok(LC.length===2&&LC[0].dia==='2026-12-20'&&LC[1].pessoa==='Cliente x'&&LC[1].descr==='Venda g'&&LC[1].conta==='Banco A'&&LC[1].metodo==='PIX','lista das entradas: mais recente primeiro, com cliente, descrição, conta e forma (sem transferência)');
    LC=await q(`select public.fin_caixa_lista('2026-12-01','2026-12-31','A',null) r`);
    ok(LC.length===2&&LC.some(x=>x.transf&&+x.v===-500&&x.pessoa==='Para Banco B'&&x.descr==='Transferência'),'extrato de uma conta: mostra a transferência para a outra');
    ok(JSON.stringify(await q(`select public.fin_caixa_lista(null,'2026-12-31',null,null) r`))==='[]','sem data: lista vazia');
    const pr26=(await db.query(`select has_function_privilege('anon','public.fin_caixa(date,date)','execute') a, has_function_privilege('authenticated','public.fin_caixa_mov(date,date)','execute') b`)).rows[0];
    ok(!pr26.a&&!pr26.b,'sem login não chama; os movimentos crus só o banco usa');
    await db.exec('update public.permite set ok=false');
    ok(await q(`select public.fin_resumo('2026-12-10') r`)===null&&await q(`select public.fin_lista('receber','vencido','2026-12-10') r`)===null&&await q(`select public.fin_caixa('2026-12-01','2026-12-31') r`)===null&&await q(`select public.fin_caixa_lista('2026-12-01','2026-12-31',null,null) r`)===null,'quem não é da gestão não recebe nada');
    const pr=(await db.query(`select has_function_privilege('anon','public.fin_resumo(date)','execute') a, has_function_privilege('anon','public.fin_lista(text,text,date)','execute') b`)).rows[0];
    ok(!pr.a&&!pr.b,'sem login (anon) não chama as funções');
    await db.close()}

  console.log('2) Tela');
  const b=await chromium.launch();const er=[];
  const app=fs.readFileSync(path.join(R,'app.html'),'utf8');
  const html=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script>window.MARTINS_SB={url:'https://teste.supabase.co',key:'anon'}</script></head><body>${app}</body></html>`;
  const ctx=await b.newContext({viewport:{width:360,height:640},timezoneId:'America/Sao_Paulo'});
  await ctx.route('https://app.martins.test/**',r=>r.fulfill({contentType:'text/html',body:html}));
  await ctx.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){}}})}'}));
  const p=await ctx.newPage();p.on('pageerror',e=>er.push(e.message));
  await p.clock.setFixedTime(new Date('2026-12-10T10:00:00-03:00'));
  await p.goto('https://app.martins.test/');await p.waitForFunction(()=>typeof seed==='function',null,{timeout:20000});await p.waitForTimeout(800);
  await p.evaluate(([C,L])=>{window.CAIXA=C;window.CXLISTA=L},[CAIXA,CXLISTA]);
  const abre=async(perfil,o={})=>{await p.evaluate(([perfil,o,RES,LIS])=>{seed();state=normalizar(state);
      const u=state.usuarios.find(u=>u.perfil==='gestao');u.perfil=perfil;SESSAO={id:u.id,email:u.email};NV.pronto=true;NV.erro='';ui.inicio=null;ui.sheet=null;ui.fin=null;ui.finCx=null;
      window.PED=[];NV.db=o.claude?null:{ev:{metricas:async()=>({}),...(o.semFuncao?{finResumo:async()=>{throw {code:'sem-fin'}},finLista:async()=>[]}:
        {finResumo:async h=>{window.PED.push(['resumo',h]);return RES},...(o.semCaixa?{}:{finCaixa:async(de,ate)=>{window.PED.push(['caixa',de,ate]);return {...window.CAIXA,de,ate}},finCaixaLista:async(de,ate,c,sen)=>{window.PED.push(['cxlista',de,ate,c,sen]);await new Promise(r=>setTimeout(r,60));return window.CXLISTA}}),finLista:async(q,f,h)=>{window.PED.push([q,f,h]);await new Promise(r=>setTimeout(r,60));return f==='por_pessoa'?[{pessoa:'ESCOLA TESTE',n:2,v:5000,desde:'2026-11-10'}]:LIS}})},sinal:{ouvir:()=>{}}};
      ui.tela=o.tela||'hoje';render()},[perfil,o,RESUMO,LISTA]);await p.waitForTimeout(200);await p.evaluate(()=>render());await p.waitForTimeout(80)};
  const menu=async()=>{await p.evaluate(()=>{openSheet({t:'menu'})});await p.waitForTimeout(150);await p.evaluate(()=>render());await p.waitForTimeout(50);return p.evaluate(()=>!!document.querySelector('.menu-r[data-t=fin]'))};
  const texto=()=>p.evaluate(()=>document.getElementById('app').innerText.replace(/\s+/g,' '));

  await abre('gestao');
  ok(await menu(),'gestão vê "Financeiro" no menu');
  const ordem=await p.evaluate(()=>[...document.querySelectorAll('.menu-r b')].map(x=>x.textContent));
  ok(ordem.indexOf('Financeiro')===ordem.indexOf('Empresas')+1&&ordem.indexOf('Painel do gestor')===0,'entra depois de Empresas; os outros não mudam de lugar ('+ordem.join(' / ')+')');
  await p.click('.menu-r[data-t=fin]');await p.waitForTimeout(250);
  let t=await texto();
  ok(/Financeiro/.test(t)&&/a baixa continua no Conta Azul/.test(t)&&/atualizado qui 10\/12 às 02:52/.test(t),'título, aviso de só leitura e quando foi atualizado');
  ok(/A receber Vencido 3 contas R\$ 5\.850,50/.test(t)&&/Vence hoje 1 conta R\$ 1\.200,00/.test(t)&&/Até o fim do mês 4 contas R\$ 9\.000,00/.test(t)&&/Depois deste mês 10 contas R\$ 40\.000,00/.test(t),'a receber: vencido, hoje, fim do mês, depois');
  ok(/Atrasados por cliente \(2\)/.test(t)&&!/Atrasados por fornecedor/.test(t),'"Atrasados por cliente" só onde há atraso');
  ok(await p.evaluate(()=>{const e=document.querySelector('.fin-l.ruim>b'),t=document.createElement('span');t.style.color='var(--red)';document.body.appendChild(t);const r=getComputedStyle(t).color;t.remove();return !!e&&getComputedStyle(e).color===r})&&await p.evaluate(()=>document.querySelector('[data-q=pagar][data-f=vencido]').disabled),'vencido em vermelho; linha sem conta não abre');
  const m=await p.evaluate(()=>[...document.querySelectorAll('.fin-l:not(:disabled),.fin-bt')].map(e=>{const r=e.getBoundingClientRect();return [r.height,parseFloat(getComputedStyle(e).fontSize),r.right<=innerWidth+1]}));
  ok(m.length&&m.every(([h,f,d])=>h>=48&&f>=16&&d),'linhas com 48px ou mais, letra 16px ou mais, dentro da tela');
  ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'nada passa da largura de 360');
  ok(JSON.stringify(await p.evaluate(()=>window.PED.filter(x=>x[0]==='resumo')))===JSON.stringify([['resumo','2026-12-10']]),'pede o resumo do dia de hoje (uma chamada)');
  t=await texto();
  ok(/A pagar.*Entrou e saiu ‹ Dezembro de 2026 ›/.test(t),'"Entrou e saiu" vem depois dos cartões que já existiam, no mês de hoje');
  ok(/Entrou 2 pagamentos R\$ 13\.450,75/.test(t)&&/Saiu 3 pagamentos R\$ 4\.200,00/.test(t)&&/Resultado do mês o que entrou menos o que saiu R\$ 9\.250,75/.test(t),'entrou, saiu e o resultado');
  ok(/Por conta Banco Principal Entrou R\$ 13\.450,75 Saiu R\$ 3\.700,00 Transferências − R\$ 500,00 R\$ 9\.250,75/.test(t)&&/Caixinha Entrou R\$ 0,00 Saiu R\$ 500,00 Transferências \+ R\$ 500,00 R\$ 0,00/.test(t)&&!/Parada/.test(t),'por conta, com as transferências; conta sem movimento não aparece');
  ok(/faltam 120/.test(t),'avisa enquanto os pagamentos antigos ainda estão chegando');
  ok(await p.evaluate(()=>document.querySelector('[data-a=finMes][data-v="1"]').disabled),'não vai para o mês que ainda não chegou');
  const m2=await p.evaluate(()=>[...document.querySelectorAll('[data-a=finCxAbre],[data-a=finMes]')].map(e=>{const r=e.getBoundingClientRect();return [r.height,parseFloat(getComputedStyle(e).fontSize),r.right<=innerWidth+1,r.width]}));
  ok(m2.length===6&&m2.every(([h,f,d,w])=>h>=48&&f>=16&&d&&w>=48),'botões do caixa com 48px ou mais e letra 16px ou mais');
  ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'o cartão novo cabe em 360');
  if(process.env.PRINTS){await p.evaluate(()=>{document.querySelector('.fin-mes').scrollIntoView();document.getElementById('toast').innerHTML=''});await p.screenshot({path:path.join(process.env.PRINTS,'financeiro-caixa.png')})}
  await p.click('[data-a=finMes][data-v="-1"]');await p.waitForTimeout(150);
  ok(/Novembro de 2026/.test(await texto())&&JSON.stringify(await p.evaluate(()=>window.PED.filter(x=>x[0]==='caixa').pop()))===JSON.stringify(['caixa','2026-11-01','2026-11-30']),'‹ volta um mês e busca de 01/11 a 30/11');
  await p.click('[data-a=finCxAbre][data-s=entrada]');await p.waitForTimeout(250);
  t=await p.evaluate(()=>document.querySelector('.sheet').innerText.replace(/\s+/g,' '));
  ok(/O que entrou Novembro de 2026/.test(t)&&/ESCOLA TESTE Venda 9200 · Vendas 09\/12\/2026 · Banco Principal · pix R\$ 12\.000,00/.test(t),'lista do que entrou: quem, o quê, dia, conta e forma');
  ok(JSON.stringify(await p.evaluate(()=>window.PED.pop()))===JSON.stringify(['cxlista','2026-11-01','2026-11-30',null,'entrada']),'pede só as entradas do mês escolhido');
  if(process.env.PRINTS){await p.screenshot({path:path.join(process.env.PRINTS,'financeiro-caixa-lista.png')})}
  await p.evaluate(()=>{ui.sheet=null;render()});await p.click('[data-a=finCxAbre][data-c=A]');await p.waitForTimeout(250);
  t=await p.evaluate(()=>document.querySelector('.sheet').innerText.replace(/\s+/g,' '));
  ok(/Banco Principal Novembro de 2026/.test(t)&&/Para Caixinha Transferência 05\/12\/2026 − R\$ 500,00/.test(t)&&/Saldo do mês nesta conta: R\$ 11\.500,00/.test(t),'extrato da conta: com a transferência e o saldo do mês');
  ok(JSON.stringify(await p.evaluate(()=>window.PED.pop()))===JSON.stringify(['cxlista','2026-11-01','2026-11-30','A',null]),'pede o extrato daquela conta');
  ok(!(await p.evaluate(()=>!!document.querySelector('.sheet input,.sheet [data-a*=aixa]'))),'só para ver: sem campo nem botão de lançar');
  await p.evaluate(()=>{ui.sheet=null;ui.tela='fin';render()});
  if(process.env.PRINTS){await p.evaluate(()=>{scrollTo(0,0);document.getElementById('toast').innerHTML=''});await p.screenshot({path:path.join(process.env.PRINTS,'financeiro.png')})}
  await p.click('[data-q=receber][data-f=vencido]');await p.waitForTimeout(40);
  ok(/Buscando/.test(await p.evaluate(()=>document.querySelector('.sheet').innerText)),'abre a lista mostrando "Buscando…"');
  await p.waitForTimeout(200);
  t=await p.evaluate(()=>document.querySelector('.sheet').innerText.replace(/\s+/g,' '));
  ok(/A receber: vencido/.test(t)&&/EMPRESA TESTE LTDA/.test(t)&&/Vence 08\/12\/2026 · 2 dias de atraso/.test(t)&&/R\$ 850,50/.test(t)&&/Total: R\$ 5\.850,50/.test(t),'lista: cliente, vencimento, dias de atraso, valor e total');
  ok(/Para dar baixa, use o Conta Azul/.test(t)&&!(await p.evaluate(()=>!!document.querySelector('.sheet input,.sheet [data-a=finBaixa]'))),'só para ver: não tem botão de baixa nem campo');
  if(process.env.PRINTS){await p.screenshot({path:path.join(process.env.PRINTS,'financeiro-lista.png')})}
  await p.evaluate(()=>{ui.sheet=null;render()});await p.click('[data-f=por_pessoa]');await p.waitForTimeout(250);
  t=await p.evaluate(()=>document.querySelector('.sheet').innerText.replace(/\s+/g,' '));
  ok(/clientes atrasados/.test(t)&&/ESCOLA TESTE/.test(t)&&/2 contas · atrasado desde 10\/11\/2026/.test(t),'atrasados por cliente: quantas contas e desde quando');

  await abre('gestao',{semCaixa:true,tela:'fin'});await p.waitForTimeout(150);t=await texto();
  ok(/A receber/.test(t)&&!/Entrou e saiu/.test(t),'banco sem a migração 026: o cartão novo não aparece e o resto continua');

  console.log('3) Quem não vê');
  await abre('escritorio');ok(!(await menu()),'escritório não vê o Financeiro');
  await p.evaluate(()=>{ui.sheet=null;A.tela({t:'fin'})});await p.waitForTimeout(80);
  ok(await p.evaluate(()=>ui.tela)!=='fin','escritório não entra na tela nem pelo atalho');
  await abre('gestao',{claude:true});ok(!(await menu()),'sem Supabase (modo Claude): não aparece');
  await abre('gestao',{semFuncao:true});await menu();await p.waitForTimeout(150);
  ok(!(await menu()),'banco sem a migração 024: some do menu depois da primeira consulta');

  ok(!er.length,'sem erros de JavaScript'+(er.length?': '+er.join(' | '):''));
  await b.close();console.log(falhas?`\n${falhas} FALHA(S)`:'\nTudo certo.');process.exit(falhas?1:0)})();
