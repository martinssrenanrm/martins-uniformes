// Teste: função "conta-azul-cofre" do Supabase, modo "medir" (supabase/functions/conta-azul-cofre), contra Conta Azul e Supabase falsos.
// Confere: conta cada tipo (com o nome de total de cada parte da API), por ano onde a API exige período, não grava
// nenhum registro, usa o mesmo token e a mesma trava da função "conta-azul", e registra recusas sem parar.
// Também: carga completa em pedaços (retoma de onde parou), noite (o que mudou), conferência, e a migração 020 (PGLITE=<pasta>).
// Rodar: node tests/conta-azul-cofre.test.js   (não precisa de navegador nem de rede)
const path=require('path');const fs=require('fs');const {pathToFileURL}=require('url');
let falhas=0;const ok=(c,m,d)=>{console.log((c?'  ✔ ':'  ✘ ')+m+(!c&&d!==undefined?'\n      '+String(typeof d==='string'?d:JSON.stringify(d)).slice(0,500):''));if(!c)falhas++};
const AGORA=Date.parse('2026-12-10T14:00:00Z');
function falsos({recusa={},lento=0,limite=0}={}){
  const st={integ:{nome:'conta-azul',segredo:'rt-0',info:{ultima_sincronizacao:'x'}},tokens:new Set(['rt-0']),n:0,trava:{dono:null,ate:0},chamadas:[],escritas:[],limite};
  const json=(s,o,h={})=>new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json',...h}});
  const lista=(k,n,extra={})=>({[k]:Array.from({length:Math.min(n,10)},(_,i)=>({id:'x'+i,nome:'Item '+i})),...extra});
  const f=async(url,o={})=>{const u=new URL(url);const m=(o.method||'GET').toUpperCase();const b=o.body?String(o.body):'';const q=u.searchParams;
    if(u.pathname==='/oauth/token'){const p=new URLSearchParams(b);if(!st.tokens.has(p.get('refresh_token')))return json(400,{error:'invalid_grant'});st.tokens.clear();const novo='rt-'+(++st.n);st.tokens.add(novo);return json(200,{access_token:'at-'+st.n,refresh_token:novo,expires_in:3600})}
    if(u.hostname==='ca.test'){st.chamadas.push(u.pathname+u.search);if(!/^Bearer at-/.test(o.headers.Authorization))return json(401,{});
      if(st.limite>0){st.limite--;return json(429,{},{'retry-after':'1'})}
      if(lento)await new Promise(r=>setTimeout(r,lento));
      if(recusa[u.pathname])return json(recusa[u.pathname],{message:'sem permissão'});
      const ano=+(q.get('data_vencimento_de')||q.get('data_inicial')||q.get('data_inicio')||'0').slice(0,4);
      switch(u.pathname){
        case '/v1/pessoas':return json(200,lista('items',3445,{totalItems:3445}));
        case '/v1/produtos':return json(200,lista('items',120,{totalItems:120}));
        case '/v1/servicos':return json(200,[{id:'s1'},{id:'s2'}]);
        case '/v1/orcamentos':return json(200,lista('itens',40,{total_itens:40}));
        case '/v1/venda/busca':return json(200,lista('itens',6177,{total_itens:6177}));
        case '/v1/venda/vendedores':return json(200,[{id:'a'},{id:'b'},{id:'c'}]);
        case '/v1/financeiro/categorias':case '/v1/financeiro/centros-de-custo':case '/v1/financeiro/contas-financeiras':return json(200,lista('itens',7,{itens_totais:7}));
        case '/v1/financeiro/categorias-dre':return json(200,[{id:'d1'}]);
        case '/v1/financeiro/contas-a-receber':case '/v1/financeiro/contas-a-pagar':{const n=ano>=2022&&ano<=2026?100*(ano-2021):0;return json(200,lista('itens',n,{itens_totais:n,totais:{total:999}}))}
        case '/v1/notas-fiscais':{st.nfe=[q.get('data_inicial'),q.get('data_final')];const n=55;return json(200,lista('itens',n,{paginacao:{pagina_atual:1,tamanho_pagina:10,total_itens:n,total_paginas:6}}))}
        case '/v1/financeiro/transferencias':return json(200,lista('itens',2,{itens_totais:2}));
        case '/v1/contratos':return json(200,lista('itens',0,{itens_totais:0}));
        case '/v1/notas-fiscais-servico':st.nfse=[q.get('data_competencia_de'),q.get('data_competencia_ate')];return json(200,lista('itens',1,{paginacao:{total_itens:1}}));
      }return json(404,{})}
    if(u.pathname==='/rest/v1/rpc/ca_trava_pega'){const a=JSON.parse(b);const t=Date.now();if(st.trava.ate<t||st.trava.dono===a.dono){st.trava={dono:a.dono,ate:t+a.segundos*1000};return json(200,true)}return json(200,false)}
    if(u.pathname==='/rest/v1/rpc/ca_trava_solta'){const a=JSON.parse(b);if(st.trava.dono===a.dono)st.trava.ate=0;return json(200,null)}
    if(u.pathname==='/rest/v1/integracoes'){if(m==='GET')return json(200,[st.integ]);if(m==='PATCH'){Object.assign(st.integ,JSON.parse(b));return new Response(null,{status:204})}}
    if(m!=='GET')st.escritas.push(m+' '+u.pathname);
    return json(404,{erro:u.pathname})};
  return {st,f}}

