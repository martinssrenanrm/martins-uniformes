// Teste: Financeiro próprio (migração 031 e menu › Financeiro). Só gestão. Desenho e regras: docs/FINANCEIRO.md.
// Banco: despesa parcelada com baixa parcial e quitação, receita com desconto e acréscimo, transferência no total consolidado,
// competência em mês diferente do pagamento, vencido em inadimplentes, OFX importado duas vezes sem duplicar, conciliação e reversão,
// espelho do Conta Azul rodado duas vezes sem duplicar, bloqueio do que veio do Conta Azul, permissões e o histórico (eventos).
// Rodar: PGLITE=<pasta com node_modules/@electric-sql/pglite> NODE_PATH=$(npm root -g) node tests/financeiro-proprio.test.js
// PRINTS=<pasta> guarda os prints.
const fs=require('fs'),path=require('path');
const R=path.resolve(__dirname,'..');let falhas=0;const ok=(c,m)=>{console.log((c?'  ✔ ':'  ✘ ')+m);if(!c)falhas++};
const MIG=fs.readFileSync(path.join(R,'supabase/migrations/031_financeiro_proprio.sql'),'utf8');

async function banco(){
  console.log('1) Banco (migração 031)');
  let PG=null;for(const d of [process.env.PGLITE,...(process.env.NODE_PATH||'').split(path.delimiter)].filter(Boolean)){try{PG=require(require.resolve('@electric-sql/pglite',{paths:[d,path.join(d,'node_modules')]}));break}catch(e){}}
  const sem=MIG.replace(/--.*$/gm,'');
  ok(!/\btruncate\b|create\s+or\s+replace|\balter\s+table\s+public\.(?!fin_)|\bdrop\s+(function|view|index|schema|policy|trigger)\b/i.test(sem),'a 031 não apaga, não troca função existente e não mexe em tabela que já existia');
  ok([...sem.matchAll(/\bdrop\s+table\s+if\s+exists\s+([\w.]+)/gi)].every(m=>/^pg_temp\._/.test(m[1])),'o único "drop" é de tabela temporária da própria função');
  ok([...sem.matchAll(/\b(?:delete\s+from|(?<!do\s)update)\s+(?:public\.)?(\w+)/gi)].every(m=>/^fin_/.test(m[1])),'só apaga ou muda linhas das tabelas novas (fin_*)');
  ok([...sem.matchAll(/delete\s+from\s+(\w+)/gi)].every(m=>['fin_rateio','fin_categorias','fin_centros'].includes(m[1])),'apagar de verdade só: linhas de rateio refeitas, categoria e centro nunca usados');
  if(!PG){console.log('  – pulado: PGlite não instalado (defina PGLITE=<pasta> para testar o SQL)');return}
  const db=new PG.PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth;
    -- como no Supabase: função nova já nasce com EXECUTE para anon e authenticated
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select case when auth.jwt()->>'email' is null then null else '00000000-0000-0000-0000-000000000001'::uuid end $$;
    create table public.docs (path text primary key, col text generated always as (split_part(path, '/', 1)) stored, data jsonb not null, updated_at timestamptz not null default now());
    create function public.eh_gestao() returns boolean language sql stable security definer set search_path = public as $$
      select exists (select 1 from public.docs where col = 'usuarios' and data->>'perfil' = 'gestao' and lower(data->>'email') = lower(coalesce(auth.jwt()->>'email', ''))) $$;
    create table public.eventos (id uuid primary key, ts timestamptz not null, reg timestamptz, rec timestamptz not null default now(), acao uuid, tipo text not null,
      usuario text, pessoa text, dv text, tela text, ped text, lote text, ref text, de text, para text, q numeric, dur integer, retro boolean not null default false,
      dados jsonb, v smallint not null default 1, app text);
    create table public.ca_registros(tipo text not null, id text not null, dados jsonb not null, data date, alterado_em timestamptz, sincronizado timestamptz not null default now(), primary key(tipo,id));
    insert into public.docs(path, data) values ('usuarios/ug', '{"perfil":"gestao","email":"gestao@teste.local"}'), ('usuarios/ue', '{"perfil":"escritorio","email":"escritorio@teste.local"}');`);
  await db.exec(MIG);
  // a 032 (aplicada em produção depois da 031 antiga) roda de novo sem erro
  await db.exec(fs.readFileSync(path.join(__dirname,'..','supabase','migrations','032_financeiro_permissoes.sql'),'utf8'));
  await db.exec(fs.readFileSync(path.join(__dirname,'..','supabase','migrations','033_espelho_valor_bruto.sql'),'utf8'));
  let erro2='';try{await db.exec(MIG)}catch(e){erro2=e.message}
  ok(/already exists/.test(erro2),'rodar de novo para no primeiro "create function" sem mudar nada');
  const quem=async e=>db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({email:e})}', false), set_config('fin.hoje', '2026-12-10', false)`);
  await quem('gestao@teste.local');
  const q=async(s,a)=>(await db.query(s,a)).rows[0].r;
  const f=async(fn,...a)=>q(`select public.${fn}(${a.map((x,i)=>'$'+(i+1)).join(',')}) r`,a.map(x=>typeof x==='object'&&x!==null?JSON.stringify(x):x));
  const err=async(fn,...a)=>{try{await f(fn,...a);return ''}catch(e){return e.message}};
  const n=x=>Math.round(+x*100)/100;

  // Etapa 1: contas, categorias, centros
  const A=(await f('fin2_conta_salvar',{nome:'Banco Teste',tipo:'corrente',saldo_inicial:1000,saldo_inicial_data:'2026-11-01',padrao:true})).id;
  const B=(await f('fin2_conta_salvar',{nome:'Caixinha',tipo:'caixinha',saldo_inicial:0})).id;
  const B2=(await f('fin2_conta_salvar',{nome:'Outra',tipo:'poupanca',padrao:true})).id;
  let cad=await f('fin2_cadastros');
  ok(cad.contas.filter(c=>c.padrao).length===1&&cad.contas.find(c=>c.padrao).id===B2,'só uma conta padrão: marcar outra tira a anterior');
  await f('fin2_conta_salvar',{id:A,padrao:true});
  await f('fin2_conta_ativa',B2,false);
  cad=await f('fin2_cadastros');
  ok(cad.contas.find(c=>c.id===B2).ativo===false&&cad.contas.find(c=>c.id===A).padrao,'inativar conta (fica guardada)');
  ok(/inativa/.test(await err('fin2_transferir',{valor:10,conta_origem:A,conta_destino:B2})),'conta inativa não recebe lançamento novo');
  const gFixas=(await f('fin2_categoria_salvar',{tipo:'despesa',nome:'Despesas fixas'})).id;
  const cAlug=(await f('fin2_categoria_salvar',{tipo:'despesa',nome:'Aluguel',pai:gFixas})).id;
  const cTec=(await f('fin2_categoria_salvar',{tipo:'despesa',nome:'Tecidos'})).id;
  const cVen=(await f('fin2_categoria_salvar',{tipo:'receita',nome:'Vendas'})).id;
  const cSobra=(await f('fin2_categoria_salvar',{tipo:'receita',nome:'Sobra'})).id;
  ok(/dois níveis/.test(await err('fin2_categoria_salvar',{tipo:'despesa',nome:'Neta',pai:cAlug})),'categoria: no máximo dois níveis');
  ok(/mesmo tipo/.test(await err('fin2_categoria_salvar',{tipo:'receita',nome:'X',pai:gFixas})),'receita não entra em grupo de despesa');
  const ccF=(await f('fin2_centro_salvar',{nome:'Fábrica',codigo:'01'})).id;
  const ccL=(await f('fin2_centro_salvar',{nome:'Loja'})).id;

  // Etapa 2: despesa parcelada, baixa parcial e quitação
  const d1=await f('fin2_lancamento_criar',{tipo:'despesa',descricao:'Malha piquet',pessoa_nome:'Fornecedor Teste',valor:1000,competencia:'2026-11-03',
    rateio:[{categoria_id:cTec,centro_id:ccF,valor:700},{categoria_id:cAlug,centro_id:ccL,valor:300}],condicao:{modo:'parcelado',n:3,vencimento:'2026-11-05',intervalo:'30',conta_id:A}});
  let L=await f('fin2_lancamento',d1.id);
  ok(L.parcelas.map(p=>n(p.valor)).join('|')==='333.33|333.33|333.34'&&L.parcelas.map(p=>p.vencimento).join('|')==='2026-11-05|2026-12-05|2027-01-04','3 parcelas: os centavos vão na última; vencimentos a cada 30 dias');
  ok(L.rateio.length===2&&n(L.rateio.reduce((s,r)=>s+ +r.valor,0))===1000,'rateio em duas categorias e dois centros, soma = valor');
  ok(/rateio soma/.test(await err('fin2_lancamento_criar',{tipo:'despesa',descricao:'x',valor:100,rateio:[{categoria_id:cTec,valor:60}]})),'rateio que não fecha o valor: recusado');
  const p1=L.parcelas[0].id;
  let r=await f('fin2_baixar',p1,{valor:200,data:'2026-11-06',conta_id:A});
  ok(r.parcela.situacao==='parcial'&&n(r.parcela.saldo)===133.33&&r.parcela.vencida,'baixa parcial: fica "parcial", falta R$ 133,33 e continua vencida');
  ok(/maior que o que falta/.test(await err('fin2_baixar',p1,{valor:150,conta_id:A})),'não deixa pagar mais do que falta (juros e multa têm campo próprio)');
  r=await f('fin2_baixar',p1,{valor:133.33,juros:2.5,multa:6.67,data:'2026-12-02',conta_id:A});
  ok(r.parcela.situacao==='quitada'&&n(r.parcela.saldo)===0&&n(r.parcela.pago)===333.33,'quitação: saldo zero; juros e multa não entram no principal');
  ok(/já está quitada/.test(await err('fin2_baixar',p1,{conta_id:A})),'parcela quitada não recebe outra baixa');
  // agendado não é pago
  await f('fin2_parcela_editar',L.parcelas[1].id,{agendado:true});
  let P=await f('fin2_parcelas',{tipo:'despesa',de:'2026-11-01',ate:'2027-01-31'});
  const p2=P.lista.find(x=>x.id===L.parcelas[1].id);
  ok(p2.agendado&&p2.situacao==='aberta'&&n(p2.saldo)===333.33&&n(P.totais.pagos)===333.33,'agendado é só marca: continua em aberto e fora de "pagos"');
  ok(n(P.totais.vencidos)+n(P.totais.hoje)+n(P.totais.avencer)+n(P.totais.pagos)+n(P.totais.outros)===n(P.totais.total),'vencidos + hoje + a vencer + pagos = total do período');

  // receita com desconto e outra com acréscimo (despesa com tarifa)
  const rv=await f('fin2_lancamento_criar',{tipo:'receita',descricao:'Venda balcão',pessoa_nome:'Cliente A',valor:500,competencia:'2026-12-01',categoria_id:cVen,condicao:{modo:'avista',vencimento:'2026-12-01',conta_id:A}});
  let pv=(await f('fin2_lancamento',rv.id)).parcelas[0].id;
  r=await f('fin2_baixar',pv,{desconto:20,data:'2026-12-01',conta_id:A,taxa:1.5});
  ok(r.parcela.situacao==='quitada','receita com desconto: o desconto quita a parcela inteira');
  const rj=await f('fin2_lancamento_criar',{tipo:'receita',descricao:'Venda prazo',pessoa_nome:'Cliente B',valor:200,competencia:'2026-11-10',categoria_id:cVen,condicao:{modo:'avista',vencimento:'2026-11-20',conta_id:A}});
  let pj=(await f('fin2_lancamento',rj.id)).parcelas[0].id;
  await f('fin2_baixar',pj,{juros:3,multa:4,data:'2026-12-03',conta_id:A});
  let ex=await f('fin2_extrato',{de:'2026-12-01',ate:'2026-12-31',contas:[A]});
  const lv=ex.lista.filter(x=>x.realizado&&x.descricao==='Venda balcão')[0],lj=ex.lista.filter(x=>x.realizado&&x.descricao==='Venda prazo')[0];
  ok(n(lv.valor)===478.5&&n(lj.valor)===207,'no extrato: 500 − 20 de desconto − 1,50 de tarifa = 478,50; 200 + 3 de juros + 4 de multa = 207');

  // transferência: sai de uma, entra na outra, não é receita nem despesa
  const antes=await f('fin2_fluxo',{de:'2026-12-01',ate:'2026-12-31',modo:'mes'});
  const tr=await f('fin2_transferir',{valor:300,conta_origem:A,conta_destino:B,data:'2026-12-04',descricao:'Troco'});
  const depois=await f('fin2_fluxo',{de:'2026-12-01',ate:'2026-12-31',modo:'mes'});
  ok(n(depois.linhas[0].saldo)===n(antes.linhas[0].saldo)&&n(depois.totais.recebimentos)===n(antes.totais.recebimentos)&&n(depois.totais.pagamentos)===n(antes.totais.pagamentos),'transferência não muda o total consolidado nem conta como receita ou despesa');
  ok(n(depois.totais.entradas)===300&&n(depois.totais.saidas)===300,'no fluxo aparece como entrada e saída de transferência (se anulam)');
  cad=await f('fin2_cadastros');
  ok(n(cad.contas.find(c=>c.id===B).saldo)===300,'a caixinha ficou com os R$ 300');
  ok(/diferentes/.test(await err('fin2_transferir',{valor:10,conta_origem:A,conta_destino:A})),'transferência para a mesma conta: recusada');
  // saldo da conta A: 1000 inicial − 200 − 142,50 (133,33 + 9,17) + 478,50 + 207 − 300
  ok(n(cad.contas.find(c=>c.id===A).saldo)===n(1000-200-142.5+478.5+207-300),'saldo da conta = saldo inicial + o que entrou − o que saiu ± transferências');

  // competência em mês diferente do pagamento
  const cmp=await f('fin2_competencia',{de:'2026-11-01',ate:'2026-11-30'});
  ok(cmp.lista.some(x=>x.descricao==='Malha piquet'&&n(x.valor)===1000&&x.np===3)&&cmp.lista.some(x=>x.descricao==='Venda prazo'),'competência: cada lançamento uma vez, com o total e o número de parcelas, no mês em que aconteceu');
  ok(!(await f('fin2_competencia',{de:'2026-12-01',ate:'2026-12-31'})).lista.some(x=>x.descricao==='Venda prazo')&&ex.lista.some(x=>x.descricao==='Venda prazo'&&x.realizado),'a "Venda prazo" é de novembro na competência e de dezembro no extrato');

  // inadimplentes
  await f('fin2_config_salvar',{multa_pct:2,juros_mes:3});
  const ri=await f('fin2_lancamento_criar',{tipo:'receita',descricao:'Uniformes escola',pessoa_nome:'Escola Teste',valor:1000,categoria_id:cVen,condicao:{modo:'parcelado',n:2,vencimento:'2026-11-20',intervalo:'mensal',conta_id:A}});
  let I=await f('fin2_inadimplentes',{});
  const esc=I.atrasadas.find(g=>g.cliente==='Escola Teste');
  ok(esc&&esc.n===1&&n(esc.total)===500&&esc.dias===20,'vencida há 20 dias aparece em inadimplentes; a parcela que não venceu, não');
  ok(n(esc.acrescimo)===n(500*0.02+500*0.03/30*20),'valor atualizado: multa de 2% + juros de 3% ao mês pro rata (só mostra; a cobrança é da pessoa)');
  const pi=esc.parcelas[0].id;
  await f('fin2_cobranca_registrar',pi,'Liguei, paga sexta');
  I=await f('fin2_inadimplentes',{});
  ok(!I.atrasadas.some(g=>g.cliente==='Escola Teste')&&I.andamento.some(g=>g.cliente==='Escola Teste'),'contato registrado: passa para "em andamento"');
  const rn=await f('fin2_renegociar',{parcelas:[pi],n:2,vencimento:'2026-12-20',intervalo:'mensal',conta_id:A});
  L=await f('fin2_lancamento',rn.id);
  ok(n(L.lancamento.valor)===500&&L.parcelas.length===2&&L.lancamento.fora_competencia&&L.rateio[0].categoria_id===cVen,'renegociar: novo lançamento com as parcelas combinadas, mesma categoria, fora da competência (não conta duas vezes)');
  const orig=(await f('fin2_lancamento',ri.id)).parcelas.find(p=>p.id===pi);
  ok(orig.situacao==='renegociada'&&n(orig.saldo)===0,'a parcela original fica "renegociada" (sem dinheiro)');
  I=await f('fin2_inadimplentes',{});
  ok(I.resolvidas.some(p=>p.id===pi),'vai para "resolvidas"');

  // excluir e estornar
  ok(/estorne/.test(await err('fin2_lancamento_excluir',d1.id,{})),'lançamento com pagamento não se exclui sem estornar antes');
  const bx=(await f('fin2_lancamento',rj.id)).baixas[0].id;
  r=await f('fin2_baixa_estornar',bx,'lancei errado');
  ok(r.situacao==='aberta'&&n(r.saldo)===200,'estorno: a parcela volta a ficar em aberto');
  L=await f('fin2_lancamento',rj.id);
  ok(L.baixas.length===1&&L.baixas[0].estornada_em&&L.baixas[0].estorno_motivo==='lancei errado','a baixa estornada fica guardada, com motivo');
  const ex2=await f('fin2_lancamento_excluir',rj.id,{motivo:'teste'});
  ok(ex2.excluidos===1&&!(await f('fin2_competencia',{de:'2026-11-01',ate:'2026-11-30'})).lista.some(x=>x.descricao==='Venda prazo'),'excluir: some das listas (fica guardado com quem e por quê)');

  // recorrência
  const rc=await f('fin2_lancamento_criar',{tipo:'despesa',descricao:'Aluguel galpão',valor:2500,competencia:'2026-12-01',categoria_id:cAlug,condicao:{modo:'recorrente',vezes:12,periodo:'mensal',vencimento:'2026-12-10',conta_id:A}});
  ok(rc.ids.length===12,'recorrente: 12 lançamentos criados uma vez só');
  L=await f('fin2_lancamento',rc.ids[5]);
  ok(L.lancamento.competencia==='2027-05-01'&&L.parcelas[0].vencimento==='2027-05-10'&&L.recorrencia.length===12,'6ª ocorrência: competência e vencimento no 6º mês');
  await f('fin2_lancamento_editar',rc.ids[5],{descricao:'Aluguel galpão novo',proximas:true});
  const desc=await Promise.all(rc.ids.map(async id=>(await f('fin2_lancamento',id)).lancamento.descricao));
  ok(desc.slice(0,5).every(d=>d==='Aluguel galpão')&&desc.slice(5).every(d=>d==='Aluguel galpão novo'),'editar "esta e as próximas" não mexe nas anteriores');
  await f('fin2_baixar',(await f('fin2_lancamento',rc.ids[8])).parcelas[0].id,{conta_id:A,data:'2026-12-10'});
  const exr=await f('fin2_lancamento_excluir',rc.ids[7],{proximas:true});
  ok(exr.excluidos===4,'excluir "esta e as próximas": as já pagas ficam (8ª a 12ª menos a paga = 4)');

  // lote
  const lt=await f('fin2_lancamento_criar',{tipo:'despesa',descricao:'Linhas',valor:90,categoria_id:cTec,condicao:{modo:'parcelado',n:3,vencimento:'2026-12-15',intervalo:'30',conta_id:A}});
  const lps=(await f('fin2_lancamento',lt.id)).parcelas.map(p=>p.id);
  let lr=await f('fin2_lote',{acao:'pagar',ids:[...lps,p1],conta_id:A,data:'2026-12-10'});
  ok(lr.feitos===3&&lr.erros.length===1&&/quitada/.test(lr.erros[0].erro),'pagar em lote: faz o que pode e diz o que não fez');

  // Etapa 4: OFX importado duas vezes, conciliação e reversão
  const de=await f('fin2_lancamento_criar',{tipo:'despesa',descricao:'Energia',valor:180.4,categoria_id:cAlug,condicao:{modo:'avista',vencimento:'2026-12-08',conta_id:A}});
  const dp=await f('fin2_lancamento_criar',{tipo:'despesa',descricao:'Frete',valor:55,categoria_id:cTec,condicao:{modo:'avista',vencimento:'2026-12-06',conta_id:A}});
  const linhas=[{fitid:'F1',data:'2026-12-08',valor:-180.4,descricao:'PAG CONTA LUZ'},{fitid:'F2',data:'2026-12-04',valor:-300,descricao:'TRANSF CAIXINHA'},
    {fitid:'F3',data:'2026-12-09',valor:-55,descricao:'PIX FRETE'},{fitid:'F4',data:'2026-12-09',valor:89.9,descricao:'PIX RECEBIDO'}];
  let o1=await f('fin2_ofx_importar',{conta_id:A,arquivo:'extrato.ofx',linhas});
  let o2=await f('fin2_ofx_importar',{conta_id:A,arquivo:'extrato.ofx',linhas});
  ok(o1.novos===4&&o2.novos===0&&o2.repetidos===4,'OFX importado duas vezes: a segunda não duplica nada');
  ok(o1.automaticas===1,'concilia sozinho só o que é exato (mesmo valor e data, um só candidato)');
  let bk=await f('fin2_banco',{conta_id:A,de:'2026-12-01',ate:'2026-12-31'});
  const lF1=bk.lista.find(x=>x.valor<0&&n(x.valor)===-180.4),lF2=bk.lista.find(x=>n(x.valor)===-300),lF3=bk.lista.find(x=>n(x.valor)===-55),lF4=bk.lista.find(x=>n(x.valor)===89.9);
  ok(lF1.conciliado&&lF1.automatica&&(await f('fin2_lancamento',de.id)).parcelas[0].situacao==='quitada','energia: conciliada e paga na data do banco');
  ok(lF2.sugestoes.some(s=>s.tipo==='transferencia'),'a saída de R$ 300 sugere a transferência já lançada');
  ok(lF3.sugestoes.length===1&&lF3.sugestoes[0].tipo==='parcela'&&lF3.sugestoes[0].dif===3,'o frete (3 dias depois) é sugestão, não automático');
  await f('fin2_conciliar',lF2.id,{tipo:'transferencia',id:tr.id});
  await f('fin2_conciliar',lF3.id,{tipo:'parcela',id:lF3.sugestoes[0].id});
  ok(/já está conciliada/.test(await err('fin2_conciliar',lF3.id,{tipo:'parcela',id:lF3.sugestoes[0].id})),'a mesma linha do banco não concilia duas vezes');
  ok(/conciliada com o banco/.test(await err('fin2_transferencia_excluir',tr.id,'x')),'transferência conciliada não se exclui');
  await f('fin2_conciliar',lF4.id,{tipo:'novo',lancamento:{descricao:'Venda Pix',categoria_id:cSobra}});
  bk=await f('fin2_banco',{conta_id:A,de:'2026-12-01',ate:'2026-12-31'});
  ok(bk.pendentes===0,'as quatro linhas conciliadas (uma virou lançamento novo, já pago)');
  const cadA=await f('fin2_cadastros');
  const saldoAntes=n(cadA.contas.find(c=>c.id===A).saldo);
  await f('fin2_desconciliar',lF3.id,'errei');
  const fr=(await f('fin2_lancamento',dp.id));
  ok(fr.parcelas[0].situacao==='aberta'&&fr.baixas[0].estornada_em,'desfazer a conciliação estorna a baixa que ela criou (volta a ficar em aberto)');
  ok(n((await f('fin2_cadastros')).contas.find(c=>c.id===A).saldo)===n(saldoAntes+55),'e o saldo volta');
  bk=await f('fin2_banco',{conta_id:A,de:'2026-12-01',ate:'2026-12-31'});
  ok(bk.pendentes===1&&bk.lista.find(x=>x.id===lF3.id).sugestoes.length===1,'a linha volta a ficar pendente, com a mesma sugestão');
  // pagamento já informado à mão: o banco concilia com ele, não cria outro
  await f('fin2_baixar',fr.parcelas[0].id,{conta_id:A,data:'2026-12-09'});
  bk=await f('fin2_banco',{conta_id:A,de:'2026-12-01',ate:'2026-12-31'});
  const sg=bk.lista.find(x=>x.id===lF3.id).sugestoes;
  ok(sg.length===1&&sg[0].tipo==='baixa','com o pagamento informado à mão, a sugestão é ligar a ele (não pagar de novo)');
  await f('fin2_conciliar',lF3.id,{tipo:'baixa',id:sg[0].id});
  ok((await f('fin2_lancamento',dp.id)).baixas.filter(b=>!b.estornada_em).length===1,'um só pagamento ativo para o frete');
  const o3=await f('fin2_ofx_importar',{conta_id:A,arquivo:'outro.ofx',linhas:[{fitid:'G1',data:'2026-12-10',valor:-90,descricao:'Pag'},{fitid:'G1',data:'2026-12-10',valor:-90,descricao:'Pag'}]});
  ok(o3.novos===1&&o3.repetidos===1,'FITID repetido dentro do mesmo arquivo: entra uma vez');

  // fluxo por dia e extrato com previsto
  const fx=await f('fin2_fluxo',{de:'2026-12-01',ate:'2026-12-31',modo:'dia'});
  ok(fx.linhas.length===31&&n(fx.linhas[30].saldo_previsto)!==n(fx.linhas[30].saldo),'fluxo por dia: realizado e previsto');
  const exf=await f('fin2_extrato',{de:'2026-12-01',ate:'2026-12-31'});
  ok(exf.lista.some(x=>!x.realizado&&x.vencido)&&exf.lista.some(x=>!x.realizado&&!x.vencido),'extrato: em aberto vencido fica marcado e fora do saldo; a vencer entra no previsto');

  // histórico
  const H=await f('fin2_historico',{de:'2026-12-01',ate:'2026-12-31'});
  const tipos=new Set(H.map(e=>e.tipo));
  ok(['fin.conta.criada','fin.lancamento.criado','fin.baixa','fin.baixa.estornada','fin.transferencia.criada','fin.ofx.importado','fin.conciliada','fin.conciliacao.desfeita','fin.renegociada','fin.config.alterada'].every(t=>tipos.has(t)),'cada operação vira evento no histórico ('+tipos.size+' tipos)');
  ok(H.every(e=>e.usuario==='ug'),'com quem fez');
  ok(/apagar|eventos/.test('eventos')&&(await q(`select count(*)::int r from pg_policies where tablename like 'fin_%'`))===0,'tabelas fin_* sem acesso direto: só pelas funções');

  // categoria usada não se apaga
  ok(/já foi usada/.test(await err('fin2_categoria_apagar',cTec)),'categoria usada: só inativa');
  const cNova=(await f('fin2_categoria_salvar',{tipo:'despesa',nome:'Nunca usada'})).id;
  await f('fin2_categoria_apagar',cNova);
  ok(!(await f('fin2_cadastros')).categorias.some(c=>c.id===cNova),'categoria nunca usada: apaga');
  ok(/já foi usado/.test(await err('fin2_centro_apagar',ccF)),'centro usado: só inativa');

  // permissões
  await quem('escritorio@teste.local');
  ok((await f('fin2_cadastros'))===null&&(await f('fin2_parcelas',{tipo:'despesa',de:'2026-12-01',ate:'2026-12-31'}))===null,'quem não é da gestão não lê (vem vazio)');
  ok(/gestão/.test(await err('fin2_transferir',{valor:1,conta_origem:A,conta_destino:B}))&&/gestão/.test(await err('fin2_baixar',pj,{})),'nem grava');
  const gr=await db.query(`select p.proname, has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and (p.proname like 'fin2\\_%' or p.proname like 'fin\\_%')`);
  ok(gr.rows.length>30&&gr.rows.every(x=>!x.a)&&gr.rows.filter(x=>/^fin2_/.test(x.proname)).every(x=>x.u)&&gr.rows.filter(x=>!/^fin2_/.test(x.proname)).every(x=>!x.u),'sem login não chama nada; logado chama só as fin2_ (que conferem a gestão)');
  await quem('gestao@teste.local');

  // Espelho do Conta Azul
  const J=o=>JSON.stringify(o).replace(/'/g,"''");
  const ca=(t,id,d)=>`('${t}','${id}','${J(d)}'::jsonb)`;
  await db.exec(`insert into public.ca_registros(tipo,id,dados) values
    ${ca('contas_financeiras','K1',{id:'K1',nome:'Banco CA',tipo:'CONTA_CORRENTE',ativo:true,conta_padrao:true})},
    ${ca('contas_financeiras','K2',{id:'K2',nome:'Cartão CA',tipo:'CARTAO_CREDITO',ativo:true})},
    ${ca('categorias','G1',{id:'G1',nome:'Receitas de vendas',tipo:'RECEITA',categoria_pai:null})},
    ${ca('categorias','C1',{id:'C1',nome:'Venda de produtos',tipo:'RECEITA',categoria_pai:'G1'})},
    ${ca('categorias','C2',{id:'C2',nome:'Compras',tipo:'DESPESA',categoria_pai:null})},
    ${ca('centros_de_custo','CC1',{id:'CC1',nome:'Loja CA',ativo:true})},
    ${ca('contas_a_receber','R1',{id:'R1',total:603,pago:603,nao_pago:0,status:'ACQUITTED',descricao:'Venda 100',cliente:{id:'P1',nome:'Cliente CA'},categorias:[{id:'C1'}],data_vencimento:'2026-11-10',data_competencia:'2026-11-01'})},
    ${ca('contas_a_receber','R2',{id:'R2',total:600,pago:0,nao_pago:600,status:'PENDING',descricao:'Venda 100',cliente:{id:'P1',nome:'Cliente CA'},categorias:[{id:'C1'}],data_vencimento:'2026-12-20',data_competencia:'2026-11-01'})},
    ${ca('parcelas','R1',{id:'R1',de:'receber',status:'QUITADO',valor_total_liquido:600,valor_composicao:{valor_bruto:600,juros:0,multa:0,desconto:0,taxa:0,valor_liquido:600},data_vencimento:'2026-11-10',data_pagamento_previsto:'2026-11-10',conta_financeira:{id:'K1'},
        evento:{id:'E1',tipo:'RECEITA',data_competencia:'2026-11-01',referencia:{id:'V100',origem:'VENDA'},rateio:[{valor:1200,id_categoria:'C1',rateio_centro_custo:[{id_centro_custo:'CC1',valor:1200}]}]},
        baixas:[{id:'BX1',data_pagamento:'2026-11-12',conta_financeira:{id:'K1'},metodo_pagamento:'PIX',valor_composicao:{valor_bruto:600,juros:5,multa:0,desconto:0,taxa:2,valor_liquido:603}}]})},
    ${ca('parcelas','R2',{id:'R2',de:'receber',status:'PENDENTE',valor_total_liquido:600,data_vencimento:'2026-12-20',data_pagamento_previsto:'2026-12-22',conta_financeira:{id:'K1'},
        evento:{id:'E1',tipo:'RECEITA',data_competencia:'2026-11-01',referencia:{id:'V100',origem:'VENDA'},rateio:[{valor:1200,id_categoria:'C1',rateio_centro_custo:[{id_centro_custo:'CC1',valor:1200}]}]},baixas:[]})},
    ${ca('contas_a_receber','R3',{id:'R3',total:100,pago:0,nao_pago:0,status:'LOST',descricao:'Venda perdida',cliente:{id:'P2',nome:'Cliente Perdido'},categorias:[{id:'C1'}],data_vencimento:'2026-10-05',data_competencia:'2026-10-01'})},
    ${ca('contas_a_pagar','D1',{id:'D1',total:80,pago:80,nao_pago:0,status:'ACQUITTED',descricao:'Compra 7',fornecedor:{id:'F1',nome:'Fornecedor CA'},categorias:[{id:'C2'}],data_vencimento:'2026-12-01',data_competencia:'2026-12-01',data_alteracao:'2026-12-02T10:00:00Z'})},
    ${ca('transferencias','T1',{id:'T1',data:'2026-12-03',valor:50,descricao:'Pagar fatura',origem:{conta_financeira:{id:'K1'}},destino:{conta_financeira:{id:'K2'}}})};`);
  ok((await f('fin2_espelho_ca')).pulado,'com a fonte no app, o espelho do Conta Azul não roda');
  await f('fin2_config_salvar',{fonte:'conta_azul'});
  const e1=await f('fin2_espelho_ca');
  const cont=async()=>q(`select jsonb_build_object('c',(select count(*) from fin_contas),'l',(select count(*) from fin_lancamentos),'p',(select count(*) from fin_parcelas),
     'b',(select count(*) from fin_baixas),'r',(select count(*) from fin_rateio),'t',(select count(*) from fin_transferencias),'k',(select count(*) from fin_categorias)) r`);
  const c1=await cont();
  const e2=await f('fin2_espelho_ca');
  const c2=await cont();
  ok(e1.lancamentos===3&&e1.parcelas===4&&e1.transferencias===1,'primeira vez: traz 3 lançamentos (a venda em 2 parcelas, a venda perdida e a compra), 4 parcelas e a transferência');
  ok(e2.rateios===0,'rodar de novo não refaz o rateio');
  ok(JSON.stringify(c1)===JSON.stringify(c2)&&e2.lancamentos===0&&e2.parcelas===0&&e2.baixas===0&&e2.transferencias===0,'rodar de novo não duplica nem muda nada');
  const lca=await q(`select jsonb_build_object('id',id,'valor',valor,'comp',competencia,'ref',ref_origem) r from fin_lancamentos where ext_id='E1'`);
  ok(n(lca.valor)===1200&&lca.comp==='2026-11-01'&&lca.ref==='VENDA','a venda vira um lançamento de R$ 1.200 com competência de novembro e origem "venda"');
  L=await f('fin2_lancamento',lca.id);
  ok(L.parcelas.length===2&&L.parcelas[0].situacao==='quitada'&&L.parcelas[1].previsao==='2026-12-22','parcelas com situação e previsão do Conta Azul');
  ok(n(L.baixas[0].valor)===600&&n(L.baixas[0].juros)===5&&n(L.baixas[0].taxa)===2&&L.baixas[0].data==='2026-11-12','baixa: principal 600, juros 5, tarifa 2, na data do pagamento');
  ok(n(L.parcelas[0].valor)===600&&L.parcelas[0].situacao==='quitada','parcela paga com juros: vale os 600 originais (o total da lista, 603, já vinha com juros e sem a tarifa) e fica quitada, sem juros contado duas vezes');
  const per=await q(`select jsonb_build_object('sit',situacao,'perdido',perdido,'venc',vencida) r from fin_parcelas_v where ext_id='R3'`);
  ok(per.sit==='perda'&&n(per.perdido)===100&&!per.venc,'conta perdida no Conta Azul, ainda sem o detalhe: entra como perda (fora dos inadimplentes)');
  ok(L.rateio.length===1&&L.rateio[0].categoria==='Venda de produtos'&&L.rateio[0].centro==='Loja CA','categoria e centro de custo do Conta Azul');
  const dca=await q(`select (select jsonb_agg(jsonb_build_object('ext',b.ext_id,'v',b.valor,'d',b.data)) from fin_baixas b join fin_parcelas p on p.id=b.parcela_id where p.ext_id='D1') r`);
  ok(dca.length===1&&dca[0].ext==='lista:D1'&&dca[0].d==='2026-12-02','compra paga sem o detalhe: baixa provisória com data aproximada');
  ok(/Conta Azul/.test(await err('fin2_baixar',L.parcelas[1].id,{conta_id:A}))&&/Conta Azul/.test(await err('fin2_lancamento_editar',lca.id,{descricao:'x'})),'enquanto o Conta Azul é a fonte, o que veio de lá não muda no app');
  const kca=await q(`select id r from fin_contas where ext_id='K1'`);
  await f('fin2_conta_salvar',{id:kca,saldo_inicial:5000,nome:'Mudei'});
  cad=await f('fin2_cadastros');
  ok(n(cad.contas.find(c=>c.id===kca).saldo_inicial)===5000&&cad.contas.find(c=>c.id===kca).nome==='Banco CA','conta do Conta Azul: o saldo inicial é do app; o nome vem de lá');
  // o detalhe da compra chega e uma venda some
  await db.exec(`insert into public.ca_registros(tipo,id,dados) values ${ca('parcelas','D1',{id:'D1',de:'pagar',status:'QUITADO',valor_total_liquido:80,data_vencimento:'2026-12-01',evento:{id:'E2',tipo:'DESPESA',data_competencia:'2026-12-01',rateio:[{valor:80,id_categoria:'C2'}]},
     baixas:[{id:'BX2',data_pagamento:'2026-12-01',conta_financeira:{id:'K1'},valor_composicao:{valor_bruto:80}}]})};
     update public.ca_registros set dados = jsonb_set(dados,'{total}','650') where tipo='contas_a_receber' and id='R2';`);
  const e3=await f('fin2_espelho_ca');
  const dca2=await q(`select jsonb_agg(jsonb_build_object('ext',b.ext_id,'est',b.estornada_em is not null) order by b.ext_id) r from fin_baixas b join fin_parcelas p on p.id=b.parcela_id where p.ext_id='D1'`);
  ok(dca2.length===2&&dca2.find(x=>x.ext==='BX2'&&!x.est)&&dca2.find(x=>x.ext==='lista:D1'&&x.est),'chegou o detalhe: a baixa real entra e a provisória fica estornada (nada soma duas vezes)');
  ok(n(await q(`select valor r from fin_lancamentos where ext_id='E1'`))===1250&&e3.lancamentos>=1,'valor mudado no Conta Azul: atualiza o lançamento');
  ok(n(await q(`select sum(valor) r from fin_rateio where lancamento_id=(select id from fin_lancamentos where ext_id='E1')`))===1250,'e o rateio acompanha o valor');
  const e4=await f('fin2_espelho_ca');
  ok(e4.rateios===0&&e4.lancamentos===0&&e4.baixas===0,'rateio do Conta Azul (1.200) diferente do valor do lançamento (1.250): rodar de novo não refaz o rateio');
  await db.exec(`update public.ca_registros set dados = dados || '{"status":"PENDING","nao_pago":100}'::jsonb where tipo='contas_a_receber' and id='R3'`);
  await f('fin2_espelho_ca');
  ok((await q(`select situacao r from fin_parcelas_v where ext_id='R3'`))==='aberta','perda desfeita no Conta Azul: a perda provisória é estornada e a conta volta a ficar em aberto');
  await f('fin2_config_salvar',{fonte:'app'});
  r=await f('fin2_baixar',L.parcelas[1].id,{conta_id:A,data:'2026-12-10',valor:100});
  ok(r.parcela.situacao==='parcial','quando o app vira a fonte, o que veio do Conta Azul passa a ser editável');
  const ev=await q(`select count(*)::int r from eventos where tipo='fin.espelho'`);
  ok(ev===5,'cada espelho registra um evento de resumo');
  await db.exec(`select set_config('fin.limite_mb', '1', false)`);
  await f('fin2_config_salvar',{fonte:'conta_azul'});
  const nAntes=await cont();
  ok(/limite/.test((await f('fin2_espelho_ca')).pulado||'')&&JSON.stringify(await cont())===JSON.stringify(nAntes),'banco perto do limite do plano grátis: o espelho não grava nada');
  ok(/limite/.test(await err('fin2_ofx_importar',{conta_id:A,linhas:[{fitid:'Z',data:'2026-12-10',valor:1}]})),'e o extrato não é importado');
  await db.exec(`select set_config('fin.limite_mb', '', false)`);
  const tam=await q(`select sum(pg_total_relation_size(c.oid))::bigint r from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relname like 'fin\\_%'`);
  console.log('    (tabelas fin_* neste teste: '+Math.round(tam/1024)+' kB)');
  await db.close();
}


