// Função "copia-drive" do Supabase: cópias do app no Google Drive (núcleo em nucleo.js).
// Quem pode chamar:
//   POST com x-agendador (segredo do Vault 'copia_drive_cron', migração 023): cópia do dia;
//   POST da gestão logada no app: { modo: 'conectar', volta } ou { modo: 'copiar' };
//   GET do Google (?code&state ou ?error&state): volta da tela de permissão; redireciona para o app.
// Publicar com verify_jwt desligado: a conferência é feita aqui.
// Segredos da função (painel do Supabase › Edge Functions › Secrets): GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET.
import { conectar, voltar, copiar, Falha } from './nucleo.js';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const resp = (status: number, o: unknown) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const env = Deno.env.toObject();

async function rpc(nome: string, args: unknown, token: string, chave: string) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${nome}`, { method: 'POST', headers: { apikey: chave, ...(token.startsWith('eyJ') ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  return r.ok ? r.json() : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const u = new URL(req.url);
  if (req.method === 'GET') {
    if (!u.searchParams.get('state')) return new Response('copia-drive', { status: 200 });
    const r = await voltar({ env, f: fetch, code: u.searchParams.get('code'), state: u.searchParams.get('state'), error: u.searchParams.get('error') });
    // O Supabase mostra HTML como texto puro; por isso a volta é um redirecionamento para o próprio app.
    if (r.ir) return new Response(null, { status: 302, headers: { Location: r.ir } });
    return new Response(r.erro, { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  if (req.method !== 'POST') return resp(405, { erro: 'use POST' });
  let corpo: { modo?: string; volta?: string } = {};
  try { corpo = await req.json(); } catch { /* sem corpo */ }
  try {
    const agendador = req.headers.get('x-agendador');
    if (agendador) {
      if (!(await rpc('copia_confere', { segredo: agendador }, env.SUPABASE_SERVICE_ROLE_KEY, env.SUPABASE_SERVICE_ROLE_KEY))) return resp(401, { erro: 'agendador não reconhecido' });
      return resp(200, await copiar({ env, f: fetch }));
    }
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token || !(await rpc('eh_gestao', {}, token, env.SUPABASE_ANON_KEY))) return resp(403, { erro: 'só a gestão mexe nas cópias do Google Drive' });
    if (corpo.modo === 'conectar') return resp(200, await conectar({ env, f: fetch, volta: String(corpo.volta || '') }));
    if (corpo.modo === 'copiar') return resp(200, await copiar({ env, f: fetch, forca: true }));
    return resp(400, { erro: 'modo desconhecido' });
  } catch (e) {
    console.error(e);
    return resp(502, { erro: e instanceof Falha ? e.message : 'falha na cópia do Google Drive' });
  }
});
