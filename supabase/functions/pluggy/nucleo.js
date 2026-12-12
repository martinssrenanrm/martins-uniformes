// Núcleo da função "pluggy" do Supabase (migração 036): o extrato do banco chega sozinho pelo Pluggy (Open Finance).
// Só LÊ o banco (pelo Pluggy). Roda igual no Supabase (Deno) e nos testes (Node): recebe o fetch, o ambiente e o rpc
// (chamada às funções fin2_* do banco, com o login de quem tocou no botão ou com a chave do servidor, à noite).
//
// Modos:
//   token    abre a janela do Pluggy no app (connect token; com item_id, para religar uma ligação que pediu senha de novo);
//   salvar   depois que a pessoa ligou o banco na janela: grava a ligação e as contas que o banco mostrou;
//   buscar   o botão "Buscar extrato agora" e a noite: traz as linhas novas de cada conta escolhida e grava como o OFX;
//   desligar apaga a ligação no Pluggy (o banco para de mandar) e marca desligada no app. O que já veio fica.
// Segredos (painel do Supabase › Edge Functions › Secrets): PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET.
// A chave secreta nunca vai para o navegador: o app só recebe o connect token, que vale 30 minutos.

export class Falha extends Error {}
const API = (env) => String(env.PLUGGY_API || 'https://api.pluggy.ai').replace(/\/+$/, '');
const DIA = 864e5;

// data da linha no horário de Brasília (o Pluggy manda data e hora; meia-noite em UTC é "só a data")
export function dataBR(d) {
  const s = String(d || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s) || /^\d{4}-\d{2}-\d{2}T00:00:00(\.0+)?Z$/.test(s)) return s.slice(0, 10);
  const t = new Date(s);
  if (isNaN(t)) return null;
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(t);
}
const dia = (ms) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date(ms));

// uma transação do Pluggy → linha do extrato (o mesmo formato do OFX). Saída do banco é negativa.
export function linha(t) {
  const v = Math.abs(Number(t && t.amount));
  if (!v || !isFinite(v)) return null;
  if (t.status === 'PENDING') return null; // ainda pode mudar no banco: entra quando for lançada de vez
  const data = dataBR(t.date);
  if (!data) return null;
  const sinal = t.type === 'DEBIT' ? -1 : t.type === 'CREDIT' ? 1 : Math.sign(Number(t.amount)) || 1;
  const pd = t.paymentData || {}, outro = (sinal < 0 ? pd.receiver : pd.payer) || {};
  const nome = String(outro.name || (t.merchant && (t.merchant.name || t.merchant.businessName)) || '').trim();
  let desc = String(t.description || t.descriptionRaw || '').trim();
  if (nome && !desc.toUpperCase().includes(nome.toUpperCase())) desc = desc ? `${desc} · ${nome}` : nome;
  const docu = outro.documentNumber && outro.documentNumber.value;
  return { fitid: 'pluggy:' + t.id, data, valor: Math.round(sinal * v * 100) / 100, descricao: desc.slice(0, 300) || null, doc: docu ? String(docu) : null };
}

