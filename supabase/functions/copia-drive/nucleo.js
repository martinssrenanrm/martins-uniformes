// Núcleo da função "copia-drive" do Supabase: guarda as cópias do app no Google Drive de quem é da gestão.
// Testável no Node (tests/copia-drive.test.js): tudo que sai para a rede passa por `f` (fetch).
//
// Três passos:
//  conectar   (gestão, logada no app): devolve o endereço do Google para dar a permissão; guarda um "estado" de uso único.
//  voltar     (o Google redireciona para a função com ?code&state): troca o código pela permissão duradoura,
//             cria a pasta no Drive e manda a pessoa de volta para o app.
//  copiar     (agendador, todo dia; ou a gestão em "Mandar para o Drive agora"): pega a última cópia diária do app
//             (docs backup/backupp), confere, comprime (gzip) e sobe para a pasta. Uma vez por semana sobe também
//             os "dados extras" (eventos, o que veio do Conta Azul e o financeiro próprio), em JSON Lines comprimido.
// NADA é apagado: nem no banco, nem no Drive. A permissão pedida é a menor do Drive (drive.file): o app só enxerga
// os arquivos que ele mesmo criou.
// Segredos da função (painel do Supabase › Edge Functions › Secrets): GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET.
// A permissão duradoura do Google fica em integracoes 'google-drive' (só a chave de serviço lê).

export class Falha extends Error {}
const falha = (m) => { throw new Falha(m); };

const NOME = 'google-drive';
const ESCOPO = 'https://www.googleapis.com/auth/drive.file';
const SEMANA = 7 * 864e5;

export function enderecos(env) {
  return {
    auth: env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth',
    token: env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token',
    drive: env.GOOGLE_DRIVE_API || 'https://www.googleapis.com',
    // Endereço desta função: é o que vai no "URI de redirecionamento autorizado" do Google Cloud.
    volta: `${env.SUPABASE_URL}/functions/v1/copia-drive`,
  };
}

