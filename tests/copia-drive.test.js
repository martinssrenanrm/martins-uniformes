// Teste: função "copia-drive" do Supabase (supabase/functions/copia-drive/nucleo.js), contra Google e Supabase falsos.
// Confere: ligar (estado de uso único, volta para o app), a cópia do dia (inteira, conferida, comprimida), não repetir,
// dados extras uma vez por semana, permissão revogada e que nada é apagado.
// Rodar: node tests/copia-drive.test.js   (não precisa de navegador nem de rede)
const path=require('path');const {pathToFileURL}=require('url');const zlib=require('zlib');
let falhas=0;const ok=(c,m,d)=>{console.log((c?'  ✔ ':'  ✘ ')+m+(!c&&d!==undefined?'\n      '+String(typeof d==='string'?d:JSON.stringify(d)).slice(0,400):''));if(!c)falhas++};
const AGORA=Date.parse('2026-12-10T02:07:00Z');
const ENV={SUPABASE_URL:'https://sb.test',SUPABASE_SERVICE_ROLE_KEY:'srv',GOOGLE_CLIENT_ID:'gid',GOOGLE_CLIENT_SECRET:'gsec',GOOGLE_AUTH_URL:'https://auth.test/o',GOOGLE_TOKEN_URL:'https://tok.test/token',GOOGLE_DRIVE_API:'https://drive.test'};
const snap=(n)=>JSON.stringify({pedidos:Array.from({length:n},(_,k)=>({id:'p'+k,cliente:'Cliente '+k})),produtos:[{id:'x'}],texto:'á'.repeat(3000)});
function falsos({copias={},revogado=false,semTabela=[],eventos=0,registros=0,fin=0}={}){
  const st={integ:null,docs:[],arquivos:[],pastas:[],tokens:new Set(),apagou:0,n:0,codigos:new Set(['cod-1']),ordem:[]};
  for(const [nome,txt] of Object.entries(copias)){const P=7;const n=Math.ceil(txt.length/P);st.docs.push({path:'backup/'+nome,col:'backup',data:{n,tam:txt.length}});for(let k=0;k<n;k++)st.docs.push({path:`backupp/${nome}~${k}`,col:'backupp',data:{d:txt.slice(k*P,(k+1)*P)}})}
  const tab={eventos:Array.from({length:eventos},(_,k)=>({id:'e'+String(k).padStart(5,'0')})),ca_vendas:[{id:'v1'}],ca_registros:Array.from({length:registros},(_,k)=>({tipo:'pessoas',id:'r'+k})),fin_lancamentos:Array.from({length:fin},(_,k)=>({id:'l'+k})),fin_dre_categoria:fin?[{cat_id:'c1',linha:'fora'}]:[]};
  const json=(s,o,h={})=>new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json',...h}});
  const f=async(url,o={})=>{const u=new URL(url);const m=(o.method||'GET').toUpperCase();const b=o.body;const h=o.headers||{};
    if(m==='DELETE'){st.apagou++;return new Response(null,{status:204})}
    if(u.host==='tok.test'){const p=new URLSearchParams(String(b));st.ordem.push('token:'+p.get('grant_type'));if(p.get('client_secret')!=='gsec')return json(401,{error:'invalid_client'});
      if(p.get('grant_type')==='authorization_code'){if(!st.codigos.has(p.get('code'))||p.get('redirect_uri')!=='https://sb.test/functions/v1/copia-drive')return json(400,{error:'invalid_grant'});st.codigos.delete(p.get('code'));st.tokens.add('rt-g');return json(200,{access_token:'at-'+(++st.n),refresh_token:'rt-g',expires_in:3600})}
      if(revogado||!st.tokens.has(p.get('refresh_token')))return json(400,{error:'invalid_grant'});return json(200,{access_token:'at-'+(++st.n),expires_in:3600})}
    if(u.host==='drive.test'){if(!u.pathname.startsWith('/upload/sessao/')&&!/^Bearer at-/.test(h.Authorization||''))return json(401,{});
      if(u.pathname==='/drive/v3/files'&&m==='POST'){const x=JSON.parse(b);const id='pasta'+(st.pastas.length+1);st.pastas.push({id,nome:x.name,trashed:false});return json(200,{id})}
      const mp=u.pathname.match(/^\/drive\/v3\/files\/(.+)$/);if(mp&&m==='GET'){const p=st.pastas.find(x=>x.id===decodeURIComponent(mp[1]));return p?json(200,{id:p.id,trashed:p.trashed}):json(404,{})}
      if(u.pathname==='/drive/v3/about')return json(200,{user:{emailAddress:'gestao@exemplo.test'}});
      if(u.pathname==='/upload/drive/v3/files'&&m==='POST'){const x=JSON.parse(b);const sess='s'+(st.arquivos.length+1);st.pend={sess,meta:x,len:+h['X-Upload-Content-Length']};return new Response(null,{status:200,headers:{location:'https://drive.test/upload/sessao/'+sess}})}
      if(u.pathname.startsWith('/upload/sessao/')&&m==='PUT'){const bytes=Buffer.from(b);if(bytes.length!==st.pend.len)return json(400,{});const id='arq'+(st.arquivos.length+1);st.arquivos.push({id,nome:st.pend.meta.name,pasta:st.pend.meta.parents[0],desc:st.pend.meta.description,bytes});return json(200,{id,name:st.pend.meta.name,size:String(bytes.length)})}
      return json(404,{})}
    if(u.pathname==='/rest/v1/integracoes'){if(m==='GET')return json(200,st.integ?[{segredo:st.integ.segredo,info:st.integ.info}]:[]);
      if(m==='POST'){st.integ=JSON.parse(b);return new Response(null,{status:201})}if(m==='PATCH'){Object.assign(st.integ,JSON.parse(b));return new Response(null,{status:204})}}
    if(u.pathname==='/rest/v1/docs'){const col=u.searchParams.get('col').slice(3);let L=st.docs.filter(d=>d.col===col);
      const lk=u.searchParams.get('path');if(lk){const pre=lk.replace(/^like\./,'').replace(/\*$/,'');L=L.filter(d=>d.path.startsWith(pre))}
      if(u.searchParams.get('order')==='path.desc')L=[...L].sort((a,b)=>a.path<b.path?1:-1);return json(200,L.map(d=>({path:d.path,data:d.data})))}
    const t=u.pathname.replace('/rest/v1/','');if(t in tab){if(semTabela.includes(t))return json(404,{code:'PGRST205'});const [a,z]=h.Range.split('-').map(Number);const L=tab[t].slice(a,z+1);return json(200,L,L.length?{'content-range':`${a}-${a+L.length-1}/*`}:{'content-range':'*/*'})}
    return json(404,{erro:u.pathname})};
  return {st,f}}
