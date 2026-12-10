// Teste: função "conta-azul-cofre" do Supabase, modo "medir" (supabase/functions/conta-azul-cofre), contra Conta Azul e Supabase falsos.
// Confere: conta cada tipo (com o nome de total de cada parte da API), por ano onde a API exige período, não grava
// nenhum registro, usa o mesmo token e a mesma trava da função "conta-azul", e registra recusas sem parar.
// Rodar: node tests/conta-azul-cofre.test.js   (não precisa de navegador nem de rede)
const path=require('path');const {pathToFileURL}=require('url');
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
const ENV={CA_API:'https://ca.test',SUPABASE_URL:'https://sb.test',SUPABASE_SERVICE_ROLE_KEY:'srv',CA_CLIENT_ID:'cid',CA_CLIENT_SECRET:'csec'};
(async()=>{const {medir,totalDe}=await import(pathToFileURL(path.join(__dirname,'../supabase/functions/conta-azul-cofre/cofre.js')).href);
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

  console.log('6) Total de cada formato');
  ok(totalDe({itens:[1,2],total_itens:'30'}).n===30&&totalDe({items:[1]}).exato===false&&totalDe(null).n===0,'formatos estranhos não quebram');

  console.log(falhas?`\n${falhas} falha(s)`:'\nTudo certo');process.exit(falhas?1:0)})();