async function novoBanco(PG){const db=new PG.PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select case when auth.jwt()->>'email' is null then null else '00000000-0000-0000-0000-000000000001'::uuid end $$;
    create table public.docs (path text primary key, col text generated always as (split_part(path, '/', 1)) stored, data jsonb not null);
    create function public.eh_gestao() returns boolean language sql stable security definer set search_path = public as $$
      select exists (select 1 from public.docs where col = 'usuarios' and data->>'perfil' = 'gestao' and lower(data->>'email') = lower(coalesce(auth.jwt()->>'email', ''))) $$;
    create table public.eventos (id uuid primary key, ts timestamptz not null, reg timestamptz, rec timestamptz not null default now(), acao uuid, tipo text not null,
      usuario text, pessoa text, dv text, tela text, ped text, lote text, ref text, de text, para text, q numeric, dur integer, retro boolean not null default false, dados jsonb, v smallint not null default 1, app text);
    create table public.ca_registros(tipo text not null, id text not null, dados jsonb not null, data date, primary key(tipo,id));
    insert into public.docs(path, data) values ('usuarios/ug', '{"perfil":"gestao","email":"gestao@teste.local"}');`);
  await db.exec(MIG);
  await db.exec(`select set_config('request.jwt.claims', '{"email":"gestao@teste.local"}', false), set_config('fin.hoje', '2026-12-10', false)`);
  return db}

async function tela(){
  console.log('2) Telas (o app falando com o banco de teste)');
  let PG=null;for(const d of [process.env.PGLITE,...(process.env.NODE_PATH||'').split(path.delimiter)].filter(Boolean)){try{PG=require(require.resolve('@electric-sql/pglite',{paths:[d,path.join(d,'node_modules')]}));break}catch(e){}}
  if(!PG){console.log('  – pulado: PGlite não instalado');return}
  const {chromium}=require('playwright');const db=await novoBanco(PG);const PR=process.env.PRINTS;
  const b=await chromium.launch();const er=[];const app=fs.readFileSync(path.join(R,'app.html'),'utf8');
  const html=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script>window.MARTINS_SB={url:'https://teste.supabase.co',key:'anon'}</script></head><body>${app}</body></html>`;
  const RESUMO={hoje:'2026-12-10',receber:{vencido:{n:0,v:0},hoje:{n:0,v:0},mes:{n:0,v:0},depois:{n:0,v:0}},pagar:{vencido:{n:0,v:0},hoje:{n:0,v:0},mes:{n:0,v:0},depois:{n:0,v:0}}};
  const CHAM=[];
  const abrePag=async(w,h,mobile)=>{const ctx=await b.newContext({viewport:{width:w,height:h},timezoneId:'America/Sao_Paulo',isMobile:!!mobile,hasTouch:!!mobile});
    await ctx.route('https://app.martins.test/**',r=>r.fulfill({contentType:'text/html',body:html}));
    await ctx.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){}}})}'}));
    const p=await ctx.newPage();p.on('pageerror',e=>er.push(e.message));
    await p.exposeFunction('pgRpc',async(fn,args)=>{CHAM.push(fn);const ks=Object.keys(args||{});
      try{const r=await db.query(`select public.${fn}(${ks.map((k,i)=>`${k} => $${i+1}`).join(',')}) r`,ks.map(k=>{const v=args[k];return v!==null&&typeof v==='object'?JSON.stringify(v):v}));return {d:r.rows[0].r}}
      catch(e){return {erro:e.message}}});
    await p.clock.setFixedTime(new Date('2026-12-10T10:00:00-03:00'));
    await p.goto('https://app.martins.test/');await p.waitForFunction(()=>typeof seed==='function',null,{timeout:20000});await p.waitForTimeout(500);
    return p};
  const entra=async(p,perfil,o={})=>{await p.evaluate(([perfil,o,RES])=>{seed();state=normalizar(state);const u=state.usuarios.find(u=>u.perfil==='gestao');u.perfil=perfil;SESSAO={id:u.id,email:u.email};NV.pronto=true;NV.erro='';ui.inicio=null;ui.sheet=null;ui.fin=null;ui.fp=null;
      NV.db=o.claude?null:{ev:{metricas:async()=>({}),finResumo:async()=>RES,finLista:async()=>[],...(o.sem031?{}:{fin2:async(fn,args)=>{const r=await window.pgRpc(fn,args||{});if(r.erro)throw {message:r.erro};return r.d}})}};
      ui.tela='fin';render()},[perfil,o,RESUMO]);await p.waitForTimeout(400)};
  const txt=p=>p.evaluate(()=>(document.querySelector('.sheet')||document.getElementById('app')).innerText.replace(/\s+/g,' '));
  const espera=async(p,t,ms)=>{try{await p.waitForFunction(t=>{const e=document.querySelector('.sheet')||document.getElementById('app');return new RegExp(t,'i').test((e.innerText+' '+document.getElementById('toast').innerText).replace(/\s+/g,' '))},t.source||t,{timeout:ms||6000});return true}catch(e){return false}};
  const clica=async(p,sel)=>{await p.click(sel);await p.waitForTimeout(250)};
  const enche=async(p,campo,v)=>{const sel=`.sheet [data-fpi="${campo}"]`;const tag=await p.$eval(sel,e=>e.tagName);if(tag==='SELECT')await p.selectOption(sel,v);else await p.fill(sel,v);await p.dispatchEvent(sel,'change');await p.waitForTimeout(120)};
  const medidas=p=>p.evaluate(()=>{const fora=[];document.querySelectorAll('#app button:not(:disabled), .sheet button:not(:disabled), .sheet .campo, #app .campo, .fp-arq').forEach(e=>{const r=e.getBoundingClientRect();if(!r.width)return;
      const fs=parseFloat(getComputedStyle(e).fontSize);if(r.height<47.5||fs<16)fora.push((e.dataset.a||e.className)+' '+Math.round(r.height)+'px/'+fs)});
    return {fora:[...new Set(fora)].slice(0,8),larg:document.documentElement.scrollWidth<=innerWidth+1}});
  const print=async(p,nome)=>{if(PR){await p.evaluate(()=>{document.getElementById('toast').innerHTML=''});await p.screenshot({path:path.join(PR,nome)})}};

  // celular 360×640
  const p=await abrePag(360,640,true);
  await entra(p,'gestao');
  ok(await espera(p,/Resumo.*A pagar.*A receber.*Extrato.*Fluxo de caixa.*Competência.*Inadimplentes.*Contas e conciliação.*Histórico.*Cadastros/),'gestão vê as abas do financeiro, com o Resumo de antes na primeira');
  ok(/Do Conta Azul/.test(await txt(p)),'o Resumo continua o mesmo (cartões do Conta Azul)');
  // contas
  await clica(p,'[data-a=fpAba][data-v=contas]');
  ok(await espera(p,/Nenhuma conta ainda/)&&/DDA.*Não ligado/.test(await txt(p))&&/boleto.*Não ligado/i.test(await txt(p)),'Contas: vazio e mostra o que não está ligado (DDA, boleto, pagar pelo app), sem fingir');
  await clica(p,'[data-a=fpContaAbre]:not([data-v])');
  await enche(p,'nome','Banco Principal');await enche(p,'banco','Banco Teste');await enche(p,'numero','12345-6');await enche(p,'saldo_inicial','1.000,00');
  await clica(p,'[data-a=fpPadraoTog]');
  let m=await medidas(p);ok(!m.fora.length&&m.larg,'formulário de conta: alvos de 48px, letra 16px, cabe em 360'+(m.fora.length?' — '+m.fora.join(', '):''));
  await print(p,'fin-conta-nova-360.png');
  await clica(p,'[data-a=fpContaOk]');
  ok(await espera(p,/Banco Principal Padrão/),'conta criada, marcada como padrão');
  await clica(p,'[data-a=fpContaAbre]:not([data-v])');await enche(p,'nome','Caixinha');await enche(p,'tipo','caixinha');await clica(p,'[data-a=fpContaOk]');
  ok(await espera(p,/Total nas contas ativas R\$ 1\.000,00/),'total das contas: R$ 1.000,00');
  // categorias
  await clica(p,'[data-a=fpAba][data-v=cad]');await espera(p,/Nova categoria/);
  await clica(p,'[data-a=fpCatAbre][data-t=despesa]');await enche(p,'nome','Tecidos');await clica(p,'[data-a=fpCatOk]');
  ok(await espera(p,/Tecidos nunca usada/),'categoria de despesa criada');
  await clica(p,'[data-a=fpCatTipo][data-v=receita]');await clica(p,'[data-a=fpCatAbre][data-t=receita]');await enche(p,'nome','Vendas');await clica(p,'[data-a=fpCatOk]');
  await espera(p,/Vendas nunca usada/);
  await clica(p,'[data-a=fpCadVis][data-v=cc]');await clica(p,'[data-a=fpCcAbre]');await enche(p,'nome','Fábrica');await clica(p,'[data-a=fpCcOk]');
  ok(await espera(p,/Fábrica nunca usado/),'centro de custo criado');
  // nova despesa parcelada
  await clica(p,'[data-a=fpAba][data-v=pagar]');await espera(p,/Nova despesa/);
  await clica(p,'[data-a=fpNovo][data-v=despesa]');
  await enche(p,'descricao','Malha piquet');await enche(p,'pessoa_nome','Fornecedor Teste');await enche(p,'valor','900,00');await enche(p,'competencia','2026-11-20');
  await enche(p,'categoria_id',await p.$eval('.sheet [data-fpi=categoria_id] option:nth-child(2)',o=>o.value));
  await clica(p,'[data-a=fpModo][data-v=parcelado]');await enche(p,'n','3');await enche(p,'vencimento','2026-11-25');
  ok(/1ª.*2ª.*3ª/.test(await txt(p))&&await p.$eval('.sheet [data-fpparc="2|valor"]',e=>e.value)==='300,00','parcelado: mostra as 3 parcelas para conferir');
  m=await medidas(p);ok(!m.fora.length&&m.larg,'formulário de despesa: alvos de 48px, letra 16px, cabe em 360'+(m.fora.length?' — '+m.fora.join(', '):''));
  await print(p,'fin-nova-despesa-360.png');
  await clica(p,'[data-a=fpNovoOk]');
  ok(await espera(p,/Despesa lançada/,4000)||await espera(p,/Malha piquet/),'despesa salva');
  await clica(p,'[data-a=fpPerDatas]');await p.fill('[data-fpf=de]','2026-11-01');await p.dispatchEvent('[data-fpf=de]','change');await p.fill('[data-fpf=ate]','2027-01-31');await p.dispatchEvent('[data-fpf=ate]','change');
  ok(await espera(p,/3 parcelas/),'a lista mostra as 3 parcelas no período');
  let t=await txt(p);ok(/Vencidos R\$ 300,00/.test(t)&&/parcela 1 de 3/.test(t)&&/Vencida/.test(t),'a 1ª (vencida em 25/11) aparece em vencidos, em vermelho');
  m=await medidas(p);ok(!m.fora.length&&m.larg,'lista a pagar: alvos de 48px, letra 16px, cabe em 360'+(m.fora.length?' — '+m.fora.join(', '):''));
  const esq=await p.$eval('.fpx [data-a=fpNovo]',e=>Math.round(e.getBoundingClientRect().left));ok(esq<=30,'a tela usa a largura toda (sem margem da ficha impressa): '+esq+'px');
  await print(p,'fin-a-pagar-360.png');
  // pagamento parcial
  await clica(p,'.fp-p .fp-pl');await espera(p,/Parcelas/);
  await clica(p,'[data-a=fpBaixaAbre]');await espera(p,/Informar pagamento/);
  await enche(p,'valor','100,00');
  ok(/Pagamento parcial: depois dele ainda faltam R\$ 200,00/.test(await txt(p)),'pagamento parcial: mostra quanto vai faltar');
  await p.click('.sheet .fp-filtros summary');await enche(p,'juros','5,00');
  ok(/Total pago parcela \+ juros \+ multa − desconto R\$ 105,00/.test(await txt(p)),'total pago com juros separado do principal');
  m=await medidas(p);ok(!m.fora.length&&m.larg,'informar pagamento: alvos de 48px, letra 16px'+(m.fora.length?' — '+m.fora.join(', '):''));
  await print(p,'fin-informar-pagamento-360.png');
  await clica(p,'[data-a=fpBaixaOk]');
  ok(await espera(p,/Parcial, vencida/)&&/Já pago \(sem juros e multa\) R\$ 100,00 Falta R\$ 200,00/.test(await txt(p)),'volta para o lançamento: parcela parcial, falta R$ 200');
  ok(/Pago em 10\/12\/2026.*juros R\$ 5,00/.test(await txt(p)),'o pagamento aparece com os juros');
  await print(p,'fin-lancamento-360.png');
  // estornar
  await clica(p,'[data-a=fpEstornoAbre]');await enche(p,'motivo','teste de estorno');await clica(p,'[data-a=fpEstornoOk]');
  ok(await espera(p,/Estornado: teste de estorno/),'estorno fica guardado, com o motivo');
  await clica(p,'.sheet [data-a=fechar]');await p.waitForTimeout(300);
  // lote
  await p.waitForSelector('.fp-ck');const cks=await p.$$('.fp-ck');await cks[1].click();await p.waitForTimeout(120);await (await p.$$('.fp-ck'))[2].click();await p.waitForTimeout(200);
  ok(/2 escolhidas · R\$ 600,00/.test(await txt(p)),'marcar duas: barra com o total');
  await clica(p,'[data-a=fpLote][data-v=pagar]');await clica(p,'[data-a=fpLoteOk]');
  ok(await espera(p,/2 parcelas pagas/),'pagar em lote');
  ok(await espera(p,/Pagos R\$ 600,00/),'totais atualizados');
  // transferência
  await clica(p,'[data-a=fpAba][data-v=extrato]');await espera(p,/Transferência entre contas/);
  await clica(p,'[data-a=fpTransfAbre]');const op=await p.$$eval('.sheet [data-fpi=conta_destino] option',o=>o.map(x=>[x.value,x.textContent]));
  await enche(p,'conta_destino',op.find(x=>x[1]==='Caixinha')[0]);await enche(p,'valor','50');await clica(p,'[data-a=fpTransfOk]');
  ok(await espera(p,/Transferência enviada/),'extrato mostra a transferência');
  t=await txt(p);if(!/Saiu R\$ 600,00/.test(t))console.log('     ',t.slice(0,500));ok(/Saiu R\$ 600,00/.test(t)&&/Transferências[^]*R\$ 50,00/.test(t),"transferência não conta como saída (só os R$ 600 pagos) e aparece à parte");
  await print(p,'fin-extrato-360.png');
  // fluxo
  await clica(p,'[data-a=fpAba][data-v=fluxo]');ok(await espera(p,/Dezembro de 2026/)&&/Pago R\$ 600,00/.test(await txt(p)),'fluxo de caixa por mês');
  ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'a tabela do fluxo rola dentro dela, a tela não passa de 360');
  await print(p,'fin-fluxo-360.png');
  // competência
  await clica(p,'[data-a=fpAba][data-v=comp]');await clica(p,'[data-a=fpMes][data-v="-1"]');
  ok(await espera(p,/Malha piquet.*3 parcelas/),'competência: a despesa em novembro (mês em que aconteceu), uma vez, com 3 parcelas');
  // receita vencida → inadimplentes
  await clica(p,'[data-a=fpAba][data-v=receber]');await clica(p,'[data-a=fpNovo][data-v=receita]');
  await enche(p,'descricao','Uniformes');await enche(p,'pessoa_nome','Escola Teste');await enche(p,'valor','400');await enche(p,'vencimento','2026-11-30');
  await enche(p,'categoria_id',await p.$eval('.sheet [data-fpi=categoria_id] option:nth-child(2)',o=>o.value));await clica(p,'[data-a=fpNovoOk]');
  await espera(p,/Receita lançada/,3000);
  await clica(p,'[data-a=fpAba][data-v=inad]');
  ok(await espera(p,/Escola Teste.*R\$ 400,00/),'a receita vencida aparece em inadimplentes');
  await p.click('.fp-inad summary');await p.waitForTimeout(200);
  m=await medidas(p);ok(!m.fora.length&&m.larg,'inadimplentes: alvos de 48px, letra 16px'+(m.fora.length?' — '+m.fora.join(', '):''));
  await print(p,'fin-inadimplentes-360.png');
  await clica(p,'[data-a=fpContato]');await enche(p,'obs','paga sexta');await clica(p,'[data-a=fpContatoOk]');
  ok(await espera(p,/Em andamento \(1\)/),'contato registrado: vai para "em andamento"');
  // OFX duas vezes
  await clica(p,'[data-a=fpAba][data-v=contas]');await espera(p,/Conciliar extrato/);
  const ofx=path.join(require('os').tmpdir(),'fp-teste.ofx');
  fs.writeFileSync(ofx,'OFXHEADER:100\nDATA:OFXSGML\nCHARSET:1252\n\n<OFX><BANKACCTFROM><BANKID>001<ACCTID>12345-6</BANKACCTFROM><BANKTRANLIST>'
    +'<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261210120000<TRNAMT>-50.00<FITID>A1<MEMO>TRANSF CAIXINHA</STMTTRN>'
    +'<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261209<TRNAMT>123.45<FITID>A2<MEMO>PIX RECEBIDO JOS\xC9</STMTTRN></BANKTRANLIST></OFX>','latin1');
  await p.setInputFiles('.fp-cc input[data-fpofx]',ofx);
  ok(await espera(p,/Extrato importado: 2 linhas novas/),'importar OFX: 2 linhas novas');
  await espera(p,/Conciliar:/);
  await p.setInputFiles('.sheet input[data-fpofx]',ofx);
  ok(await espera(p,/0 linhas novas, 2 já estavam no app/),'importar o mesmo OFX de novo: nada duplica');
  t=await txt(p);ok(/PIX RECEBIDO JOSÉ/.test(t),'acentos do arquivo do banco (padrão Windows) lidos certo');
  ok(/Transferência: .*Transferência/.test(t)||/Transferência:/.test(t),'a saída de R$ 50 sugere a transferência lançada');
  m=await medidas(p);ok(!m.fora.length&&m.larg,'conciliação: alvos de 48px, letra 16px'+(m.fora.length?' — '+m.fora.join(', '):''));
  await print(p,'fin-conciliacao-360.png');
  await clica(p,'.sheet [data-a=fpConciliar][data-t=transferencia]');
  ok(await espera(p,/Conciliado/),'conciliar com a transferência');
  await clica(p,'.sheet [data-a=fpConcNovo]');await enche(p,'descricao','Pix avulso');
  await enche(p,'categoria_id',await p.$eval('.sheet [data-fpi=categoria_id] option:nth-child(2)',o=>o.value));await clica(p,'[data-a=fpNovoOk]');
  ok(await espera(p,/Lançado e conciliado|Tudo conciliado/),'criar lançamento a partir da linha do banco');
  await clica(p,'.sheet [data-a=fpBancoVis][data-v=conc]');
  ok(/Conciliadas \(2\)/.test(await txt(p)),'as duas linhas conciliadas');
  await clica(p,'.sheet [data-a=fpDesconc]');await clica(p,'#confirma [data-a=confSim]');
  ok(await espera(p,/Conciliação desfeita/),'desfazer conciliação');
  await clica(p,'.sheet [data-a=fechar]');
  // histórico
  await clica(p,'[data-a=fpAba][data-v=hist]');
  ok(await espera(p,/Extrato do banco importado/)&&/Pagamento estornado/.test(await txt(p))&&/Transferência entre contas/.test(await txt(p)),'histórico mostra cada operação com quem fez');
  await print(p,'fin-historico-360.png');
  // configurações
  await clica(p,'[data-a=fpAba][data-v=cad]');await clica(p,'[data-a=fpCadVis][data-v=cfg]');
  ok(await espera(p,/Quem é o oficial/),'configurações: quem é o oficial, categoria padrão, multa e juros, conciliação');
  await print(p,'fin-configuracoes-360.png');
  const evs=(await db.query(`select distinct tipo from eventos order by 1`)).rows.map(x=>x.tipo);
  const cat=await p.evaluate(()=>Object.keys(EV_TIPOS));
  ok(evs.length>8&&evs.every(x=>cat.includes(x)),'todo evento gravado pelo financeiro tem nome no catálogo ('+evs.length+' tipos)');
  ok(!er.length,'sem erro na página'+(er.length?': '+er.slice(0,3).join(' | '):''));

  // computador
  const pc=await abrePag(1280,800);await entra(pc,'gestao');
  await pc.evaluate(()=>{const u=usuarioAtual();u.master=true;render()});await pc.waitForTimeout(300);
  ok(await pc.evaluate(()=>!!document.querySelector('[data-a=mmIr][data-v="fin:pagar"]')||!!mmItem('fin:pagar')),'menu master: Financeiro com Contas a pagar, a receber, extrato, fluxo, competência, inadimplentes, contas, histórico e cadastros');
  await pc.evaluate(()=>A.mmIr({v:'fin:receber'}));await pc.waitForTimeout(400);
  ok(await espera(pc,/Nova receita/),'o item do menu master abre a aba certa');
  await pc.evaluate(()=>{const f=fpF('receber');f.de='2026-11-01';f.ate='2026-12-31';render()});await espera(pc,/Escola Teste/);
  await print(pc,'fin-a-receber-computador.png');
  await pc.evaluate(()=>A.fpAba({v:'fluxo'}));await espera(pc,/Saldo previsto/);await print(pc,'fin-fluxo-computador.png');
  // permissões e modos
  await entra(pc,'escritorio');
  ok(!(await pc.evaluate(()=>!!document.querySelector('.fp-abas'))),'escritório não vê o financeiro');
  await entra(pc,'gestao',{sem031:true});
  ok(!(await pc.evaluate(()=>!!document.querySelector('.fp-abas')))&&/Do Conta Azul/.test(await txt(pc)),'sem a migração 031 no banco: o Financeiro continua como era, sem abas');
  await entra(pc,'gestao',{claude:true});
  ok(!(await pc.evaluate(()=>!!document.querySelector('.fp-abas'))),'no modo sem Supabase: sem abas');
  ok(!er.length,'sem erro na página (computador)'+(er.length?': '+er.slice(0,3).join(' | '):''));
  await b.close();await db.close()}

module.exports={banco,tela};
if(require.main===module)(async()=>{await banco();await tela();console.log(falhas?`\n${falhas} falha(s)`:'\nTudo certo');process.exit(falhas?1:0)})().catch(e=>{console.error(e);process.exit(1)});
