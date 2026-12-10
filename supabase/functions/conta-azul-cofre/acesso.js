// Acesso ao Conta Azul para a função "conta-azul-cofre" (importação de tudo do Conta Azul para o banco).
// Mesma regra da função "conta-azul" (nucleo.js), e a MESMA trava e o MESMO token (integracoes 'conta-azul'),
// para as duas nunca renovarem o token ao mesmo tempo (o refresh_token do Conta Azul muda a cada renovação e o anterior morre):
//   - uma chamada por vez (ca_trava_pega/solta, que vence sozinha);
//   - o acesso (vale ~1 hora) é reaproveitado; o token só é renovado quando o acesso vence;
//   - o token novo é gravado ANTES de qualquer outra chamada.
// Roda igual no Supabase (Deno) e nos testes (Node): recebe o fetch e o ambiente.

export class Falha extends Error {}
export const falha = (m) => { throw new Falha(m); };

export async function comAcesso({ env, f = fetch, agora = () => Date.now(), espera = (ms) => new Promise((ok) => setTimeout(ok, ms)), dono = 'cofre', segundos = 140 }, trabalho) {
  const CA = String(env.CA_API || 'https://api-v2.contaazul.com').replace(/\/+$/, '');
  const SB = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const SBK = env.SUPABASE_SERVICE_ROLE_KEY || '';
  const faltam = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'].filter((k) => !env[k]);
  if (faltam.length) falha(`faltam os segredos ${faltam.join(', ')} na função.`);
  const sbCab = { apikey: SBK, ...(SBK.startsWith('eyJ') ? { Authorization: `Bearer ${SBK}` } : {}), 'Content-Type': 'application/json' };
  const sb = async (caminho, o = {}) => {
    const r = await f(SB + caminho, { ...o, headers: { ...sbCab, ...(o.headers || {}) } });
    if (!r.ok) falha(`Supabase ${o.method || 'GET'} ${caminho.split('?')[0]} respondeu ${r.status}: ${(await r.text()).slice(0, 300)}`);
    return r;
  };
  const rpc = async (nome, args) => (await sb(`/rest/v1/rpc/${nome}`, { method: 'POST', body: JSON.stringify(args) })).json();

  let cid = env.CA_CLIENT_ID, csec = env.CA_CLIENT_SECRET;
  if (!cid || !csec) {
    const [app] = await (await sb('/rest/v1/integracoes?nome=eq.conta-azul-app&select=segredo')).json();
    try { const j = JSON.parse(app?.segredo || '{}'); cid = cid || j.client_id; csec = csec || j.client_secret; } catch { /* inválido */ }
    if (!cid || !csec) falha('faltam os códigos da aplicação do Conta Azul (CA_CLIENT_ID e CA_CLIENT_SECRET).');
  }
  const eu = `${dono}-${agora()}-${Math.random().toString(36).slice(2, 8)}`;
  if (!(await rpc('ca_trava_pega', { dono: eu, segundos }))) return { ocupado: true };
  try {
    const [integ] = await (await sb('/rest/v1/integracoes?nome=eq.conta-azul&select=segredo,info')).json();
    if (!integ) falha('o Conta Azul ainda não foi conectado.');
    let info = { ...(integ.info || {}) };
    const guardaInfo = async (extra) => { info = { ...info, ...extra }; await sb('/rest/v1/integracoes?nome=eq.conta-azul', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ info, atualizado: new Date(agora()).toISOString() }) }); };

    let acesso = info.acesso && Date.parse(info.acesso_ate || 0) > agora() + 120e3 ? info.acesso : null;
    if (!acesso) {
      const r = await f(`${CA}/oauth/token`, { method: 'POST', headers: { Authorization: 'Basic ' + btoa(`${cid}:${csec}`), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: integ.segredo }) });
      const txt = await r.text(); let j = {}; try { j = JSON.parse(txt); } catch { /* não-JSON */ }
      if (!r.ok || !j.access_token || !j.refresh_token) {
        const revogado = ['access_revoked', 'invalid_refresh_token'].includes(j.error_subtype);
        falha(`o Conta Azul recusou o token: ${r.status} ${j.error || txt.slice(0, 200)}${j.error_subtype ? ` (${j.error_subtype})` : ''}.${revogado ? ' Precisa conectar o Conta Azul de novo.' : ''}`);
      }
      acesso = j.access_token;
      const ate = new Date(agora() + (Number(j.expires_in) || 3600) * 1000).toISOString();
      info = { ...info, acesso, acesso_ate: ate };
      await sb('/rest/v1/integracoes?nome=eq.conta-azul', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ segredo: j.refresh_token, info, atualizado: new Date(agora()).toISOString() }) });
    }
    // GET no Conta Azul: tenta de novo em 429 e 5xx; devolve {ok, status, j, txt} sem lançar (a medição registra a recusa e segue)
    const caResp = async (caminho) => {
      for (let t = 1; ; t++) {
        const r = await f(CA + caminho, { headers: { Authorization: `Bearer ${acesso}` } });
        if ((r.status === 429 || r.status >= 500) && t < 4) { await espera(Math.min(10, Number(r.headers.get('retry-after')) || t * 1.5) * 1000); continue; }
        const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch { /* não-JSON */ }
        if (r.status === 401) await guardaInfo({ acesso: null, acesso_ate: null });
        return { ok: r.ok, status: r.status, j, txt, bytes: txt.length };
      }
    };
    const ca = async (caminho) => { const r = await caResp(caminho); if (!r.ok) falha(`Conta Azul GET ${caminho.split('?')[0]} respondeu ${r.status}: ${r.txt.slice(0, 300)}`); return r.j; };
    return await trabalho({ ca, caResp, sb, rpc, info, guardaInfo, agora });
  } finally {
    await rpc('ca_trava_solta', { dono: eu }).catch(() => {});
  }
}