// Conta Azul falso com dados de verdade: paginação, períodos, tamanho de página recusado, ca_registros e a contagem.
function falsosCarga({recusaTam={},quebra={}}={}){
  const st={integ:{nome:'conta-azul',segredo:'rt-0',info:{}},tokens:new Set(['rt-0']),n:0,trava:{dono:null,ate:0},chamadas:[],reg:new Map(),quebra:{...quebra},mb:190};
  const json=(s,o)=>new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json'}});
  const mk=(n,f)=>Array.from({length:n},(_,i)=>f(i));
  const D={
    '/v1/pessoas':mk(1500,i=>({id:'p'+i,nome:'Pessoa '+i,data_alteracao:i<3?'2026-12-09T10:00:00':'2025-01-01T10:00:00'})),
    '/v1/produtos':mk(12,i=>({id:'pr'+i,nome:'Produto '+i,ultima_atualizacao:'2025-05-05T08:00:00'})),
    '/v1/orcamentos':mk(130,i=>({id:'o'+i,numero:i,data_orcamento:'2025-03-0'+(1+i%9),situacao:i<4?'ORCAMENTO_RECUSADO':'ORCAMENTO'})),
    '/v1/financeiro/categorias':mk(5,i=>({id:'c'+i,nome:'Cat '+i})),
    '/v1/financeiro/centros-de-custo':mk(2,i=>({id:'cc'+i})),
    '/v1/financeiro/contas-financeiras':mk(3,i=>({id:'cf'+i})),
    '/v1/financeiro/contas-a-receber':mk(700,i=>({id:'r'+i,data_vencimento:(2022+i%4)+'-06-15',total:10,data_alteracao:i<2?'2026-12-09T09:00:00':'2025-01-01T00:00:00'})),
    '/v1/financeiro/contas-a-pagar':mk(40,i=>({id:'a'+i,data_vencimento:'2024-0'+(1+i%9)+'-10',total:5})),
    '/v1/financeiro/transferencias':mk(4,i=>({id:'t'+i,data:'2026-11-2'+i})),
    '/v1/contratos':[{id:'k1',data_inicio:'2025-02-01'}],
    '/v1/notas-fiscais':mk(30,i=>({chave_acesso:'NF'+i,data_emissao:'2026-1'+(i%2)+'-'+String(5+i%20).padStart(2,'0')})),
  };
  const filtra=(p,q)=>{let L=D[p]||[];const r=(k,a,b)=>{const de=q.get(a),ate=q.get(b);if(de)L=L.filter(x=>String(x[k]||'').slice(0,de.length)>=de&&String(x[k]||'').slice(0,ate.length)<=ate)};
    r('data_vencimento','data_vencimento_de','data_vencimento_ate');r('data_emissao','data_inicial','data_final');if(p==='/v1/financeiro/transferencias')r('data','data_inicio','data_fim');
    if(p==='/v1/contratos')L=L.filter(x=>x.data_inicio>=q.get('data_inicio')&&x.data_inicio<=q.get('data_fim'));
    if(q.get('data_alteracao_de'))L=L.filter(x=>(x.data_alteracao||x.ultima_atualizacao||'')>=q.get('data_alteracao_de'));return L};
  const f=async(url,o={})=>{const u=new URL(url);const m=(o.method||'GET').toUpperCase();const b=o.body?String(o.body):'';const q=u.searchParams;
    if(u.pathname==='/oauth/token'){const p=new URLSearchParams(b);if(!st.tokens.has(p.get('refresh_token')))return json(400,{error:'invalid_grant'});st.tokens.clear();const novo='rt-'+(++st.n);st.tokens.add(novo);return json(200,{access_token:'at-'+st.n,refresh_token:novo,expires_in:3600})}
    if(u.hostname==='ca.test'){st.chamadas.push(u.pathname+u.search);const p=u.pathname;
      if(st.quebra[p]>0){st.quebra[p]--;return json(404,{message:'quebrou'})}
      if(p==='/v1/notas-fiscais'&&(Date.parse(q.get('data_final'))-Date.parse(q.get('data_inicial')))/864e5>15)return json(400,{message:'15 dias'});
      if(p==='/v1/financeiro/contas-a-receber'&&!q.get('data_vencimento_de')&&!q.get('data_alteracao_de'))return json(400,{message:'período obrigatório'});
      const tam=+q.get('tamanho_pagina')||10,pag=+q.get('pagina')||1;if(recusaTam[p]&&tam>recusaTam[p])return json(400,{message:'tamanho_pagina inválido'});
      if(p==='/v1/venda/vendedores')return json(200,[{id:'v1',nome:'Ana'},{id:'v2',nome:'Bia'}]);
      if(p==='/v1/financeiro/categorias-dre')return json(200,{itens:[{id:'d1',descricao:'Receita'}]});
      if(p==='/v1/venda/busca')return json(200,{itens:[],total_itens:0});
      const L=filtra(p,q),pg=L.slice((pag-1)*tam,pag*tam);
      if(p==='/v1/pessoas'||p==='/v1/produtos')return json(200,{items:pg,totalItems:L.length});
      if(p==='/v1/orcamentos')return json(200,{itens:pg,total_itens:L.filter(x=>x.situacao==='ORCAMENTO').length});
      if(p==='/v1/notas-fiscais')return json(200,{itens:pg,paginacao:{total_itens:L.length}});
      if(D[p])return json(200,{itens:pg,itens_totais:L.length});return json(404,{})}
    if(u.pathname==='/rest/v1/rpc/ca_trava_pega'){const a=JSON.parse(b);const t=Date.now();if(st.trava.ate<t||st.trava.dono===a.dono){st.trava={dono:a.dono,ate:t+a.segundos*1000};return json(200,true)}return json(200,false)}
    if(u.pathname==='/rest/v1/rpc/ca_trava_solta'){const a=JSON.parse(b);if(st.trava.dono===a.dono)st.trava.ate=0;return json(200,null)}
    if(u.pathname==='/rest/v1/rpc/ca_banco_mb')return json(200,st.mb);
    if(u.pathname==='/rest/v1/rpc/ca_registros_contagem'){const o={};for(const r of st.reg.values()){const t=o[r.tipo]||(o[r.tipo]={total:0,por_ano:{}});t.total++;if(r.data){const a=r.data.slice(0,4);t.por_ano[a]=(t.por_ano[a]||0)+1}}return json(200,o)}
    if(u.pathname==='/rest/v1/integracoes'){if(m==='GET')return json(200,[st.integ]);if(m==='PATCH'){Object.assign(st.integ,JSON.parse(b));return new Response(null,{status:204})}}
    if(u.pathname==='/rest/v1/ca_registros'&&m==='HEAD'){const n=[...st.reg.values()].filter(r=>r.tipo===(q.get('tipo')||'').slice(3)&&(!q.get('dados->>situacao')||r.dados.situacao===q.get('dados->>situacao').slice(3))).length;return new Response(null,{status:200,headers:{'content-range':'0-0/'+n}})}
    if(u.pathname==='/rest/v1/ca_registros'&&m==='POST'){if(!/merge-duplicates/.test(o.headers.Prefer))return json(409,{});JSON.parse(b).forEach(r=>st.reg.set(r.tipo+'|'+r.id,r));return new Response(null,{status:201})}
    return json(404,{erro:u.pathname})};
  return {st,f}}
