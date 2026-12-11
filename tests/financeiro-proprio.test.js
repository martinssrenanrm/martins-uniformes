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
    ${ca('contas_a_receber','R1',{id:'R1',total:600,pago:600,nao_pago:0,status:'ACQUITTED',descricao:'Venda 100',cliente:{id:'P1',nome:'Cliente CA'},categorias:[{id:'C1'}],data_vencimento:'2026-11-10',data_competencia:'2026-11-01'})},
    ${ca('contas_a_receber','R2',{id:'R2',total:600,pago:0,nao_pago:600,status:'PENDING',descricao:'Venda 100',cliente:{id:'P1',nome:'Cliente CA'},categorias:[{id:'C1'}],data_vencimento:'2026-12-20',data_competencia:'2026-11-01'})},
    ${ca('parcelas','R1',{id:'R1',de:'receber',status:'QUITADO',valor_total_liquido:600,data_vencimento:'2026-11-10',data_pagamento_previsto:'2026-11-10',conta_financeira:{id:'K1'},
        evento:{id:'E1',tipo:'RECEITA',data_competencia:'2026-11-01',referencia:{id:'V100',origem:'VENDA'},rateio:[{valor:1200,id_categoria:'C1',rateio_centro_custo:[{id_centro_custo:'CC1',valor:1200}]}]},
        baixas:[{id:'BX1',data_pagamento:'2026-11-12',conta_financeira:{id:'K1'},metodo_pagamento:'PIX',valor_composicao:{valor_bruto:605,juros:5,multa:0,desconto:0,taxa:2,valor_liquido:603}}]})},
    ${ca('parcelas','R2',{id:'R2',de:'receber',status:'PENDENTE',valor_total_liquido:600,data_vencimento:'2026-12-20',data_pagamento_previsto:'2026-12-22',conta_financeira:{id:'K1'},
        evento:{id:'E1',tipo:'RECEITA',data_competencia:'2026-11-01',referencia:{id:'V100',origem:'VENDA'},rateio:[{valor:1200,id_categoria:'C1',rateio_centro_custo:[{id_centro_custo:'CC1',valor:1200}]}]},baixas:[]})},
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
  ok(e1.lancamentos===2&&e1.parcelas===3&&e1.transferencias===1,'primeira vez: traz 2 lançamentos (a venda em 2 parcelas e a compra), 3 parcelas e a transferência');
  ok(JSON.stringify(c1)===JSON.stringify(c2)&&e2.lancamentos===0&&e2.parcelas===0&&e2.baixas===0&&e2.transferencias===0,'rodar de novo não duplica nem muda nada');
  const lca=await q(`select jsonb_build_object('id',id,'valor',valor,'comp',competencia,'ref',ref_origem) r from fin_lancamentos where ext_id='E1'`);
  ok(n(lca.valor)===1200&&lca.comp==='2026-11-01'&&lca.ref==='VENDA','a venda vira um lançamento de R$ 1.200 com competência de novembro e origem "venda"');
  L=await f('fin2_lancamento',lca.id);
  ok(L.parcelas.length===2&&L.parcelas[0].situacao==='quitada'&&L.parcelas[1].previsao==='2026-12-22','parcelas com situação e previsão do Conta Azul');
  ok(n(L.baixas[0].valor)===600&&n(L.baixas[0].juros)===5&&n(L.baixas[0].taxa)===2&&L.baixas[0].data==='2026-11-12','baixa: principal 600, juros 5, tarifa 2, na data do pagamento');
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
  await f('fin2_config_salvar',{fonte:'app'});
  r=await f('fin2_baixar',L.parcelas[1].id,{conta_id:A,data:'2026-12-10',valor:100});
  ok(r.parcela.situacao==='parcial','quando o app vira a fonte, o que veio do Conta Azul passa a ser editável');
  const ev=await q(`select count(*)::int r from eventos where tipo='fin.espelho'`);
  ok(ev===3,'cada espelho registra um evento de resumo');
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

module.exports={banco};
if(require.main===module)(async()=>{await banco();console.log(falhas?`\n${falhas} falha(s)`:'\nTudo certo');process.exit(falhas?1:0)})().catch(e=>{console.error(e);process.exit(1)});
