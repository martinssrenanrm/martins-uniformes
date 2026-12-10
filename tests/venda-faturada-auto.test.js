// Teste: venda FATURADA do Conta Azul vira pedido sozinha e espera conferência (Ajustes › Partes do app). Nomes e números fictícios.
// Rodar: NODE_PATH=$(npm root -g) node tests/venda-faturada-auto.test.js
// PRINTS=<pasta> guarda os prints em 360×640.
const { chromium } = require('playwright');const fs=require('fs'),path=require('path');
const R=path.resolve(__dirname,'..');let falhas=0;const ok=(c,m)=>{console.log((c?'  ✔ ':'  ✘ ')+m);if(!c)falhas++};
// vendedor preenchido com o nome de uma pessoa do seed
const VENDAS=vend=>{const it=(nome,descricao,quantidade,valor,tipo)=>({id_item:'x',nome,descricao,tipo:tipo||'PRODUTO',quantidade,valor});return [
  {id:'f1',numero:9301,data:'2026-11-06',situacao:'FATURADO',total:1000,cliente_id:'c1',cliente:'EMPRESA FATURADA TESTE',vendedor:vend,
    itens:[it('PCPV - Camisa Polo Viena','Na cor MARINHO, com um bordado no peito esq. - UNISSEX: M/5 - G/4 - GG/6',15,63.33),it('MBORD - Matriz Bordado','cobrado apenas na primeira encomenda',1,50)],
    detalhe:{cliente:{nome:'EMPRESA FATURADA TESTE',documento:'44.444.444/0001-44'},observacoes:'',composicao_valor:{valor_bruto:1050,desconto:50,frete:0,valor_liquido:1000},parcelas:[{numero:1,data_vencimento:'2026-12-06',valor:1000,descricao:'Venda 9301'}]}},
  {id:'f2',numero:9302,data:'2026-11-06',situacao:'APROVADO',total:500,cliente:'APROVADA NAO FATURADA',vendedor:vend,itens:[it('PCPV - Camisa Polo Viena','M/5',5,50)],detalhe:{}},
  {id:'f3',numero:9303,data:'2026-11-06',situacao:'FATURADO',total:700,cliente:'PRODUTO DESCONHECIDO',vendedor:vend,itens:[it('ZZQ - Coisa Que Nao Existe','M/7',7,100)],detalhe:{}},
  {id:'f4',numero:9304,data:'2026-11-06',situacao:'FATURADO',total:80,cliente:'SO SERVICO',vendedor:vend,itens:[it('Conserto de máquina','',1,80,'SERVICO')],detalhe:{}},
  {id:'f5',numero:9305,data:'2026-11-06',situacao:'FATURADO',total:300,cliente:'AINDA SEM ITENS',vendedor:null,itens:null,detalhe:null}]};