// Parcelas (baixas): uma chamada por parcela; a lista do que falta vem do banco (ca_parcelas_pendentes).
function falsosParcelas({pend=[],some=new Set(),quebra=new Set(),recusa=new Set(),mb=190,semFuncao=false,so025=false}={}){
  const st={integ:{nome:'conta-azul',segredo:'rt-0',info:{cofre:{carga_completa:true}}},tokens:new Set(['rt-0']),n:0,trava:{dono:null,ate:0},chamadas:[],reg:new Map(),pend:[...pend],mb,rpcs:[]};
  const json=(s,o)=>new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json'}});
  const f=async(url,o={})=>{const u=new URL(url);const m=(o.method||'GET').toUpperCase();const b=o.body?String(o.body):'';
    if(u.pathname==='/oauth/token'){const p=new URLSearchParams(b);if(!st.tokens.has(p.get('refresh_token')))return json(400,{error:'invalid_grant'});st.tokens.clear();const novo='rt-'+(++st.n);st.tokens.add(novo);return json(200,{access_token:'at-'+st.n,refresh_token:novo,expires_in:3600})}
    if(u.hostname==='ca.test'){st.chamadas.push(u.pathname);const mm=u.pathname.match(/^\/v1\/financeiro\/eventos-financeiros\/parcelas\/(.+)$/);if(!mm)return json(404,{});const id=decodeURIComponent(mm[1]);
      if(some.has(id))return json(404,{message:'não encontrada'});if(quebra.has(id))return json(503,{message:'quebrou'});if(recusa.has(id))return json(400,{message:'parcela inválida'});
      return json(200,{id,status:'ACQUITTED',data_vencimento:'2026-11-10',valor_pago:100,nao_pago:0,perda:0,metodo_pagamento:'PIX',conciliado:true,
        conta_financeira:{id:'cf1',nome:'Banco X',tipo:'CONTA_CORRENTE',banco:'X',agencia:'1',numero:'2'},valor_composicao:{valor_bruto:100,juros:0,multa:0,desconto:0,taxa:0,valor_liquido:100},
        evento:{id:'ev-'+id,tipo:'RECEITA',data_competencia:'2026-11-01',referencia:{origem:'VENDA'},condicao_pagamento:{quantidade_parcelas:2},rateio:[{id_categoria:'k1',nome_categoria:'Vendas',valor:70,valor_bruto:70,rateio_centro_custo:[{id_centro_custo:'cc1',nome_centro_custo:'Loja',valor:70,valor_bruto:70}]},{id_categoria:'k2',nome_categoria:'Frete',valor:30,valor_bruto:30}]},
        baixas:[{id:'b1',data_pagamento:'2026-11-08',metodo_pagamento:'PIX',conta_financeira:{id:'cf1',nome:'Banco X',tipo:'CONTA_CORRENTE',agencia:'1',numero:'2'},valor_composicao:{valor_bruto:60,valor_liquido:60},anexos:[{url:'https://x/arq.pdf'}]},{id:'b2',data_pagamento:'2026-11-12',anexos:[]}],data_alteracao:'2026-11-12T10:00:00'})}
    if(u.pathname==='/rest/v1/rpc/ca_trava_pega'){const a=JSON.parse(b);const t=Date.now();if(st.trava.ate<t||st.trava.dono===a.dono){st.trava={dono:a.dono,ate:t+a.segundos*1000};return json(200,true)}return json(200,false)}
    if(u.pathname==='/rest/v1/rpc/ca_trava_solta'){const a=JSON.parse(b);if(st.trava.dono===a.dono)st.trava.ate=0;return json(200,null)}
    if(u.pathname==='/rest/v1/rpc/ca_banco_mb')return json(200,st.mb);
    if(u.pathname==='/rest/v1/rpc/ca_parcelas_faltam'&&(semFuncao||so025))return json(404,{code:'PGRST202',message:'Could not find the function'});
    if(u.pathname==='/rest/v1/rpc/ca_parcelas_pendentes'||u.pathname==='/rest/v1/rpc/ca_parcelas_faltam'){st.rpcs.push(u.pathname.split('/').pop());if(semFuncao)return json(404,{message:'Could not find the function'});const n=JSON.parse(b).n;
      return json(200,st.pend.filter(x=>{const r=st.reg.get('parcelas|'+x.id);return !r}).slice(0,n))}
    if(u.pathname==='/rest/v1/integracoes'){if(m==='GET')return json(200,[st.integ]);if(m==='PATCH'){Object.assign(st.integ,JSON.parse(b));return new Response(null,{status:204})}}
    if(u.pathname==='/rest/v1/ca_registros'&&m==='POST'){if(!/merge-duplicates/.test(o.headers.Prefer))return json(409,{});JSON.parse(b).forEach(r=>st.reg.set(r.tipo+'|'+r.id,r));return new Response(null,{status:201})}
    return json(404,{erro:u.pathname})};
  return {st,f}}
