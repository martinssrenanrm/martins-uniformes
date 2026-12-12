// Função "pluggy" do Supabase: o extrato do banco chega sozinho pelo Pluggy (núcleo em nucleo.js; migração 036).
// Quem pode chamar: o agendador (cabeçalho x-agendador = segredo do Vault "pluggy_cron", só o modo buscar)
// ou quem é da gestão logado no app. Publicar com verify_jwt desligado: a conferência é feita aqui.
// Segredos da função (painel do Supabase › Edge Functions › Secrets): PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET.
// SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY o Supabase já põe sozinho.
import { executar, Falha } from './nucleo.js';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-agendador', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const resp = (status: number, o: unknown) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const env = Deno.env.toObject();

// chama uma função do banco: com o login de quem tocou (fica no histórico com o nome) ou com a chave do servidor (à noite)
function rpcCom(token: string, chave: string) {
  return async (nome: string, args: unknown) => {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${nome}`, { method: 'POST', headers: { apikey: chave, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
    const t = await r.text();
    if (!r.ok) {
      let m = '';
      try { m = JSON.parse(t).message || ''; } catch { /* sem corpo */ }
      throw new Falha(m || `O banco recusou (${r.status}).`);
    }
    return t ? JSON.parse(t) : null;
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return resp(405, { erro: 'use POST' });
  let corpo: { modo?: string; item_id?: string; motivo?: string } = {};
  try { corpo = await req.json(); } catch { /* sem corpo */ }
  const agendador = req.headers.get('x-agendador');
  let rpc;
  if (agendador) {
    const srv = rpcCom(env.SUPABASE_SERVICE_ROLE_KEY, env.SUPABASE_SERVICE_ROLE_KEY);
    if (!(await srv('fin_pluggy_cron_confere', { segredo: agendador }).catch(() => false))) return resp(401, { erro: 'agendador não reconhecido' });
    if (corpo.modo !== 'buscar') return resp(400, { erro: 'o agendador só busca' });
    rpc = srv;
  } else {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    rpc = rpcCom(token, env.SUPABASE_ANON_KEY);
    if (!token.startsWith('eyJ') || !(await rpc('eh_gestao', {}).catch(() => false))) return resp(403, { erro: 'Só a gestão liga o banco.' });
  }
  try {
    return resp(200, await executar({ modo: String(corpo.modo || ''), corpo, env, fetch, rpc, noite: !!agendador }));
  } catch (e) {
    console.error(e);
    return resp(502, { erro: e instanceof Falha ? e.message : 'Falha ao falar com o Pluggy.' });
  }
});