function pluggy({ env, fetch }) {
  let chave = null;
  async function pede(metodo, rota, corpo) {
    if (!env.PLUGGY_CLIENT_ID || !env.PLUGGY_CLIENT_SECRET) throw new Falha('Falta a chave do Pluggy no Supabase (PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET).');
    if (!chave) {
      const r = await fetch(API(env) + '/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: env.PLUGGY_CLIENT_ID, clientSecret: env.PLUGGY_CLIENT_SECRET }) });
      if (!r.ok) throw new Falha(r.status === 401 || r.status === 403 ? 'O Pluggy recusou a chave: confira PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET no Supabase.' : `O Pluggy não respondeu (erro ${r.status}). Tente de novo mais tarde.`);
      chave = (await r.json()).apiKey;
      if (!chave) throw new Falha('O Pluggy não devolveu a chave de acesso.');
    }
    const r = await fetch(API(env) + '/' + rota, { method: metodo, headers: { 'X-API-KEY': chave, ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined });
    if (r.status === 404) return null;
    if (!r.ok) {
      let m = '';
      try { m = (await r.json()).message || ''; } catch { /* sem corpo */ }
      throw new Falha(`O Pluggy respondeu com erro ${r.status}${m ? ': ' + m : ''}.`);
    }
    if (r.status === 204) return null;
    const t = await r.text();
    return t ? JSON.parse(t) : null;
  }
  return pede;
}

const contaApp = (a) => ({ id: a.id, nome: a.marketingName || a.name || 'Conta', numero: a.number || null, subtipo: a.subtype || null, saldo: Number(a.balance) || 0 });
const itemApp = (it) => ({ item_id: it.id, conector: (it.connector && it.connector.name) || null, situacao: it.status || null,
  erro: (it.error && it.error.message) || null, banco_atualizado: it.lastUpdatedAt || null });

// grava a ligação e as contas do banco (só conta corrente e poupança: cartão de crédito ainda não)
async function salvarItem({ pede, rpc, env, itemId }) {
  const it = await pede('GET', `items/${encodeURIComponent(itemId)}`);
  if (!it) throw new Falha('O Pluggy não encontrou esta ligação. Ligue o banco de novo.');
  const contas = (await pede('GET', `accounts?itemId=${encodeURIComponent(itemId)}&type=BANK`)) || {};
  const url = env.SUPABASE_URL ? String(env.SUPABASE_URL).replace(/\/+$/, '') + '/functions/v1/pluggy' : null;
  const r = await rpc('fin2_pluggy_salvar', { p: { ...itemApp(it), url, contas: (contas.results || []).map(contaApp) } });
  return { it, salvo: r };
}

export async function executar({ modo, corpo = {}, env, fetch, rpc, agora = Date.now(), noite = false }) {
  const pede = pluggy({ env, fetch });

  if (modo === 'token') {
    const itemId = corpo.item_id ? String(corpo.item_id) : undefined;
    const r = await pede('POST', 'connect_token', { ...(itemId ? { itemId } : {}), options: { avoidDuplicates: true } });
    if (!r || !r.accessToken) throw new Falha('O Pluggy não abriu a janela de ligação.');
    return { token: r.accessToken };
  }

  if (modo === 'salvar') {
    if (!corpo.item_id) throw new Falha('Faltou a ligação do banco.');
    const { it, salvo } = await salvarItem({ pede, rpc, env, itemId: String(corpo.item_id) });
    return { ok: true, conector: (it.connector && it.connector.name) || null, contas: salvo && salvo.contas, novo: salvo && salvo.novo };
  }

  if (modo === 'desligar') {
    if (!corpo.item_id) throw new Falha('Faltou a ligação do banco.');
    await pede('DELETE', `items/${encodeURIComponent(String(corpo.item_id))}`);
    await rpc('fin2_pluggy_desligar', { p_item: String(corpo.item_id), p_motivo: String(corpo.motivo || 'Desligado no app') });
    return { ok: true };
  }

  if (modo !== 'buscar') throw new Falha('Modo desconhecido.');
  const est = await rpc('fin2_pluggy_estado', {});
  const itens = (est && est.itens) || [];
  const total = { novos: 0, repetidos: 0, automaticas: 0, contas: 0, atualizando: 0, erros: [] };
  const hoje = dia(agora);
  for (const i of itens) {
    const res = { novos: 0, repetidos: 0, automaticas: 0, contas: 0 };
    let situacao = i.situacao, erro = null, bancoAt = null;
    try {
      const { it } = await salvarItem({ pede, rpc, env, itemId: i.item_id });
      situacao = it.status; bancoAt = it.lastUpdatedAt || null;
      if (['LOGIN_ERROR', 'WAITING_USER_ACTION', 'WAITING_USER_INPUT'].includes(it.status)) {
        erro = 'O banco pediu para confirmar o acesso de novo: toque em "Ligar de novo".';
      } else {
        // o banco atualiza no Pluggy uma vez por dia; se faz mais de 20 horas, pede para atualizar agora (chega na próxima busca)
        const ult = Date.parse(it.lastUpdatedAt || '');
        if (it.status !== 'UPDATING' && (!ult || agora - ult > 20 * 3600e3)) {
          await pede('PATCH', `items/${encodeURIComponent(i.item_id)}`, {});
          res.atualizando = true; total.atualizando++;
        }
        const est2 = await rpc('fin2_pluggy_estado', {});
        const contas = (((est2 && est2.itens) || []).find((x) => x.item_id === i.item_id) || {}).contas || [];
        for (const c of contas.filter((c) => c.conta_id)) {
          const desdeMs = Math.max(Date.parse(c.desde || hoje) || agora - 30 * DIA, c.ultima_data ? Date.parse(c.ultima_data) - 7 * DIA : 0);
          const de = dia(Math.min(desdeMs + 12 * 3600e3, agora));
          const linhas = [];
          for (let pg = 1; pg <= 40; pg++) {
            const r = await pede('GET', `transactions?accountId=${encodeURIComponent(c.id)}&from=${de}&to=${hoje}&pageSize=500&page=${pg}`);
            for (const t of (r && r.results) || []) { const l = linha(t); if (l && l.data >= de) linhas.push(l); }
            if (!r || !r.totalPages || pg >= r.totalPages) break;
          }
          for (let k = 0; k < linhas.length; k += 4000) {
            const x = await rpc('fin2_pluggy_importar', { p: { id: c.id, linhas: linhas.slice(k, k + 4000) } });
            for (const n of ['novos', 'repetidos', 'automaticas']) res[n] += Number(x && x[n]) || 0;
          }
          res.contas++;
        }
      }
    } catch (e) {
      erro = e instanceof Falha ? e.message : 'Falha ao buscar o extrato.';
      if (!(e instanceof Falha)) console.error(e);
    }
    await rpc('fin2_pluggy_resultado', { p: { item_id: i.item_id, situacao, erro, banco_atualizado: bancoAt, resultado: { ...res, noite } } });
    for (const n of ['novos', 'repetidos', 'automaticas', 'contas']) total[n] += res[n];
    if (erro) total.erros.push(`${i.conector || 'Banco'}: ${erro}`);
  }
  return { ok: true, itens: itens.length, ...total };
}