const gun=(bytes)=>zlib.gunzipSync(bytes).toString('utf8');
(async()=>{const N=await import(pathToFileURL(path.join(__dirname,'../supabase/functions/copia-drive/nucleo.js')).href);
  const tenta=p=>p.then(r=>({r}),e=>({e:e.message}));
  let relogio=AGORA;const agora=()=>relogio;

  console.log('1) Ligar: endereço do Google com a menor permissão e um estado de uso único');
  let F=falsos({copias:{'2026-12-09':snap(3)}});
  let x=await tenta(N.conectar({env:ENV,f:F.f,agora,volta:'https://app.test/martins/',estado:'est-123'}));
  const q=x.r&&new URL(x.r.url).searchParams;
  ok(x.r&&x.r.url.startsWith('https://auth.test/o?'),'devolve o endereço do Google',x);
  ok(q&&q.get('scope')==='https://www.googleapis.com/auth/drive.file'&&q.get('access_type')==='offline'&&q.get('prompt')==='consent','pede só drive.file, permissão duradoura e confirmação',q&&String(q));
  ok(q&&q.get('redirect_uri')==='https://sb.test/functions/v1/copia-drive'&&q.get('state')==='est-123','volta para a própria função, com o estado');
  ok(F.st.integ&&F.st.integ.segredo===''&&F.st.integ.info.pedido.estado==='est-123','guarda o pedido sem nenhum segredo ainda',F.st.integ);
  x=await tenta(N.conectar({env:ENV,f:F.f,agora,volta:'javascript:alert(1)'}));
  ok(x.e&&/volta/.test(x.e),'endereço de volta que não é https é recusado',x);
  x=await tenta(N.conectar({env:{...ENV,GOOGLE_CLIENT_SECRET:''},f:F.f,agora,volta:'https://app.test/'}));
  ok(x.e&&/GOOGLE_CLIENT_SECRET/.test(x.e),'sem os segredos do Google: diz qual falta',x);

  console.log('2) Volta do Google');
  x=await N.voltar({env:ENV,f:F.f,agora,code:'cod-1',state:'outro'});
  ok(x.erro&&!x.ir&&F.st.integ.segredo==='','estado errado: não troca o código nem redireciona',x);
  x=await N.voltar({env:ENV,f:F.f,agora:()=>AGORA+16*60e3,code:'cod-1',state:'est-123'});
  ok(x.erro&&F.st.integ.segredo==='','estado vencido (mais de 15 min): recusado',x);
  x=await N.voltar({env:ENV,f:F.f,agora,code:'cod-1',state:'est-123'});
  ok(x.ir==='https://app.test/martins/#drive=ok','deu certo: volta para o app com #drive=ok',x);
  ok(F.st.integ.segredo==='rt-g'&&F.st.integ.info.pasta==='pasta1'&&F.st.integ.info.conta==='gestao@exemplo.test','guarda a permissão, a pasta criada e a conta',F.st.integ.info);
  ok(F.st.integ.info.pedido===null,'o estado não vale de novo');
  x=await N.voltar({env:ENV,f:F.f,agora,code:'cod-1',state:'est-123'});
  ok(x.erro&&F.st.integ.segredo==='rt-g','o mesmo link usado de novo: recusado e não estraga a permissão',x);
  let G=falsos();await N.conectar({env:ENV,f:G.f,agora,volta:'https://app.test/',estado:'e2'});
  x=await N.voltar({env:ENV,f:G.f,agora,error:'access_denied',state:'e2'});
  ok(x.ir==='https://app.test/#drive=cancelado'&&G.st.integ.segredo==='','pessoa cancelou no Google: volta avisando, nada guardado',x);

  console.log('3) Cópia do dia: a última do app, inteira, conferida e comprimida');
  F.st.docs.push(...falsos({copias:{'2026-12-10':snap(5),'2026-12-10-antes-de-restaurar-x':snap(1)}}).st.docs);
  x=await tenta(N.copiar({env:ENV,f:F.f,agora,extras:false}));
  ok(x.r&&x.r.app&&x.r.app.arquivo==='copia-app-2026-12-10.json.gz','sobe a cópia mais nova do dia (não a de "antes de restaurar")',x);
  const a1=F.st.arquivos[0];
  ok(a1&&a1.pasta==='pasta1'&&gun(a1.bytes)===snap(5),'o arquivo no Drive, descomprimido, é idêntico à cópia do app',a1&&a1.nome);
  ok(a1&&a1.bytes.length<snap(5).length/3,'comprimido: bem menor que o original',a1&&[a1.bytes.length,snap(5).length]);
  ok(/Restaurar de um arquivo/.test(a1&&a1.desc),'a descrição ensina como restaurar');
  ok(F.st.integ.info.ultima_nome==='2026-12-10'&&F.st.integ.info.tamanho===a1.bytes.length&&F.st.integ.info.erro===null,'anota a última cópia para o app mostrar',F.st.integ.info);
  x=await tenta(N.copiar({env:ENV,f:F.f,agora,extras:false}));
  ok(x.r&&/já está/.test(x.r.app)&&F.st.arquivos.length===1,'a cópia do dia já foi: não sobe de novo (economiza tráfego)',x);
  x=await tenta(N.copiar({env:ENV,f:F.f,agora,extras:false,forca:true}));
  ok(x.r&&F.st.arquivos.length===2,'"Mandar agora" da gestão: sobe mesmo assim',x);

  console.log('4) Cópia com defeito no banco: não sobe nada e anota o erro');
  let H=falsos({copias:{'2026-12-10':snap(2)}});H.st.integ={segredo:'rt-g',info:{pasta:'pasta9'}};H.st.tokens.add('rt-g');
  H.st.docs=H.st.docs.filter(d=>d.path!=='backupp/2026-12-10~3');
  x=await tenta(N.copiar({env:ENV,f:H.f,agora,extras:false}));
  ok(x.e&&/incompleta/.test(x.e)&&!H.st.arquivos.length,'falta um pedaço: recusa',x);
  ok(/incompleta/.test(H.st.integ.info.erro||''),'o erro fica anotado para o app mostrar',H.st.integ.info);
  ok(H.st.pastas.length===1,'a pasta guardada sumiu do Drive: cria outra');

  console.log('5) Dados extras: uma vez por semana, página por página');
  let E=falsos({copias:{'2026-12-10':snap(2)},eventos:2500,registros:3,fin:1500});E.st.integ={segredo:'rt-g',info:{}};E.st.tokens.add('rt-g');
  x=await tenta(N.copiar({env:ENV,f:E.f,agora}));
  const ex=E.st.arquivos.find(a=>a.nome.startsWith('dados-extras-'));
  ok(x.r&&ex&&ex.nome==='dados-extras-2026-12-09.jsonl.gz','nunca foi: sobe os dados extras (nome com o dia de Brasília)',x);
  const linhas=ex?gun(ex.bytes).trim().split('\n').map(l=>JSON.parse(l)):[];
  const cont=t=>linhas.filter(l=>l.tabela===t).reduce((s,l)=>s+l.linhas.length,0);
  ok(linhas[0]&&linhas[0].tipo==='dados-extras'&&cont('eventos')===2500&&cont('ca_vendas')===1&&cont('ca_registros')===3,'traz todas as linhas de cada tabela',linhas[0]);
  ok(linhas.filter(l=>l.tabela==='eventos').length===3,'eventos em 3 páginas de até 1000');
  ok(cont('fin_lancamentos')===1500&&linhas.filter(l=>l.tabela==='fin_lancamentos').length===2&&cont('fin_dre_categoria')===1,'traz o financeiro próprio (lançamentos em 2 páginas e a linha da DRE de cada categoria)',x.r&&x.r.extras);
  ok(x.r&&x.r.extras&&x.r.extras.contagem.fin_parcelas===0&&x.r.extras.contagem.fin_baixas===0,'tabela do financeiro que não existe no banco: pula sem erro',x.r&&x.r.extras);
  ok(ex&&/financeiro/.test(ex.desc||''),'a descrição do arquivo diz que tem o financeiro',ex&&ex.desc);
  ok(E.st.integ.info.extras_contagem&&E.st.integ.info.extras_contagem.eventos===2500,'anota quantas linhas foram');
  relogio=AGORA+864e5;E.st.docs.push(...falsos({copias:{'2026-12-11':snap(2)}}).st.docs);
  x=await tenta(N.copiar({env:ENV,f:E.f,agora}));
  ok(x.r&&!x.r.extras&&x.r.app.arquivo,'no dia seguinte: só a cópia do app',x);
  relogio=AGORA+7*864e5;x=await tenta(N.copiar({env:ENV,f:E.f,agora}));
  ok(x.r&&x.r.extras,'uma semana depois: dados extras de novo',x);
  relogio=AGORA;
  let S=falsos({copias:{'2026-12-10':snap(2)},semTabela:['ca_registros']});S.st.integ={segredo:'rt-g',info:{}};S.st.tokens.add('rt-g');
  x=await tenta(N.copiar({env:ENV,f:S.f,agora}));
  ok(x.r&&x.r.extras&&x.r.extras.contagem.ca_registros===0,'banco sem a tabela do Conta Azul (outro cliente): pula e continua',x);

  console.log('6) Desligado e permissão revogada');
  let D=falsos({copias:{'2026-12-10':snap(2)}});
  x=await tenta(N.copiar({env:ENV,f:D.f,agora}));
  ok(x.r&&x.r.desligado&&!D.st.ordem.length,'sem ligar: não chama o Google',x);
  let R=falsos({copias:{'2026-12-10':snap(2)},revogado:true});R.st.integ={segredo:'rt-g',info:{ultima_nome:'2026-12-09'}};
  x=await tenta(N.copiar({env:ENV,f:R.f,agora}));
  ok(x.e&&/Ligar cópia no Google Drive/.test(x.e)&&R.st.integ.info.precisa_ligar===true,'Google não aceita mais: pede para ligar de novo',x);
  ok(R.st.integ.segredo==='rt-g'&&R.st.integ.info.ultima_nome==='2026-12-09','não apaga nada do que estava anotado');

  console.log('7) Nada é apagado');
  ok([F,G,H,E,S,D,R].every(z=>z.st.apagou===0),'nenhuma chamada DELETE (nem no banco, nem no Drive)');
  const fonte=require('fs').readFileSync(path.join(__dirname,'../supabase/functions/copia-drive/nucleo.js'),'utf8');
  ok(!/'DELETE'|"DELETE"|trashed:\s*true|emptyTrash/.test(fonte.replace(/\/\/.*$/gm,'')),'o código da função não tem apagar nem lixeira');
  const mig=require('fs').readFileSync(path.join(__dirname,'../supabase/migrations/023_copia_drive.sql'),'utf8').replace(/--.*$/gm,'');
  ok(!/\b(drop|truncate|delete)\b|create\s+or\s+replace/i.test(mig),'a migração 023 só acrescenta (sem drop, delete, truncate, create or replace)');

  console.log(falhas?`\n${falhas} falha(s)`:'\nTudo certo.');process.exit(falhas?1:0)})();