function banco(env, f) {
  const K = env.SUPABASE_SERVICE_ROLE_KEY || falha('falta a chave de serviço do Supabase.');
  const cab = { apikey: K, ...(K.startsWith('eyJ') ? { Authorization: `Bearer ${K}` } : {}) };
  const sb = (caminho, o = {}) => f(`${env.SUPABASE_URL}/rest/v1/${caminho}`, { ...o, headers: { ...cab, 'Content-Type': 'application/json', ...(o.headers || {}) } });
  const pede = async (caminho, o = {}) => {
    const r = await sb(caminho, o);
    if (!r.ok) falha(`o banco respondeu ${r.status} em ${caminho.split('?')[0]}`);
    const t = await r.text();
    return t ? JSON.parse(t) : null;
  };
  const linha = async () => (await pede(`integracoes?nome=eq.${NOME}&select=segredo,info`))[0] || null;
  // Grava sem apagar o que já está em info (junta as chaves de cima).
  const guarda = async (atual, { segredo, info }, agora) => {
    const corpo = { info: { ...(atual?.info || {}), ...info }, atualizado: new Date(agora()).toISOString() };
    if (segredo !== undefined) corpo.segredo = segredo;
    if (atual) await pede(`integracoes?nome=eq.${NOME}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(corpo) });
    else await pede('integracoes', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ nome: NOME, segredo: segredo ?? '', ...corpo }) });
    return { segredo: segredo ?? atual?.segredo ?? '', info: corpo.info };
  };
  return { sb, pede, linha, guarda };
}

const codigos = (env) => {
  const faltam = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'].filter((k) => !env[k]);
  if (faltam.length) falha(`faltam os segredos ${faltam.join(' e ')} na função (painel do Supabase › Edge Functions › Secrets).`);
  return { id: env.GOOGLE_CLIENT_ID, segredo: env.GOOGLE_CLIENT_SECRET };
};

const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');

// 1) Gestão toca em "Ligar cópia no Google Drive".
export async function conectar({ env, f, agora = Date.now, volta = '', estado = hex(24) }) {
  const c = codigos(env);
  if (!/^https:\/\/[^\s]+$/.test(volta)) falha('endereço de volta do app inválido.');
  const G = enderecos(env);
  const B = banco(env, f);
  const atual = await B.linha();
  await B.guarda(atual, { info: { pedido: { estado, ate: new Date(agora() + 15 * 60e3).toISOString(), volta } } }, agora);
  const q = new URLSearchParams({ client_id: c.id, redirect_uri: G.volta, response_type: 'code', scope: ESCOPO, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state: estado });
  return { url: `${G.auth}?${q}` };
}

async function acessoGoogle(G, c, f, corpo) {
  const r = await f(G.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: c.id, client_secret: c.segredo, ...corpo }) });
  let j = {};
  try { j = await r.json(); } catch { /* sem corpo */ }
  if (!r.ok || !j.access_token) {
    if (j.error === 'invalid_grant') throw new Falha('PERMISSAO');
    falha(`o Google não deu acesso (${r.status}${j.error ? ' ' + j.error : ''}).`);
  }
  return j;
}

function drive(G, f, at) {
  const cab = { Authorization: `Bearer ${at}` };
  const pede = async (caminho, o = {}) => {
    const r = await f(`${G.drive}${caminho}`, { ...o, headers: { ...cab, ...(o.headers || {}) } });
    if (!r.ok) { const e = new Falha(`o Google Drive respondeu ${r.status}.`); e.status = r.status; throw e; }
    return r.json();
  };
  const novaPasta = (nome) => pede('/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nome, mimeType: 'application/vnd.google-apps.folder' }) });
  const pasta = async (id, nome) => {
    if (id) {
      try { const p = await pede(`/drive/v3/files/${encodeURIComponent(id)}?fields=id,trashed`); if (!p.trashed) return id; }
      catch (e) { if (e.status !== 404) throw e; }
    }
    return (await novaPasta(nome)).id;
  };
  // Envio em duas etapas (resumable): serve para arquivo de qualquer tamanho.
  const sobe = async ({ nome, pastaId, bytes, descricao }) => {
    const ini = await f(`${G.drive}/upload/drive/v3/files?uploadType=resumable&fields=id,name,size`, {
      method: 'POST',
      headers: { ...cab, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/gzip', 'X-Upload-Content-Length': String(bytes.byteLength) },
      body: JSON.stringify({ name: nome, parents: [pastaId], mimeType: 'application/gzip', description: descricao }),
    });
    const onde = ini.ok && ini.headers.get('location');
    if (!onde) { const e = new Falha(`o Google Drive não aceitou o envio (${ini.status}).`); e.status = ini.status; throw e; }
    const r = await f(onde, { method: 'PUT', headers: { 'Content-Type': 'application/gzip' }, body: bytes });
    if (!r.ok) falha(`o Google Drive não recebeu o arquivo (${r.status}).`);
    const j = await r.json();
    return { id: j.id, tamanho: bytes.byteLength };
  };
  const conta = async () => { try { return (await pede('/drive/v3/about?fields=user(emailAddress)')).user?.emailAddress || ''; } catch { return ''; } };
  return { pasta, sobe, conta };
}

const nomePasta = (env) => env.COPIA_PASTA || 'Cópias de segurança do app';

// 2) O Google manda a pessoa de volta com ?code&state (ou ?error). Devolve para onde redirecionar.
export async function voltar({ env, f, agora = Date.now, code, state, error }) {
  const B = banco(env, f);
  const atual = await B.linha();
  const p = atual?.info?.pedido;
  // Sem um pedido válido não há para onde voltar com segurança: só uma mensagem.
  if (!p || !state || p.estado !== state || Date.parse(p.ate) < agora()) return { erro: 'Este link de permissão venceu ou não é deste app. Volte ao app e toque em "Ligar cópia no Google Drive" de novo.' };
  const ir = (r) => `${p.volta}#drive=${r}`;
  const limpa = { pedido: null };
  if (error || !code) { await B.guarda(atual, { info: limpa }, agora); return { ir: ir('cancelado') }; }
  try {
    const c = codigos(env);
    const G = enderecos(env);
    const j = await acessoGoogle(G, c, f, { grant_type: 'authorization_code', code, redirect_uri: G.volta });
    if (!j.refresh_token) falha('o Google não mandou a permissão duradoura.');
    const D = drive(G, f, j.access_token);
    const pasta = await D.pasta(atual.info?.pasta, nomePasta(env));
    const conta = await D.conta();
    await B.guarda(atual, { segredo: j.refresh_token, info: { ...limpa, pasta, conta, ligado_em: new Date(agora()).toISOString(), precisa_ligar: false, erro: null } }, agora);
    return { ir: ir('ok') };
  } catch (e) {
    console.error(e);
    await B.guarda(atual, { info: limpa }, agora);
    return { ir: ir('erro') };
  }
}

// Comprime texto (ou pedaços de texto) em gzip.
async function gzip(partes) {
  const s = new Blob(partes).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

// Última cópia diária do app: backup/AAAA-MM-DD + backupp/AAAA-MM-DD~0..n-1 (ver backupNuvem em app.html).
async function ultimaCopiaApp(B) {
  const L = await B.pede('docs?col=eq.backup&select=path,data&order=path.desc&limit=60');
  const m = L.find((x) => /^backup\/\d{4}-\d\d-\d\d$/.test(x.path));
  if (!m) return null;
  const nome = m.path.slice(7);
  const n = +m.data?.n || 0;
  const ps = await B.pede(`docs?col=eq.backupp&path=like.${encodeURIComponent(`backupp/${nome}~*`)}&select=path,data`);
  const pedaco = new Map(ps.map((x) => [+x.path.slice(x.path.lastIndexOf('~') + 1), x.data?.d]));
  const partes = Array.from({ length: n }, (_, k) => pedaco.get(k));
  if (!n || partes.some((x) => typeof x !== 'string')) falha(`a cópia do app de ${nome} está incompleta no banco.`);
  const texto = partes.join('');
  if (m.data.tam && texto.length !== +m.data.tam) falha(`a cópia do app de ${nome} não bate com o tamanho anotado.`);
  let o;
  try { o = JSON.parse(texto); } catch { falha(`a cópia do app de ${nome} não abre.`); }
  if (!Array.isArray(o.pedidos) || !Array.isArray(o.produtos)) falha(`a cópia do app de ${nome} não tem pedidos e produtos.`);
  return { nome, texto, pedidos: o.pedidos.length };
}

// Dados extras (uma vez por semana): uma linha JSON por página de cada tabela, sem baixar tudo de uma vez.
// Tabela que não existe no banco (outro cliente, migração não aplicada) é pulada.
const FIN = ['fin_config', 'fin_contas', 'fin_categorias', 'fin_centros', 'fin_lancamentos', 'fin_parcelas', 'fin_rateio', 'fin_baixas',
  'fin_transferencias', 'fin_banco', 'fin_conc', 'fin_cobranca', 'fin_dda'];
const EXTRAS = [['eventos', 'id'], ['ca_vendas', 'id'], ['ca_registros', 'tipo,id'], ...FIN.map((t) => [t, 'id']), ['fin_dre_categoria', 'cat_id']];
async function dadosExtras(B, agora) {
  const partes = [JSON.stringify({ tipo: 'dados-extras', gerado: new Date(agora()).toISOString(), formato: 'cada linha: {"tabela":..., "linhas":[...]}' }) + '\n'];
  const contagem = {};
  for (const [tab, ordem] of EXTRAS) {
    let n = 0;
    for (let de = 0; ; de += 1000) {
      const r = await B.sb(`${tab}?select=*&order=${ordem}`, { headers: { 'Range-Unit': 'items', Range: `${de}-${de + 999}` } });
      if (!r.ok) {
        if (de === 0 && (r.status === 404 || r.status === 400)) break; // tabela não existe neste banco: pula
        falha(`o banco respondeu ${r.status} em ${tab}`);
      }
      const t = await r.text();
      const faixa = (r.headers.get('content-range') || '').match(/^(\d+)-(\d+)/);
      const k = faixa ? +faixa[2] - +faixa[1] + 1 : (t.trim() === '[]' ? 0 : JSON.parse(t).length);
      if (!k) break;
      partes.push(`{"tabela":${JSON.stringify(tab)},"linhas":${t}}\n`);
      n += k;
      if (k < 1000) break;
    }
    contagem[tab] = n;
  }
  return { partes, contagem };
}

const dia = (ms) => new Date(ms - 3 * 3600e3).toISOString().slice(0, 10); // dia de Brasília

// 3) Copiar. forca: a gestão pediu agora (sobe mesmo que a cópia do dia já tenha ido).
export async function copiar({ env, f, agora = Date.now, forca = false, extras }) {
  const B = banco(env, f);
  let atual = await B.linha();
  if (!atual?.segredo) return { desligado: true };
  const anota = async (info, segredo) => { atual = await B.guarda(atual, { info, segredo }, agora); };
  try {
    const c = codigos(env);
    const G = enderecos(env);
    const j = await acessoGoogle(G, c, f, { grant_type: 'refresh_token', refresh_token: atual.segredo });
    const D = drive(G, f, j.access_token);
    const pasta = await D.pasta(atual.info?.pasta, nomePasta(env));
    const out = { pasta };
    const app = await ultimaCopiaApp(B);
    if (!app) out.app = 'ainda não há cópia do app no banco';
    else if (app.nome === atual.info?.ultima_nome && !forca) out.app = 'a cópia de hoje já está no Drive';
    else {
      const bytes = await gzip([app.texto]);
      const r = await D.sobe({ nome: `copia-app-${app.nome}.json.gz`, pastaId: pasta, bytes, descricao: `Cópia do app de ${app.nome} (${app.pedidos} pedidos). Para restaurar: Cadastros › Ajustes › Cópias de segurança › Restaurar de um arquivo.` });
      out.app = { arquivo: `copia-app-${app.nome}.json.gz`, tamanho: r.tamanho };
      await anota({ pasta, ultima_copia: new Date(agora()).toISOString(), ultima_nome: app.nome, arquivo: out.app.arquivo, tamanho: r.tamanho, erro: null, erro_em: null, precisa_ligar: false });
    }
    const ultEx = Date.parse(atual.info?.extras_em || '') || 0;
    if (extras ?? agora() - ultEx >= SEMANA - 3600e3) {
      const ex = await dadosExtras(B, agora);
      const bytes = await gzip(ex.partes);
      const nome = `dados-extras-${dia(agora())}.jsonl.gz`;
      const r = await D.sobe({ nome, pastaId: pasta, bytes, descricao: `Eventos, dados do Conta Azul e financeiro em ${dia(agora())}: ${Object.entries(ex.contagem).map(([t, n]) => `${t} ${n}`).join(', ')}.` });
      out.extras = { arquivo: nome, tamanho: r.tamanho, contagem: ex.contagem };
      await anota({ pasta, extras_em: new Date(agora()).toISOString(), extras_arquivo: nome, extras_tamanho: r.tamanho, extras_contagem: ex.contagem, erro: null, erro_em: null });
    }
    if (pasta !== atual.info?.pasta) await anota({ pasta });
    return out;
  } catch (e) {
    const perm = e instanceof Falha && e.message === 'PERMISSAO';
    const msg = perm ? 'O Google não aceita mais a permissão. Toque em "Ligar cópia no Google Drive" de novo.' : (e instanceof Falha ? e.message : 'falha inesperada');
    try { await anota({ erro: msg, erro_em: new Date(agora()).toISOString(), ...(perm ? { precisa_ligar: true } : {}) }); } catch { /* o banco também falhou */ }
    throw new Falha(msg);
  }
}
