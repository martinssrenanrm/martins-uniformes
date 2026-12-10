// Teste: tela da cópia no Google Drive (Cadastros › Ajustes › Cópias de segurança; função copia-drive, migração 023).
// Confere: só gestão; some sem a função; ligar; ligada com a última cópia; erro; "parou"; volta do Google; restaurar .json.gz.
// Rodar: NODE_PATH=$(npm root -g) node tests/copia-drive-tela.test.js     PRINTS=<pasta> guarda os prints em 360×640.
const { chromium } = require('playwright');const fs=require('fs'),path=require('path');
const R=path.resolve(__dirname,'..');let falhas=0;const ok=(c,m)=>{console.log((c?'  ✔ ':'  ✘ ')+m);if(!c)falhas++};
(async()=>{const b=await chromium.launch();const er=[];
  const app=fs.readFileSync(path.join(R,'app.html'),'utf8');
  const html=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script>window.MARTINS_SB={url:'https://teste.supabase.co',key:'anon'}</script></head><body>${app}</body></html>`;
  const ctx=await b.newContext({viewport:{width:360,height:640},timezoneId:'America/Sao_Paulo'});
  await ctx.route('https://app.martins.test/**',r=>r.fulfill({contentType:'text/html',body:html}));
  await ctx.route('https://accounts.test/**',r=>r.fulfill({contentType:'text/html',body:'<p>Google (falso)</p>'}));
  await ctx.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){}}})}'}));
  const p=await ctx.newPage();p.on('pageerror',e=>er.push(e.message));
  await p.clock.setFixedTime(new Date('2026-12-10T10:00:00-03:00'));
  await p.goto('https://app.martins.test/');await p.waitForTimeout(1500);
  const abre=async(perfil,o={})=>{await p.evaluate(([perfil,o])=>{seed();state=normalizar(state);
      const u=state.usuarios.find(u=>u.perfil==='gestao');u.perfil=perfil;SESSAO={id:u.id,email:u.email};NV.pronto=true;NV.erro='';ui.inicio=null;ui.sheet=null;ui.drive=null;ui.driveBusy=false;
      window.CHAMADAS=[];NV.db=o.claude?null:{ev:{metricas:async()=>({}),
        ...(o.est!==undefined?{copiaEstado:async()=>{if(o.est==='sem')throw {code:'sem-drive'};return o.est},
          copiaDrive:async body=>{window.CHAMADAS.push(body);await new Promise(r=>setTimeout(r,120));if(o.falha)throw {code:'erro',message:o.falha};return body.modo==='conectar'?{url:'https://accounts.test/o?x=1'}:{app:{arquivo:'copia-app-2026-12-10.json.gz',tamanho:900000}}}}:{})},
        sinal:{ouvir:()=>{}}};
      ui.tela=o.tela||'cadastros';ui.cad=o.tela?'config':'ajustes';render()},[perfil,o]);await p.waitForTimeout(250);await p.evaluate(()=>render());await p.waitForTimeout(80)};
  const card=()=>p.evaluate(()=>{const h=[...document.querySelectorAll('.card h2')].find(x=>/Cópias de segurança/.test(x.textContent));return h?h.closest('.card').innerText.replace(/\s+/g,' '):null});
  const print=async(nome)=>{if(!process.env.PRINTS)return;await p.evaluate(()=>{document.getElementById('toast').innerHTML='';const h=[...document.querySelectorAll('h3')].find(x=>/Google Drive/.test(x.textContent))||[...document.querySelectorAll('.card h2')].find(x=>/Cópias de segurança/.test(x.textContent));h.scrollIntoView();scrollBy(0,-120)});await p.waitForTimeout(80);await p.screenshot({path:path.join(process.env.PRINTS,nome)})};
  const medidas=sel=>p.evaluate(sel=>{const e=document.querySelector(sel);if(!e)return null;const r=e.getBoundingClientRect();return {h:r.height,fs:parseFloat(getComputedStyle(e).fontSize),dentro:r.right<=innerWidth+1}},sel);

  console.log('1) Quando o bloco não aparece');
  await abre('gestao',{claude:true});let t=await card();
  ok(t&&!/Google Drive/.test(t),'sem Supabase (modo Claude): nada de Google Drive');
  await abre('gestao',{est:'sem'});t=await card();
  ok(t&&!/Google Drive/.test(t),'banco sem a migração 023: nada de Google Drive');
  await abre('escritorio',{est:{ligado:false}});
  ok(await card()===null,'escritório não vê as cópias de segurança');

  console.log('2) Ainda não ligada');
  await abre('gestao',{est:{ligado:false,agendado:true}});t=await card();
  ok(/Cópia no Google Drive/.test(t)&&/fora deste sistema/.test(t)&&/Ligar cópia no Google Drive/.test(t),'explica e mostra "Ligar cópia no Google Drive"');
  let m=await medidas('[data-a=driveLigar]');
  ok(m&&m.h>=48&&m.fs>=16&&m.dentro,`botão grande e dentro da tela (${m&&m.h}px, letra ${m&&m.fs}px)`);
  ok(await p.evaluate(()=>{const c=[...document.querySelectorAll('.card')].find(c=>/Cópias de segurança/.test(c.querySelector('h2')?.textContent||''));return c.querySelectorAll('.mbtn:not(.neutro2)').length})===1,'continua uma ação principal no cartão (o novo botão é secundário)');
  ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'nada passa da largura de 360');
  await print('drive-ligar.png');

  console.log('3) Ligada, com a última cópia');
  await abre('gestao',{est:{ligado:true,agendado:true,conta:'gestao@exemplo.test',ultima_copia:'2026-12-09T23:07:10Z',tamanho:900000,erro:null,precisa_ligar:false}});t=await card();
  ok(/Ligada na conta gestao@exemplo\.test/.test(t)&&/Última: 09\/12\/2026 \(1 MB\)/.test(t),'mostra a conta e a última cópia ('+(t||'').match(/Ligada[^.]*\.[^Ú]*Última[^)]*\)/)+')');
  ok(/Mandar para o Drive agora/.test(t)&&!/Ligar cópia no Google Drive/.test(t),'mostra "Mandar para o Drive agora" e não o "Ligar"');
  await print('drive-ligada.png');
  await p.click('[data-a=driveAgora]');await p.waitForTimeout(40);
  ok(/Mandando…/.test(await card()),'enquanto manda: "Mandando…" (não deixa tocar duas vezes)');
  await p.click('[data-a=driveAgora]',{force:true}).catch(()=>{});await p.waitForTimeout(300);
  ok(await p.evaluate(()=>window.CHAMADAS.length===1&&window.CHAMADAS[0].modo==='copiar'),'chamou a função uma vez, para copiar');
  ok(/Cópia mandada para o Google Drive/.test(await p.evaluate(()=>document.getElementById('toast').innerText)),'avisa que mandou');

  console.log('4) Erro e "parou"');
  await abre('gestao',{est:{ligado:true,ultima_copia:'2026-12-08T23:07:10Z',tamanho:900000,erro:'o Google Drive respondeu 500.',precisa_ligar:false}});t=await card();
  ok(/A última tentativa não deu certo: o Google Drive respondeu 500\./.test(t),'erro da última tentativa aparece em vermelho');
  await print('drive-erro.png');
  await abre('gestao',{est:{ligado:true,precisa_ligar:true,erro:'O Google não aceita mais a permissão.'}});t=await card();
  ok(/A cópia no Google Drive parou/.test(t)&&/Ligar de novo no Google Drive/.test(t)&&!/Mandar para o Drive agora/.test(t),'permissão perdida: "parou" e "Ligar de novo no Google Drive"');
  await print('drive-parou.png');
  await abre('gestao',{est:{ligado:false},falha:'faltam os segredos GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET na função'});
  await p.click('[data-a=driveLigar]');await p.waitForTimeout(300);
  ok(/Não deu para ligar: faltam os segredos/.test(await p.evaluate(()=>document.getElementById('toast').innerText))&&p.url().startsWith('https://app.martins.test/'),'sem os segredos no Supabase: avisa e fica no app');

  console.log('5) Restaurar de um arquivo .json.gz (o que vem do Drive)');
  const rs=await p.evaluate(async()=>{const txt=JSON.stringify({pedidos:[{id:'a'}],produtos:[],nota:'ção'});
    const gz=new Uint8Array(await new Response(new Blob([txt]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    const a=await lerCopia(new File([gz],'copia-app-2026-12-10.json.gz'));const b2=await lerCopia(new File([txt],'copia.json'));
    return [a===txt,b2===txt,document.getElementById('fSeg').accept]});
  ok(rs[0]&&rs[1],'abre a cópia comprimida e a cópia comum, com acento');
  ok(/\.gz/.test(rs[2])&&/\.json/.test(rs[2]),'o botão de restaurar aceita .json e .json.gz ('+rs[2]+')');

  console.log('6) Ligar: vai para o Google e volta para o app');
  await abre('gestao',{est:{ligado:false}});
  await p.click('[data-a=driveLigar]');await p.waitForURL(/accounts\.test/,{timeout:3000}).catch(()=>{});
  ok(p.url().startsWith('https://accounts.test/o'),'abre a tela do Google');
  await p.goto('https://app.martins.test/#drive=ok');await p.waitForTimeout(1500);
  await abre('gestao',{est:{ligado:true,ultima_copia:null},tela:'hoje'});
  const v=await p.evaluate(()=>({tela:ui.tela,cad:ui.cad,hash:location.hash,toast:document.getElementById('toast').innerText}));
  ok(v.tela==='cadastros'&&v.cad==='ajustes','volta direto em Cadastros › Ajustes');
  ok(/a cópia no Google Drive está ligada/.test(v.toast)&&v.hash==='','avisa que ligou e limpa o endereço ('+v.toast+')');
  await p.evaluate(()=>{ui.tela='hoje';render()});await p.waitForTimeout(60);
  ok(await p.evaluate(()=>ui.tela)==='hoje','o aviso vale uma vez só (depois a pessoa navega normal)');

  ok(!er.length,'sem erros de JavaScript'+(er.length?': '+er.join(' | '):''));
  await b.close();console.log(falhas?`\n${falhas} FALHA(S)`:'\nTudo certo.');process.exit(falhas?1:0)})();
