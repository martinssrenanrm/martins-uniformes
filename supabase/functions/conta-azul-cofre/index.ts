// Função "conta-azul-cofre" do Supabase: guarda no banco tudo o que está no Conta Azul (núcleo em cofre.js).
// Modos: medir (só conta), carga (importação completa em pedaços), recarga (começa outra carga do zero),
// noite (o que mudou), conferir (contagens × banco), parcelas (pagamentos de cada parcela, migração 025).
// Usa o mesmo token e a mesma trava da função "conta-azul" (acesso.js), então as duas nunca se atropelam.
// Quem pode chamar: o agendador (cabeçalho x-agendador = segredo do Vault) ou quem é da gestão/escritório logado.
// Publicar com verify_jwt desligado: a conferência é feita aqui. Segredos: os mesmos da função "conta-azul".
import { medir, carregar, noite, conferir, parcelas, Falha } from './cofre.js';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-agendador', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const resp = (status: number, o: unknown) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const env = Deno.env.toObject();

async function rpc(nome: string, args: unknown, token: string, chave: string) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${nome}`, { method: 'POST', headers: { apikey: chave, ...(token.startsWith('eyJ') ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  return r.ok ? r.json() : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return resp(405, { erro: 'use POST' });
  let corpo: { modo?: string; desde?: number; refazer?: boolean } = {};
  try { corpo = await req.json(); } catch { /* sem corpo */ }
  const agendador = req.headers.get('x-agendador');
  if (agendador) {
    if (!(await rpc('ca_cron_confere', { segredo: agendador }, env.SUPABASE_SERVICE_ROLE_KEY, env.SUPABASE_SERVICE_ROLE_KEY))) return resp(401, { erro: 'agendador não reconhecido' });
  } else {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token || !(await rpc('ca_pode_buscar', {}, token, env.SUPABASE_ANON_KEY))) return resp(403, { erro: 'só a gestão e o escritório' });
  }
  const modo = corpo.modo || 'medir';
  const ano = Number(corpo.desde), anoInicial = ano >= 2010 && ano <= 2100 ? ano : 2020;
  const roda: Record<string, () => Promise<{ ocupado?: boolean }>> = {
    medir: () => medir({ env, anoInicial }),
    carga: () => carregar({ env, anoInicial, refazer: corpo.refazer === true }),
    recarga: () => carregar({ env, anoInicial, refazer: true }), // recarga completa (mensal): o agendador da carga continua até terminar
    noite: () => noite({ env }),
    conferir: () => conferir({ env }),
    parcelas: () => parcelas({ env }), // pagamentos de cada parcela (baixas), em pedaços; o agendador chama enquanto houver pendentes
  };
  if (!roda[modo]) return resp(400, { erro: 'modo desconhecido' });
  try {
    const r = await roda[modo]();
    return resp(r.ocupado ? 409 : 200, r);
  } catch (e) {
    console.error(e);
    return resp(502, { erro: e instanceof Falha ? e.message : 'falha no cofre do Conta Azul' });
  }
});