(async()=>{const b=await chromium.launch();const er=[];
  const app=fs.readFileSync(path.join(R,'app.html'),'utf8');
  const html=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script>window.MARTINS_SB={url:'https://teste.supabase.co',key:'anon'}</script></head><body>${app}</body></html>`;
  const ctx=await b.newContext({viewport:{width:360,height:640},timezoneId:'America/Sao_Paulo'});
  await ctx.route('https://app.martins.test/**',r=>r.fulfill({contentType:'text/html',body:html}));
  await ctx.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){}}})}'}));
  const p=await ctx.newPage();p.on('pageerror',e=>er.push(e.message));
  await p.clock.setFixedTime(new Date('2026-11-09T10:00:00-03:00'));
  await p.goto('https://app.martins.test/');await p.waitForTimeout(1500);
  // o.auto: liga a opção; o.trava: resposta do criaSe (true = este aparelho cria; false = outro aparelho já criou)
  const abre=async(perfil,o={})=>{await p.evaluate(([perfil,o,VS])=>{seed();state=normalizar(state);
      const vend=state.pessoas[0];
      const u=state.usuarios.find(u=>u.perfil==='gestao');u.perfil=perfil;u.pessoa=vend.id;SESSAO={id:u.id,email:u.email};NV.pronto=true;NV.erro='';ui.inicio=null;ui.sheet=null;ui.cav=null;ui.cavAutoPend=null;
      const vs=eval(VS)(vend.nome+' Souza');window.TRAVAS=[];
      NV.db={ev:{metricas:async()=>({}),vendasPedido:async()=>JSON.parse(JSON.stringify(vs))},sinal:{ouvir(){}},
        doc:path=>({criaSe:async d=>{window.TRAVAS.push(path);return o.trava===undefined?true:o.trava}})};
      state.params.cavAuto=o.auto?1:0;if(o.off)state.modOff=['cav'];EV.fila=[];ui.tela='fabrica';ui.fz='esc';ui.escVer='ped';render()},[perfil,o,VENDAS.toString()]);
    await p.waitForTimeout(400);await p.evaluate(()=>render());await p.waitForTimeout(200)};
  const ped=n=>p.evaluate(n=>{const x=pedById(n);return x?JSON.parse(JSON.stringify(x)):null},n);

  console.log('1) Desligado (padrão): nada é criado sozinho');
  ok(await p.evaluate(()=>PAR.cavAuto===0&&PAR.cavPrazo===3),'padrão neutro: desligado, prazo provisório de 3 dias úteis');
  await abre('escritorio');
  ok(!(await ped('9301')),'com a opção desligada, a venda faturada continua só na lista');

  console.log('2) Ligado: a venda faturada vira pedido esperando conferência');
  await abre('escritorio',{auto:true});
  let x=await ped('9301');
  ok(!!x&&!!x.confCA&&x.confCA.venda==='9301','venda faturada 9301 virou o pedido 9301, esperando conferência');
  ok(x&&x.cliente==='EMPRESA FATURADA TESTE'&&x.fonte==='contaazul'&&x.daVenda==='9301'&&x.ficha==='9301','cliente, origem Conta Azul e número da venda no pedido');
  ok(x&&new Date(x.entrega).toISOString().slice(0,10)==='2026-11-11'&&x.confCA.prov,'prazo provisório: 3 dias úteis depois da venda (06/11 → 11/11)');
  ok(await p.evaluate(()=>lotesDe('9301').length===1&&JSON.stringify(lotesDe('9301')[0].grade)==='{"M":5,"G":4,"GG":6}'),'peças e tamanhos vêm da venda (a matriz não vira peça)');
  ok(await p.evaluate(()=>{const pd=pedById('9301');return lotesDe('9301').every(l=>!liberado(pd,l))}),'a fábrica não começa: o corte não libera');
  ok(await p.evaluate(()=>qdFalta(pedById('9301')).includes('conferir o pedido')),'no Quadro, falta "conferir o pedido"');
  ok(await p.evaluate(()=>tarefasEsc().some(t=>t.ped.id==='9301'&&t.a==='pedAbrirConf'&&/Conferir o pedido da venda faturada/.test(t.t))),'o Escritório recebe a tarefa "Conferir o pedido da venda faturada"');
  ok(!(await ped('9302')),'venda só aprovada (não faturada) não vira pedido sozinha');
  ok(!(await ped('9303'))&&await p.evaluate(()=>(ui.cavAutoPend||{})['9303']?.some(m=>/produto/.test(m))),'produto que o app não reconhece: fica na lista, com o motivo');
  await p.evaluate(()=>{ui.sheet={t:'cav',lig:null};render()});await p.waitForTimeout(150);
  ok(/Não deu para criar sozinho\. Falta: .*produto/.test(await p.evaluate(()=>document.getElementById('cav-9303')?.innerText||'')),'na lista de vendas, a 9303 mostra por que não foi criada sozinha');
  if(process.env.PRINTS){await p.evaluate(()=>document.getElementById('cav-9303').scrollIntoView({block:'center'}));await p.screenshot({path:require('path').join(process.env.PRINTS,'auto-pedido-lista.png')})}
  await p.evaluate(()=>{ui.sheet=null;render()});
  ok(!(await ped('9304'))&&!(await ped('9305')),'venda só de serviço e venda ainda sem itens não viram pedido');
  ok(await p.evaluate(()=>EV.fila.some(e=>e.tipo==='pedido.criado'&&e.ped==='9301')&&EV.fila.some(e=>e.tipo==='venda.ligada'&&e.ped==='9301')),'registra os eventos pedido.criado e venda.ligada');
  ok(await p.evaluate(()=>window.TRAVAS.join(',')==='cavauto/9301'),'pega a trava da venda antes de criar (só um aparelho cria)');
  const n1=await p.evaluate(()=>state.pedidos.length);await p.evaluate(()=>cavAuto());await p.waitForTimeout(200);
  ok(await p.evaluate(()=>state.pedidos.length)===n1,'rodar de novo não duplica o pedido');

  console.log('3) Tela do pedido e conferência');
  await p.evaluate(()=>{ui.sheet={t:'pedido',id:'9301'};render()});await p.waitForTimeout(200);
  let t=await p.evaluate(()=>document.getElementById('confCA')?.innerText||'');
  ok(/criado sozinho da venda faturada 9301/.test(t)&&/só começa depois de conferido/.test(t)&&/provisório/.test(t),'aviso no pedido: criado sozinho, a fábrica espera e o prazo é provisório');
  ok(await p.evaluate(()=>{const e=document.querySelector('[data-a=pedConfCA]');return !!e&&e.getBoundingClientRect().height>=48}),'botão "Conferido, pode produzir" com 48px ou mais');
  if(process.env.PRINTS){await p.evaluate(()=>document.getElementById('confCA').scrollIntoView({block:'center'}));await p.screenshot({path:path.join(process.env.PRINTS,'auto-pedido-conferir.png')})}
  await p.click('[data-a=pedConfCA]');await p.waitForTimeout(200);
  ok(await p.evaluate(()=>/Prazo de entrega/.test(document.body.innerText)),'pede confirmação mostrando o prazo de entrega');
  if(process.env.PRINTS)await p.screenshot({path:path.join(process.env.PRINTS,'auto-pedido-confirma.png')});
  await p.evaluate(()=>document.querySelector('[data-a=confSim]')?.click());await p.waitForTimeout(200);
  x=await ped('9301');
  ok(x&&!x.confCA,'conferido: o pedido deixa de esperar');
  ok(await p.evaluate(()=>!qdFalta(pedById('9301')).includes('conferir o pedido')&&!tarefasEsc().some(t=>t.ped.id==='9301'&&t.a==='pedAbrirConf')),'sai a tarefa do Escritório e o "conferir" do Quadro');
  ok(await p.evaluate(()=>EV.fila.some(e=>e.tipo==='pedido.conferido'&&e.ped==='9301')),'registra o evento pedido.conferido');

  console.log('4) Outro aparelho já criou (trava ocupada)');
  await abre('gestao',{auto:true,trava:false});
  ok(!(await ped('9301')),'com a trava de outro aparelho, este não cria');

  console.log('5) Chão de fábrica não confere; Ajustes mostra a opção');
  await abre('escritorio',{auto:true});
  await p.evaluate(()=>{const u=usuarioAtual();u.perfil='chao';ui.sheet={t:'pedido',id:'9301'};render()});await p.waitForTimeout(150);
  ok(await p.evaluate(()=>!document.querySelector('[data-a=pedConfCA]')),'o chão de fábrica vê o aviso, mas não tem o botão de conferir');
  await p.evaluate(()=>{const u=usuarioAtual();u.perfil='gestao';ui.sheet=null;A.ajIr({v:'cad:ajustes#Partes do app'})});await p.waitForTimeout(300);await p.evaluate(()=>{document.querySelector('[data-a=cavAutoLiga]')?.scrollIntoView({block:'center'});document.querySelector('.toast,#toast')&&(document.getElementById('toast').innerHTML='')});await p.waitForTimeout(100);
  ok(await p.evaluate(()=>{const e=document.querySelector('[data-a=cavAutoLiga]');return !!e&&e.getAttribute('aria-pressed')==='true'&&!!document.querySelector('[data-cfg="params.cavPrazo"]')}),'Ajustes › Partes do app: "Venda faturada vira pedido sozinha" ligado e o campo do prazo');
  if(process.env.PRINTS)await p.screenshot({path:path.join(process.env.PRINTS,'auto-pedido-configurar.png')});
  await p.evaluate(()=>{state.modOff=['cav'];render()});await p.waitForTimeout(150);
  ok(await p.evaluate(()=>!document.querySelector('[data-a=cavAutoLiga]')),'com "Vendas do Conta Azul viram pedido" desligado, a opção some');

  ok(!er.length,'sem erros de JavaScript'+(er.length?': '+er.join(' | '):''));
  await b.close();console.log(falhas?`\n${falhas} FALHA(S)`:'\nTudo certo.');process.exit(falhas?1:0)})();