const ENV={CA_API:'https://ca.test',SUPABASE_URL:'https://sb.test',SUPABASE_SERVICE_ROLE_KEY:'srv',CA_CLIENT_ID:'cid',CA_CLIENT_SECRET:'csec'};
(async()=>{const {medir,totalDe,carregar,noite,conferir,planoCarga,parcelas}=await import(pathToFileURL(path.join(__dirname,'../supabase/functions/conta-azul-cofre/cofre.js')).href);
  const roda=(F,o={})=>medir({env:ENV,f:F.f,agora:()=>AGORA,espera:()=>Promise.resolve(),...o}).then(r=>({r}),e=>({e:e.message}));

  console.log('1) Conta cada tipo, com o nome de total de cada parte da API');
  let F=falsos();let x=await roda(F);const T=x.r&&x.r.tipos||{};
  ok(!x.e&&T.pessoas&&T.pessoas.total===3445&&T.pessoas.exato,'pessoas: totalItems',x.e||T.pessoas);
  ok(T.vendas&&T.vendas.total===6177,'vendas: total_itens',T.vendas);
  ok(T.categorias&&T.categorias.total===7,'financeiro: itens_totais',T.categorias);
  ok(!T.servicos&&!T.notas_servico&&!F.st.chamadas.some(c=>/servico/.test(c)),'serviços e notas de serviço ficam de fora (só vende produto)',F.st.chamadas.filter(c=>/servico/.test(c)));
  ok(T.vendedores&&T.vendedores.total===3,'vendedores: lista simples',T.vendedores);
  ok(T.pessoas.bytes_item>0,'mede o tamanho de cada registro pela amostra',T.pessoas);

  console.log('2) Por ano onde a API exige período');
  ok(T.contas_a_receber&&T.contas_a_receber.total===1500&&T.contas_a_receber.por_ano['2024']===300,'contas a receber somadas ano a ano (por vencimento)',T.contas_a_receber);
  ok(Object.keys(T.contas_a_receber.por_ano).join()==='2021,2022,2023,2024,2025,2026,2027','de 2021 até o ano que vem',T.contas_a_receber.por_ano);
  ok(F.st.chamadas.filter(c=>c.startsWith('/v1/financeiro/contas-a-pagar')).every(c=>/data_vencimento_de=(\d{4})-01-01&data_vencimento_ate=\1-12-31/.test(c)),'cada chamada cabe em 365 dias (1º/jan a 31/dez)');
  ok(T.notas_fiscais&&T.notas_fiscais.total===55&&T.notas_fiscais.amostra,'notas fiscais: total dentro de "paginacao", amostra dos últimos 15 dias',T.notas_fiscais);
  ok(F.st.nfe&&F.st.nfe.join()==='2026-11-26,2026-12-10','notas fiscais: a API só aceita 15 dias por chamada',F.st.nfe);
  x=await roda(falsos(),{anoInicial:2024});ok(!x.e&&Object.keys(x.r.tipos.contas_a_pagar.por_ano)[0]==='2024','dá para começar de outro ano');

  console.log('3) Não grava nada além do token e do resumo');
  ok(F.st.escritas.length===0,'nenhuma escrita em outras tabelas',F.st.escritas);
  ok(F.st.integ.info.medicao&&F.st.integ.info.medicao.tipos.vendas.total===6177&&F.st.integ.info.ultima_sincronizacao==='x','resumo guardado em integracoes.info.medicao, sem apagar o resto');
  ok(x.r.chamadas<=60,'cabe no limite do Conta Azul (até ~60 chamadas)',x.r.chamadas);
  ok(typeof x.r.mb_estimado==='number','estima quantos MB ocuparia',x.r.mb_estimado);

  console.log('4) Mesmo token e mesma trava da função conta-azul');
  F=falsos();await roda(F);ok(F.st.integ.segredo==='rt-1'&&F.st.integ.info.acesso==='at-1','renova o token e grava o novo');
  const n0=F.st.n;await roda(F);ok(F.st.n===n0,'na mesma hora reaproveita o acesso (não gasta o token)');
  F=falsos({lento:5});F.st.trava={dono:'conta-azul-busca',ate:Date.now()+60e3};x=await roda(F);
  ok(x.r&&x.r.ocupado&&F.st.chamadas.length===0,'com a busca de vendas rodando, responde "ocupado" e não chama nada',x);
  F=falsos();x=await roda(F);ok(F.st.trava.ate===0,'solta a trava no fim');

  console.log('5) Recusa e limite');
  F=falsos({recusa:{'/v1/contratos':403}});x=await roda(F);
  ok(!x.e&&!x.r.tipos.contratos&&x.r.erros.some(e=>e.tipo==='contratos'&&e.status===403)&&x.r.tipos.vendas,'uma parte recusada fica nos erros e o resto é medido',x.r&&x.r.erros);
  F=falsos({limite:2});x=await roda(F);ok(!x.e&&x.r.tipos.pessoas&&x.r.tipos.pessoas.total===3445,'limite de chamadas (429): espera e tenta de novo');
  let t=AGORA;F=falsos();x=await medir({env:ENV,f:F.f,agora:()=>(t+=5e3),espera:()=>Promise.resolve()}).then(r=>({r}));
  ok(x.r.incompleto===true&&F.st.trava.ate===0,'perto do limite de tempo da função para e marca "incompleto"',x.r.incompleto);


  console.log('7) Carga completa em pedaços');
  let G=falsosCarga({recusaTam:{'/v1/financeiro/contas-a-receber':200}});let relogio=AGORA;const tic=()=>(relogio+=1000);
  const carga=(o={})=>carregar({env:ENV,f:G.f,agora:tic,espera:()=>Promise.resolve(),limiteMs:20e3,...o});
  let r1=await carga();
  ok(!r1.completa&&r1.feitas>0&&G.st.integ.info.cofre.carga&&G.st.integ.info.cofre.carga.i===r1.feitas,'primeira chamada faz um pedaço e guarda onde parou',r1);
  let voltas=1,ult=r1;while(!ult.completa&&voltas<60){ult=await carga();voltas++}
  ok(ult.completa&&voltas>2,'termina em várias chamadas ('+voltas+')',ult);
  const conta=t=>[...G.st.reg.values()].filter(r=>r.tipo===t).length;
  ok(conta('pessoas')===1500&&conta('contas_a_receber')===700&&conta('contas_a_pagar')===40&&conta('orcamentos')===130,'traz tudo, página por página (pessoas 1500, receber 700, pagar 40, orçamentos 130)',{p:conta('pessoas'),r:conta('contas_a_receber'),a:conta('contas_a_pagar'),o:conta('orcamentos')});
  ok(conta('notas_fiscais')===30&&conta('transferencias')===4&&conta('contratos')===1&&conta('vendedores')===2&&conta('categorias_dre')===1,'notas (de 15 em 15 dias), transferências, contratos e listas pequenas',['notas_fiscais','transferencias','contratos','vendedores','categorias_dre'].map(conta));
  ok(G.st.chamadas.filter(c=>c.startsWith('/v1/notas-fiscais')).every(c=>{const q=new URL('http://x'+c).searchParams;return (Date.parse(q.get('data_final'))-Date.parse(q.get('data_inicial')))/864e5<=14}),'nenhuma busca de notas passa de 15 dias');
  ok(G.st.chamadas.some(c=>/contas-a-receber.*tamanho_pagina=500/.test(c))&&G.st.chamadas.some(c=>/contas-a-receber.*tamanho_pagina=200/.test(c))&&!G.st.chamadas.some(c=>/contas-a-receber.*tamanho_pagina=50&/.test(c)),'tamanho de página recusado: tenta o próximo menor');
  const rr=G.st.reg.get('contas_a_receber|r5');ok(rr&&rr.data==='2023-06-15'&&rr.dados.total===10,'cada registro com a data principal (vencimento) e a resposta inteira',rr);
  const nf=G.st.reg.get('notas_fiscais|NF3');ok(nf&&nf.data&&nf.data.startsWith('2026-1'),'notas pelo número de acesso, com a data de emissão',nf);
  ok(G.st.reg.get('pessoas|p5').alterado_em==='2025-01-01T10:00:00-03:00','hora de alteração guardada no fuso de São Paulo',G.st.reg.get('pessoas|p5'));
  ok(G.st.integ.info.cofre.carga_completa&&!G.st.integ.info.cofre.carga&&G.st.integ.info.cofre.ultima_carga.gravados===G.st.reg.size,'marca a carga completa e quantos gravou',G.st.integ.info.cofre.ultima_carga);
  ok(G.st.integ.info.cofre.ultima_carga.recebidos.pessoas.linhas===1500&&G.st.integ.info.cofre.ultima_carga.recebidos.pessoas.sem_id===0,'conta quantas linhas chegaram de cada tipo (e quantas sem id)',G.st.integ.info.cofre.ultima_carga.recebidos.pessoas);
  ok(G.st.integ.info.medicao===undefined&&G.st.integ.segredo===('rt-'+G.st.n),'o token guardado continua valendo');
  const n1=G.st.chamadas.length;const r2=await carga();ok(r2.nada&&G.st.chamadas.length===n1,'depois de completa, não busca de novo');
  const r3=await carga({refazer:true});ok(!r3.nada&&r3.feitas>0,'"refazer" começa outra carga do zero');
  ok(G.st.reg.size===[...new Set([...G.st.reg.keys()])].length,'refazer não duplica (mesmo tipo e id = mesma linha)');

  console.log('8) Carga com erro no meio');
  G=falsosCarga({quebra:{'/v1/produtos':2}});relogio=AGORA;let e1=await carregar({env:ENV,f:G.f,agora:tic,espera:()=>Promise.resolve(),limiteMs:60e3});
  ok(!e1.completa&&e1.erro&&/produtos/.test(e1.erro)&&G.st.trava.ate===0,'deu erro: para, guarda onde parou e solta a trava',e1);
  e1=await carregar({env:ENV,f:G.f,agora:tic,espera:()=>Promise.resolve(),limiteMs:60e3});
  ok(!e1.completa&&e1.erro,'segunda vez ainda erro');
  e1=await carregar({env:ENV,f:G.f,agora:tic,espera:()=>Promise.resolve(),limiteMs:600e3});
  ok([...G.st.reg.values()].some(r=>r.tipo==='produtos')&&e1.completa&&!e1.pulos.length,'o erro passou: retoma do mesmo ponto e termina sem pular nada',e1);
  G=falsosCarga({quebra:{'/v1/produtos':9}});relogio=AGORA;for(let k=0;k<6;k++){e1=await carregar({env:ENV,f:G.f,agora:tic,espera:()=>Promise.resolve(),limiteMs:600e3});if(e1.completa)break}
  ok(e1.completa&&e1.pulos.length===1&&/produtos/.test(e1.pulos[0])&&[...G.st.reg.values()].some(r=>r.tipo==='pessoas'),'erro que não passa: depois de 3 vezes pula aquele pedaço, anota e segue',e1.pulos);

  console.log('8b) Trava de espaço');
  G=falsosCarga();G.st.mb=401;relogio=AGORA;let ch=await carregar({env:ENV,f:G.f,agora:tic,espera:()=>Promise.resolve(),limiteMs:600e3});
  ok(!ch.completa&&/401 MB/.test(ch.erro||'')&&G.st.reg.size===0&&!G.st.chamadas.length,'banco acima de 400 MB: não busca nem grava nada e diz por quê',ch);
  ch=await carregar({env:{...ENV,CA_COFRE_LIMITE_MB:'450'},f:G.f,agora:tic,espera:()=>Promise.resolve(),limiteMs:600e3});ok(ch.completa&&G.st.reg.size>0,'o limite pode ser ajustado nos segredos da função');
  G.st.mb=420;const chn=await noite({env:ENV,f:G.f,agora:()=>AGORA,espera:()=>Promise.resolve()});ok(/420 MB/.test(chn.erro||'')&&chn.gravados===0,'a noite também para');

  console.log('9) Noite: o que mudou');
  G=falsosCarga();const nt=await noite({env:ENV,f:G.f,agora:()=>AGORA,espera:()=>Promise.resolve()});
  ok(nt.completa&&G.st.reg.get('pessoas|p0')&&!G.st.reg.get('pessoas|p500'),'traz só quem mudou nos últimos dias',{n:nt.gravados});
  ok(G.st.reg.get('contas_a_receber|r1')&&!G.st.reg.get('contas_a_receber|r9'),'contas a receber pela data de alteração');
  ok(G.st.chamadas.some(c=>/notas-fiscais.*data_inicial=2026-11-26&data_final=2026-12-10/.test(c))&&G.st.reg.get('transferencias|t1'),'notas dos últimos 30 dias (2 × 15) e transferências recentes');
  ok(G.st.integ.info.cofre.noite&&G.st.integ.info.cofre.noite.gravados===nt.gravados,'guarda o resumo da noite');

  console.log('10) Conferência');
  G=falsosCarga();relogio=AGORA;let cc;do cc=await carregar({env:ENV,f:G.f,agora:tic,espera:()=>Promise.resolve(),limiteMs:600e3});while(!cc.completa);
  let cf=await conferir({env:ENV,f:G.f,agora:()=>AGORA,espera:()=>Promise.resolve()});
  ok(cf.ok===true&&!cf.diferencas.length&&cf.banco_mb===190,'tudo igual: conferência ok (orçamentos recusados não contam como diferença), e anota o tamanho do banco',cf);
  G.st.reg.delete('contas_a_receber|r5');G.st.reg.delete('pessoas|p7');
  cf=await conferir({env:ENV,f:G.f,agora:()=>AGORA,espera:()=>Promise.resolve()});
  ok(!cf.ok&&cf.diferencas.some(d=>d.tipo==='contas_a_receber'&&d.ano===2023&&d.conta_azul===175&&d.banco===174)&&cf.diferencas.some(d=>d.tipo==='pessoas'&&d.banco===1499),'faltou registro: mostra o tipo, o ano e as duas contagens',cf.diferencas);
  ok(G.st.integ.info.cofre.conferencia&&G.st.integ.info.cofre.conferencia.diferencas.length===cf.diferencas.length&&G.st.integ.info.cofre.carga_completa,'guarda o resultado sem apagar o resto do cofre');

  console.log('11) Banco (migração 020)');
  let PG=null;for(const d of [process.env.PGLITE,...(process.env.NODE_PATH||'').split(path.delimiter)].filter(Boolean)){try{PG=require(require.resolve('@electric-sql/pglite',{paths:[d,path.join(d,'node_modules')]}));break}catch(e){}}
  if(!PG)console.log('  – pulado: PGlite não instalado (defina PGLITE=<pasta> para testar o SQL)');
  else{const db=new PG.PGlite();const M=f=>fs.readFileSync(path.join(__dirname,'../supabase/migrations',f),'utf8');
    await db.exec(`create role authenticated; create role anon; create role service_role; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid',true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('email',current_setting('t.email',true)) $$;`);
    await db.exec(M('001_base.sql').replace(/do \$\$ begin\s+alter publication[\s\S]*?end \$\$;/,''));await db.exec(M('003_permissoes.sql'));await db.exec(M('009_conta_azul.sql'));await db.exec(M('014_conta_azul_na_hora.sql'));
    await db.exec(`create table public.ca_config (id int primary key default 1 check (id = 1), funcao_url text); alter table public.ca_config enable row level security; insert into public.ca_config values (1,'https://antes')`); // como a 015 deixa
    const antes=(await db.query(`select (select md5(string_agg(t::text,'|' order by path)) from docs t) d,(select md5(string_agg(t::text,'|' order by id)) from ca_vendas t) v,(select md5(string_agg(prosrc,'|' order by proname)) from pg_proc where proname in ('ca_pode_buscar','ca_trava_pega','ca_trava_solta','ca_cron_confere','ca_estado')) f`)).rows[0];
    await db.exec(M('020_conta_azul_cofre.sql'));
    const depois=(await db.query(`select (select md5(string_agg(t::text,'|' order by path)) from docs t) d,(select md5(string_agg(t::text,'|' order by id)) from ca_vendas t) v,(select md5(string_agg(prosrc,'|' order by proname)) from pg_proc where proname in ('ca_pode_buscar','ca_trava_pega','ca_trava_solta','ca_cron_confere','ca_estado')) f`)).rows[0];
    ok(antes.d===depois.d&&antes.v===depois.v&&antes.f===depois.f,'a 020 não muda documentos, vendas nem as funções que já existiam',{antes,depois});
    const cfg=(await db.query(`select * from ca_config`)).rows;ok(cfg.length===1&&cfg[0].funcao_url==='https://antes'&&cfg[0].cofre_url===null,'ca_config: mantém o que tinha e ganha só a coluna vazia',cfg);
    await db.query(`insert into docs(path,data) values ('usuarios/g','{"email":"g@x","perfil":"gestao"}'),('usuarios/e','{"email":"e@x","perfil":"escritorio"}'),('usuarios/o','{"email":"o@x","perfil":"operacao"}')`);
    await db.query(`insert into ca_registros(tipo,id,dados,data) values ('contas_a_receber','r1','{"total":10}','2024-03-01'),('contas_a_receber','r2','{}','2024-05-01'),('contas_a_receber','r3','{}','2025-01-01'),('pessoas','p1','{}',null)`);
    const c=(await db.query(`select public.ca_registros_contagem() r`)).rows[0].r;
    ok(c.contas_a_receber.total===3&&c.contas_a_receber.por_ano['2024']===2&&c.pessoas.total===1,'contagem por tipo e por ano',c);
    const le=async email=>{await db.exec(`set role authenticated; select set_config('t.email','${email}',false)`);const n=(await db.query(`select count(*)::int n from ca_registros`)).rows[0].n;await db.exec(`reset role`);return n};
    ok(await le('g@x')===4&&await le('e@x')===4,'gestão e escritório leem');
    ok(await le('o@x')===0&&await le('ninguem@x')===0,'chão de fábrica e quem não tem acesso não leem');
    let grava=true;try{await db.exec(`set role authenticated; select set_config('t.email','g@x',false); insert into ca_registros(tipo,id,dados) values ('x','y','{}')`)}catch(e){grava=false}await db.exec('reset role');
    ok(!grava,'ninguém do app grava (só o servidor)');
    let chama=true;try{await db.exec(`set role authenticated; select public.ca_registros_contagem()`)}catch(e){chama=false}await db.exec('reset role');
    ok(!chama,'a contagem só o servidor chama');
    ok((await db.query(`select public.ca_banco_mb() r`)).rows[0].r>0,'tamanho do banco em MB');
    await db.query(`select public.ca_cofre_passo()`);ok(true,'sem endereço da função, o passo do agendador não faz nada (nem quebra)');
    await db.exec(M('020_conta_azul_cofre.sql'));ok((await db.query(`select count(*)::int n from ca_registros`)).rows[0].n===4,'a 020 roda de novo sem quebrar nem apagar nada');
    // 025: quais parcelas buscar
    await db.query(`insert into ca_registros(tipo,id,dados,data,alterado_em) values
      ('contas_a_pagar','a1','{"pago":50}','2026-11-01','2026-11-01'),('contas_a_pagar','a2','{"pago":0}','2026-12-01','2026-12-01'),
      ('contas_a_receber','r4','{"pago":10}','2026-12-05','2026-12-05'),('contas_a_receber','r5','{"pago":10}','2025-01-05','2025-01-05'),
      ('contas_a_receber','r6','{"pago":10}','2026-06-05','2026-12-09T12:00:00Z'),
      ('parcelas','r5','{}','2025-01-05',null),('parcelas','r6','{}',null,null)`);
    await db.query(`update ca_registros set sincronizado='2026-12-01' where tipo='parcelas'`);
    const reg0=(await db.query(`select md5(string_agg(t::text,'|' order by tipo,id)) h from ca_registros t`)).rows[0].h;
    await db.exec(M('025_conta_azul_parcelas.sql'));
    ok((await db.query(`select md5(string_agg(t::text,'|' order by tipo,id)) h from ca_registros t`)).rows[0].h===reg0,'a 025 não muda nenhum registro');
    const pp=(await db.query(`select * from public.ca_parcelas_pendentes(10)`)).rows;
    ok(JSON.stringify(pp)===JSON.stringify([{id:'r4',de:'receber'},{id:'a1',de:'pagar'},{id:'r6',de:'receber'}]),'pendentes: as pagas sem parcela e as que mudaram depois, vencimento mais novo primeiro (sem as não pagas e as em dia)',pp);
    ok((await db.query(`select * from public.ca_parcelas_pendentes(1)`)).rows.length===1,'respeita o tamanho do lote');
    let pchama=true;try{await db.exec(`set role authenticated; select * from public.ca_parcelas_pendentes(5)`)}catch(e){pchama=false}await db.exec('reset role');
    ok(!pchama,'só o servidor pergunta as pendentes');
    await db.exec(M('025_conta_azul_parcelas.sql'));ok(true,'a 025 roda de novo sem quebrar');
    await db.close();await new Promise(r=>setTimeout(r,300))}
  console.log('12) Parcelas: pagamentos de cada conta (baixas)');
  {const pend=Array.from({length:130},(_,i)=>({id:'r'+i,de:i%3?'receber':'pagar'}));
   let P=falsosParcelas({pend,some:new Set(['r4']),});const pa=await parcelas({env:ENV,f:P.f,agora:()=>AGORA,espera:()=>Promise.resolve()});
   const r0=P.st.reg.get('parcelas|r0');
   ok(pa.completa&&pa.gravados===130&&P.st.reg.size===130&&P.st.chamadas.length===130,'busca uma por uma até não faltar nenhuma, e para',pa);
   ok(r0&&r0.data==='2026-11-12'&&r0.dados.ultima_baixa==='2026-11-12'&&r0.dados.de==='pagar'&&r0.dados.valor_pago===100&&r0.dados.conta_financeira.nome==='Banco X','guarda o pagamento: data da última baixa, valor, de onde veio e em que conta',r0&&r0.dados);
   ok(r0&&!JSON.stringify(r0.dados).includes('arq.pdf')&&!('agencia' in r0.dados.conta_financeira)&&!JSON.stringify(r0.dados.baixas).includes('agencia')&&r0.dados.baixas[0].conta_financeira.nome==='Banco X'&&r0.dados.baixas[0].valor_composicao.valor_liquido===60&&!('condicao_pagamento' in r0.dados.evento)&&r0.dados.baixas.length===2,'não guarda anexos nem dados da conta do banco além do nome (economiza espaço)',r0&&r0.dados);
   ok(r0&&r0.alterado_em==='2026-11-12T10:00:00-03:00'&&r0.sincronizado,'anota quando mudou no Conta Azul e quando foi buscada');
   ok(r0&&JSON.stringify(r0.dados.evento.rateio)===JSON.stringify([{id_categoria:'k1',nome_categoria:'Vendas',valor:70,rateio_centro_custo:[{id_centro_custo:'cc1',nome_centro_custo:'Loja',valor:70}]},{id_categoria:'k2',nome_categoria:'Frete',valor:30,rateio_centro_custo:[]}]),'guarda o rateio por categoria e centro de custo (para a DRE)',r0&&r0.dados.evento);
   ok(P.st.rpcs.every(x=>x==='ca_parcelas_faltam'),'pergunta as pendentes pela função nova (027)');
   const r4=P.st.reg.get('parcelas|r4');ok(r4&&r4.dados.sem_parcela===true&&r4.data===null&&pa.sem_parcela===1,'conta que o Conta Azul não acha mais: marca e não pergunta de novo',r4);
   ok(P.st.integ.info.cofre.parcelas.total===130&&P.st.integ.info.cofre.parcelas.em_dia&&P.st.integ.info.cofre.carga_completa,'guarda o resumo sem apagar o resto do cofre',P.st.integ.info.cofre);
   P=falsosParcelas({pend,quebra:new Set(['r1','r2','r5','r7','r8','r10'])});const pq=await parcelas({env:ENV,f:P.f,agora:()=>AGORA,espera:()=>Promise.resolve()});
   ok(!pq.completa&&pq.erros.length===5&&/parcela r1: 503/.test(pq.erros[0])&&P.st.chamadas.length<40,'5 erros: para logo, grava o que deu e conta por quê',pq);
   ok(P.st.reg.has('parcelas|r0')&&!P.st.reg.has('parcelas|r1'),'a que deu erro do servidor não é marcada (tenta de novo depois)');
   P=falsosParcelas({pend,recusa:new Set(['r1','r2','r5','r7','r8','r10'])});const pr=await parcelas({env:ENV,f:P.f,agora:()=>AGORA,espera:()=>Promise.resolve()});
   ok(pr.completa&&pr.recusadas===6&&P.st.reg.get('parcelas|r1').dados.recusada===400&&P.st.reg.size===130,'recusa fixa do Conta Azul (400): marca com o motivo e não trava a fila',pr);
   P=falsosParcelas({pend,mb:401});const pc=await parcelas({env:ENV,f:P.f,agora:()=>AGORA,espera:()=>Promise.resolve()});
   ok(pc.cheio&&!P.st.chamadas.length&&!P.st.reg.size&&/401 MB/.test(pc.erros[0]),'banco acima de 400 MB: não busca nada',pc);
   let t=AGORA;P=falsosParcelas({pend});const pt=await parcelas({env:ENV,f:P.f,agora:()=>(t+=1000),espera:()=>Promise.resolve(),limiteMs:20e3});
   ok(!pt.completa&&pt.gravados>0&&pt.gravados<130&&P.st.integ.info.cofre.parcelas.em_dia===null,'acabou o tempo: grava o pedaço e continua na próxima vez',pt);
   const pt2=await parcelas({env:ENV,f:P.f,agora:()=>AGORA,espera:()=>Promise.resolve()});ok(pt2.completa&&P.st.reg.size===130&&P.st.integ.info.cofre.parcelas.total===130,'na vez seguinte termina',pt2);
   P=falsosParcelas({pend,so025:true});const p25=await parcelas({env:ENV,f:P.f,agora:()=>AGORA,espera:()=>Promise.resolve()});
   ok(p25.completa&&P.st.reg.size===130&&P.st.rpcs.includes('ca_parcelas_pendentes'),'banco só com a 025: usa a função antiga e segue',p25);
   P=falsosParcelas({pend,semFuncao:true});let pe;try{await parcelas({env:ENV,f:P.f,agora:()=>AGORA,espera:()=>Promise.resolve()})}catch(e){pe=e.message}
   ok(/ca_parcelas_pendentes/.test(pe||'')&&!P.st.chamadas.length,'sem a migração 025: avisa e não busca nada',pe);}

  console.log('6) Total de cada formato');
  ok(totalDe({itens:[1,2],total_itens:'30'}).n===30&&totalDe({items:[1]}).exato===false&&totalDe(null).n===0,'formatos estranhos não quebram');

  console.log(falhas?`\n${falhas} falha(s)`:'\nTudo certo');process.exit(falhas?1:0)})();
