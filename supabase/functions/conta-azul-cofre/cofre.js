// Cofre do Conta Azul: guarda no banco (tabela ca_registros, migração 020) tudo o que está no Conta Azul.
// Modos:
//   medir    – quantos registros há de cada tipo e quanto ocupa (não grava registros; resumo em info.medicao);
//   carga    – importação completa em pedaços: cada chamada faz um pouco e guarda onde parou (info.cofre.carga);
//   noite    – traz o que mudou nos últimos dias (e as listas pequenas inteiras);
//   conferir – compara as contagens do Conta Azul com as do banco (info.cofre.conferencia).
// Vendas ficam em ca_vendas (função "conta-azul"); serviços e notas de serviço ficam de fora (a confecção só vende produto).
// Registro apagado no Conta Azul continua no banco: a conferência mostra a diferença.
import { comAcesso } from './acesso.js';
export { Falha } from './acesso.js';

// Tipos sem período obrigatório: uma chamada cada. Serviços e notas de serviço ficam de fora (a confecção só vende produto).
export const SIMPLES = [
  ['pessoas', '/v1/pessoas?pagina=1&tamanho_pagina=10'],
  ['produtos', '/v1/produtos?pagina=1&tamanho_pagina=10'],
  ['orcamentos', '/v1/orcamentos?pagina=1&tamanho_pagina=10'],
  ['vendas', '/v1/venda/busca?pagina=1&tamanho_pagina=10'],
  ['vendedores', '/v1/venda/vendedores'],
  ['categorias', '/v1/financeiro/categorias?pagina=1&tamanho_pagina=10'],
  ['categorias_dre', '/v1/financeiro/categorias-dre'],
  ['centros_de_custo', '/v1/financeiro/centros-de-custo?pagina=1&tamanho_pagina=10'],
  ['contas_financeiras', '/v1/financeiro/contas-financeiras?pagina=1&tamanho_pagina=10'],
];
// Tipos que a API só lista dentro de um período: uma chamada por ano (contas: no máximo 365 dias por chamada).
export const POR_ANO = [
  ['contas_a_receber', (de, ate) => `/v1/financeiro/contas-a-receber?pagina=1&tamanho_pagina=10&data_vencimento_de=${de}&data_vencimento_ate=${ate}`],
  ['contas_a_pagar', (de, ate) => `/v1/financeiro/contas-a-pagar?pagina=1&tamanho_pagina=10&data_vencimento_de=${de}&data_vencimento_ate=${ate}`],
  ['transferencias', (de, ate) => `/v1/financeiro/transferencias?pagina=1&tamanho_pagina=10&data_inicio=${de}&data_fim=${ate}`],
  ['contratos', (de, ate) => `/v1/contratos?pagina=1&tamanho_pagina=10&data_inicio=${de}&data_fim=${ate}`],
];

// Total de uma resposta de lista: cada parte da API devolve com um nome diferente.
export function totalDe(j) {
  if (Array.isArray(j)) return { n: j.length, itens: j, exato: false };
  if (!j || typeof j !== 'object') return { n: 0, itens: [], exato: false };
  const itens = [j.itens, j.items, j.data].find(Array.isArray) || [];
  const t = [j.totalItems, j.total_itens, j.itens_totais, j.paginacao?.total_itens, j.total].find((x) => typeof x === 'number' || (typeof x === 'string' && /^\d+$/.test(x)));
  return t != null ? { n: Number(t), itens, exato: true } : { n: itens.length, itens, exato: false };
}
const bytesPorItem = (itens) => (itens.length ? Math.round(JSON.stringify(itens).length / itens.length) : 0);
const brasil = (ms) => new Date(ms - 3 * 3600e3).toISOString().slice(0, 10);

export async function medir({ env, f = fetch, agora = () => Date.now(), espera, anoInicial = 2021, limiteMs = 110e3 }) {
  const t0 = agora();
  return comAcesso({ env, f, agora, espera, dono: 'cofre-medir' }, async ({ caResp, guardaInfo }) => {
    const tipos = {}; const erros = []; let chamadas = 0, incompleto = false;
    const pede = async (tipo, caminho) => {
      if (agora() - t0 > limiteMs) { incompleto = true; return null; }
      chamadas++;
      const r = await caResp(caminho);
      if (!r.ok) { erros.push({ tipo, status: r.status, msg: String(r.j?.error || r.j?.message || r.txt).slice(0, 160) }); return null; }
      return totalDe(r.j);
    };
    for (const [tipo, caminho] of SIMPLES) {
      const t = await pede(tipo, caminho); if (!t) continue;
      tipos[tipo] = { total: t.n, exato: t.exato, bytes_item: bytesPorItem(t.itens) };
    }
    const anoFim = Number(brasil(agora()).slice(0, 4)) + 1;
    for (const [tipo, url] of POR_ANO) {
      const porAno = {}; let total = 0, amostra = [], exato = true;
      for (let a = anoInicial; a <= anoFim; a++) {
        const t = await pede(tipo, url(`${a}-01-01`, `${a}-12-31`)); if (!t) continue;
        porAno[a] = t.n; total += t.n; exato = exato && t.exato; if (amostra.length < 10) amostra = amostra.concat(t.itens);
      }
      if (Object.keys(porAno).length) tipos[tipo] = { total, exato, bytes_item: bytesPorItem(amostra.slice(0, 10)), por_ano: porAno };
    }
    // Notas fiscais: a API só aceita 15 dias por chamada (medido em 12/2026); mede os últimos 15 dias como amostra.
    const hoje = brasil(agora()), ha14 = brasil(agora() - 14 * 86400e3);
    const nf = await pede('notas_fiscais', `/v1/notas-fiscais?pagina=1&tamanho_pagina=10&data_inicial=${ha14}&data_final=${hoje}`);
    if (nf) tipos.notas_fiscais = { total: nf.n, exato: nf.exato, bytes_item: bytesPorItem(nf.itens), amostra: `${ha14} a ${hoje}` };
    const bytes = Object.values(tipos).reduce((s, t) => s + (t.amostra ? 0 : t.total * t.bytes_item), 0);
    const medicao = { em: new Date(agora()).toISOString(), desde: anoInicial, chamadas, incompleto, mb_estimado: Math.round(bytes / 1048576 * 10) / 10, tipos, erros };
    await guardaInfo({ medicao });
    return medicao;
  });
}

// ---------- importação ----------
// Como buscar cada tipo: endereço, tamanhos de página aceitos (tenta o maior; se o Conta Azul recusar, o seguinte),
// e o período que a API exige (por ano ou de 15 em 15 dias).
export const TIPOS = {
  pessoas: { url: '/v1/pessoas', tam: [1000], alt: true },
  produtos: { url: '/v1/produtos', tam: [1000], alt: true },
  orcamentos: { url: '/v1/orcamentos', tam: [100, 50, 10], alt: true },
  categorias: { url: '/v1/financeiro/categorias', tam: [1000] },
  centros_de_custo: { url: '/v1/financeiro/centros-de-custo', tam: [1000] },
  contas_financeiras: { url: '/v1/financeiro/contas-financeiras', tam: [1000] },
  categorias_dre: { url: '/v1/financeiro/categorias-dre' },
  vendedores: { url: '/v1/venda/vendedores' },
  contas_a_receber: { url: '/v1/financeiro/contas-a-receber', tam: [500, 200, 100, 50], janela: 'ano', de: 'data_vencimento_de', ate: 'data_vencimento_ate', alt: true },
  contas_a_pagar: { url: '/v1/financeiro/contas-a-pagar', tam: [500, 200, 100, 50], janela: 'ano', de: 'data_vencimento_de', ate: 'data_vencimento_ate', alt: true },
  transferencias: { url: '/v1/financeiro/transferencias', tam: [500, 200, 100, 50], janela: 'ano', de: 'data_inicio', ate: 'data_fim' },
  contratos: { url: '/v1/contratos', tam: [50, 10], janela: 'ano', de: 'data_inicio', ate: 'data_fim' },
  notas_fiscais: { url: '/v1/notas-fiscais', tam: [100, 50, 10], janela: 15, de: 'data_inicial', ate: 'data_final', id: 'chave_acesso' },
};
const DIA = 86400e3;
const dia = (ms) => new Date(ms).toISOString().slice(0, 10);
const horaSP = (ms) => new Date(ms - 3 * 3600e3).toISOString().slice(0, 19); // ISO sem fuso, hora de São Paulo

// Fatias da carga completa: listas inteiras; por ano de anoInicial até o ano que vem; notas de 15 em 15 dias até hoje.
export function planoCarga(inicioMs, anoInicial) {
  const hoje = brasil(inicioMs), anoFim = Number(hoje.slice(0, 4)) + 1, F = [];
  for (const [tipo, T] of Object.entries(TIPOS)) {
    if (!T.janela) F.push({ tipo, q: {} });
    else if (T.janela === 'ano') for (let a = anoInicial; a <= anoFim; a++) F.push({ tipo, q: { [T.de]: `${a}-01-01`, [T.ate]: `${a}-12-31` } });
    else for (let d = Date.parse(`${anoInicial}-01-01`); dia(d) <= hoje; d += T.janela * DIA) F.push({ tipo, q: { [T.de]: dia(d), [T.ate]: dia(Math.min(d + (T.janela - 1) * DIA, Date.parse(hoje))) } });
  }
  return F;
}
// Fatias da noite: o que mudou nos últimos 3 dias (pela data de alteração, onde a API deixa), notas e transferências
// recentes por data, contratos do ano, e as listas pequenas inteiras.
export function planoNoite(agoraMs) {
  const de = horaSP(agoraMs - 3 * DIA), ate = horaSP(agoraMs + 3600e3), hoje = brasil(agoraMs), F = [];
  for (const [tipo, T] of Object.entries(TIPOS)) {
    if (T.alt) F.push({ tipo, q: { data_alteracao_de: de, data_alteracao_ate: ate } });
    else if (!T.janela) F.push({ tipo, q: {} });
    else if (tipo === 'notas_fiscais') for (const k of [1, 0]) F.push({ tipo, q: { [T.de]: brasil(agoraMs - (15 * k + 14) * DIA), [T.ate]: brasil(agoraMs - 15 * k * DIA) } });
    else if (tipo === 'transferencias') F.push({ tipo, q: { [T.de]: brasil(agoraMs - 60 * DIA), [T.ate]: brasil(agoraMs + 30 * DIA) } });
    else F.push({ tipo, q: { [T.de]: `${hoje.slice(0, 4)}-01-01`, [T.ate]: `${hoje.slice(0, 4)}-12-31` } });
  }
  return F;
}

const dataDe = (x) => { for (const k of ['data_vencimento', 'data_emissao', 'data_orcamento', 'data_inicio', 'data']) { const v = String(x?.[k] ?? ''); if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10); } return null; };
const alteradoDe = (x) => { const v = x?.data_alteracao ?? x?.ultima_atualizacao; if (!v || !Date.parse(v)) return null; return /(Z|[+-]\d{2}:?\d{2})$/.test(v) ? v : `${v}-03:00`; };
export const linhaDe = (tipo, x, quando) => ({ tipo, id: String(x[TIPOS[tipo].id || 'id'] ?? x.uuid ?? ''), dados: x, data: dataDe(x), alterado_em: alteradoDe(x), sincronizado: quando });

// Roda as fatias a partir de "c" ({i, pagina, t, erros}) até acabar ou o tempo acabar; "salva" é chamado a cada página.
// Trava de espaço: perto do limite do plano grátis (500 MB), para antes de gravar e avisa.
export const LIMITE_MB = 400;
async function cheio(rpc, env) { const lim = Number(env.CA_COFRE_LIMITE_MB) || LIMITE_MB; const mb = Number(await rpc('ca_banco_mb', {})); return mb >= lim ? `banco com ${mb} MB (limite de segurança ${lim} MB): importação parada` : null; }

async function rodaFatias({ fatias, c, caResp, sb, rpc, env, agora, t0, limiteMs, salva, pulos }) {
  let gravados = 0;
  const parar = await cheio(rpc, env);
  if (parar) return { gravados, acabou: false, erro: parar, cheio: true };
  while (c.i < fatias.length) {
    if (agora() - t0 > limiteMs) return { gravados, acabou: false };
    const { tipo, q } = fatias[c.i]; const T = TIPOS[tipo];
    const tam = T.tam ? T.tam[Math.min(c.t || 0, T.tam.length - 1)] : null;
    const qs = new URLSearchParams({ ...(tam ? { pagina: String(c.pagina), tamanho_pagina: String(tam) } : {}), ...q });
    const r = await caResp(`${T.url}?${qs}`);
    if (!r.ok && r.status === 400 && T.tam && (c.t || 0) < T.tam.length - 1 && c.pagina === 1) { c.t = (c.t || 0) + 1; continue; }
    if (!r.ok) {
      c.erros = (c.erros || 0) + 1;
      const msg = `${tipo} ${JSON.stringify(q)} pág. ${c.pagina}: ${r.status} ${String(r.j?.message || r.j?.error || r.txt).slice(0, 160)}`;
      if (c.erros < 3) { await salva(); return { gravados, acabou: false, erro: msg }; }
      pulos.push(msg); Object.assign(c, { i: c.i + 1, pagina: 1, t: 0, erros: 0 }); await salva(); continue;
    }
    const brutos = totalDe(r.j).itens;
    const itens = brutos.filter((x) => x && (x[T.id || 'id'] ?? x.uuid) != null);
    if (c.recebidos) { const k = c.recebidos[tipo] || (c.recebidos[tipo] = { linhas: 0, sem_id: 0 }); k.linhas += brutos.length; k.sem_id += brutos.length - itens.length; }
    if (itens.length) {
      const quando = new Date(agora()).toISOString();
      await sb('/rest/v1/ca_registros', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([...new Map(itens.map((x) => { const l = linhaDe(tipo, x, quando); return [l.id, l]; })).values()]) }); // sem id repetido no mesmo envio (o banco recusaria)
      gravados += itens.length;
    }
    const fim = !tam || totalDe(r.j).itens.length < tam;
    if (fim) Object.assign(c, { i: c.i + 1, pagina: 1, t: 0, erros: 0 }); else Object.assign(c, { pagina: c.pagina + 1, erros: 0 });
    await salva();
  }
  return { gravados, acabou: true };
}

export async function carregar({ env, f = fetch, agora = () => Date.now(), espera, anoInicial = 2020, refazer = false, limiteMs = 45e3, segundos = 70 }) {
  const t0 = agora();
  return comAcesso({ env, f, agora, espera, dono: 'cofre-carga', segundos }, async ({ caResp, sb, rpc, info, guardaInfo }) => {
    const cofre = { ...(info.cofre || {}) };
    if (refazer) { delete cofre.carga; delete cofre.carga_completa; }
    if (cofre.carga_completa && !cofre.carga) return { completa: cofre.carga_completa, nada: true };
    const c = cofre.carga || { inicio: new Date(agora()).toISOString(), ano: anoInicial, i: 0, pagina: 1, t: 0, gravados: 0, pulos: [], recebidos: {} };
    const fatias = planoCarga(Date.parse(c.inicio), c.ano);
    const salva = () => guardaInfo({ cofre: { ...cofre, carga: c } });
    const r = await rodaFatias({ fatias, c, caResp, sb, rpc, env, agora, t0, limiteMs, salva, pulos: c.pulos });
    c.gravados += r.gravados;
    if (r.acabou) {
      delete cofre.carga;
      Object.assign(cofre, { carga_completa: new Date(agora()).toISOString(), ultima_carga: { inicio: c.inicio, ano: c.ano, fatias: fatias.length, gravados: c.gravados, pulos: c.pulos, recebidos: c.recebidos } });
      await guardaInfo({ cofre });
    } else await salva();
    return { fatias: fatias.length, feitas: c.i, gravados_agora: r.gravados, gravados: c.gravados, completa: r.acabou, pulos: c.pulos, ...(r.erro ? { erro: r.erro } : {}) };
  });
}

export async function noite({ env, f = fetch, agora = () => Date.now(), espera, limiteMs = 100e3 }) {
  const t0 = agora();
  return comAcesso({ env, f, agora, espera, dono: 'cofre-noite' }, async ({ caResp, sb, rpc, info, guardaInfo }) => {
    const fatias = planoNoite(agora()); const c = { i: 0, pagina: 1, t: 0 }; const pulos = [];
    const r = await rodaFatias({ fatias, c, caResp, sb, rpc, env, agora, t0, limiteMs, salva: async () => {}, pulos });
    const res = { em: new Date(agora()).toISOString(), gravados: r.gravados, completa: r.acabou, pulos, ...(r.erro ? { erro: r.erro } : {}) };
    await guardaInfo({ cofre: { ...(info.cofre || {}), noite: res } });
    return res;
  });
}

// Conferência: mede o Conta Azul (mesmos anos da carga) e compara com o que está no banco, tipo a tipo e ano a ano.
export async function conferir({ env, f = fetch, agora = () => Date.now(), espera }) {
  const pre = await comAcesso({ env, f, agora, espera, dono: 'cofre-conf-ler', segundos: 30 }, async ({ info }) => ({ ano: info.cofre?.ultima_carga?.ano || 2020 }));
  if (pre.ocupado) return pre;
  const m = await medir({ env, f, agora, espera, anoInicial: pre.ano });
  if (m.ocupado) return m;
  return comAcesso({ env, f, agora, espera, dono: 'cofre-conf', segundos: 30 }, async ({ sb, rpc, info, guardaInfo }) => {
    const banco = (await rpc('ca_registros_contagem', {})) || {};
    // Orçamentos: o total do Conta Azul conta só os em aberto (situação ORCAMENTO), mas a lista traz também os recusados.
    if (banco.orcamentos) {
      const r = await sb('/rest/v1/ca_registros?select=id&tipo=eq.orcamentos&dados->>situacao=eq.ORCAMENTO', { method: 'HEAD', headers: { Prefer: 'count=exact', Range: '0-0' } });
      const n = Number(String(r.headers.get('content-range') || '').split('/')[1]);
      if (Number.isFinite(n)) banco.orcamentos = { ...banco.orcamentos, total: n };
    }
    const dif = [];
    for (const [tipo, t] of Object.entries(m.tipos)) {
      if (t.amostra || tipo === 'vendas') continue;
      const b = banco[tipo] || { total: 0, por_ano: {} };
      if (t.por_ano) for (const [ano, n] of Object.entries(t.por_ano)) { const nb = Number(b.por_ano?.[ano] || 0); if (nb !== n) dif.push({ tipo, ano: Number(ano), conta_azul: n, banco: nb }); }
      else if (t.exato && b.total !== t.total) dif.push({ tipo, conta_azul: t.total, banco: b.total || 0 });
    }
    const res = { em: new Date(agora()).toISOString(), ok: !dif.length && !m.erros.length, diferencas: dif, erros: m.erros, banco_mb: Number(await rpc('ca_banco_mb', {})) };
    await guardaInfo({ cofre: { ...(info.cofre || {}), conferencia: res } });
    return res;
  });
}

// Pagamentos (baixas) de cada parcela: o Conta Azul só dá uma parcela por vez (GET .../parcelas/{id}), com a conta
// financeira, o valor pago (juros, multa, desconto, taxa) e as baixas com a data de pagamento.
// Quais buscar vem do banco (ca_parcelas_pendentes, migração 025): contas com algo pago que ainda não têm a parcela
// guardada, ou que mudaram no Conta Azul depois da última busca (027: e as de mais de uma categoria, pelo rateio). As mais novas
// primeiro. Grava em ca_registros, tipo 'parcelas'.
export const PARCELA_URL = '/v1/financeiro/eventos-financeiros/parcelas/';
const contaCurta = (cf) => (cf && typeof cf === 'object' ? { id: cf.id ?? null, nome: cf.nome ?? null, tipo: cf.tipo ?? null } : cf ?? null); // sem agência e número
const semAnexos = ({ anexos, ...r }) => ({ ...r, ...(r.conta_financeira !== undefined ? { conta_financeira: contaCurta(r.conta_financeira) } : {}) }); // eslint-disable-line no-unused-vars
// Rateio do lançamento por categoria (e centro de custo dentro dela), para a DRE: só ids, nomes e valores.
const rateioCurto = (r) => (Array.isArray(r) ? r.map((x) => ({ id_categoria: x.id_categoria ?? null, nome_categoria: x.nome_categoria ?? null, valor: x.valor ?? null,
  rateio_centro_custo: Array.isArray(x.rateio_centro_custo) ? x.rateio_centro_custo.map((c) => ({ id_centro_custo: c.id_centro_custo ?? null, nome_centro_custo: c.nome_centro_custo ?? null, valor: c.valor ?? null })) : [] })) : []);
export function parcelaEnxuta(p, de) {
  const cf = p.conta_financeira || null;
  const baixas = (p.baixas || []).map(semAnexos);
  const pagas = baixas.map((b) => String(b.data_pagamento || '').slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  return {
    id: String(p.id), de, status: p.status ?? null, data_vencimento: p.data_vencimento ?? null, data_pagamento_previsto: p.data_pagamento_previsto ?? null,
    valor_pago: p.valor_pago ?? null, nao_pago: p.nao_pago ?? null, valor_composicao: p.valor_composicao ?? null, valor_total_liquido: p.valor_total_liquido ?? null,
    perda: p.perda ?? null, metodo_pagamento: p.metodo_pagamento ?? null, conciliado: p.conciliado ?? null,
    conta_financeira: cf ? contaCurta(cf) : (p.id_conta_financeira ? { id: p.id_conta_financeira } : null),
    evento: p.evento ? { id: p.evento.id ?? null, tipo: p.evento.tipo ?? null, data_competencia: p.evento.data_competencia ?? null, referencia: p.evento.referencia ?? null, rateio: rateioCurto(p.evento.rateio) } : { rateio: [] }, // sem evento: rateio vazio (não volta para a fila)
    descricao: p.descricao ?? null, baixas, ultima_baixa: pagas[pagas.length - 1] || null, data_alteracao: p.data_alteracao ?? null,
  };
}
const linhaParcela = (x, quando) => ({ tipo: 'parcelas', id: x.id, dados: x, data: x.ultima_baixa, alterado_em: alteradoDe(x), sincronizado: quando });

export async function parcelas({ env, f = fetch, agora = () => Date.now(), espera, limiteMs = 40e3, segundos = 60, lote = 60, juntos = 3 }) {
  const t0 = agora();
  return comAcesso({ env, f, agora, espera, dono: 'cofre-parcelas', segundos }, async ({ caResp, sb, rpc, info, guardaInfo }) => {
    const ant = info.cofre?.parcelas || {};
    const st = { em: new Date(agora()).toISOString(), gravados: 0, sem_parcela: 0, erros: [], completa: false };
    const parar = await cheio(rpc, env);
    if (parar) { st.erros.push(parar); await guardaInfo({ cofre: { ...(info.cofre || {}), parcelas: { ...ant, ultima: st } } }); return { ...st, cheio: true }; }
    let falhas = 0, qual = 'ca_parcelas_faltam'; // 027 (também as contas com mais de uma categoria, para o rateio); sem ela, a da 025
    const pendentes = async () => {
      try { return await rpc(qual, { n: lote }); } catch (e) {
        if (qual !== 'ca_parcelas_faltam' || !/ 404|PGRST202|42883/.test(String(e.message))) throw e;
        qual = 'ca_parcelas_pendentes'; return rpc(qual, { n: lote });
      }
    };
    while (agora() - t0 < limiteMs) {
      const L = await pendentes();
      if (!Array.isArray(L)) { st.erros.push('sem a função ca_parcelas_pendentes no banco (migração 025)'); break; }
      if (!L.length) { st.completa = true; break; }
      const linhas = []; const quando = new Date(agora()).toISOString();
      for (let i = 0; i < L.length && agora() - t0 < limiteMs; i += juntos) {
        const rs = await Promise.all(L.slice(i, i + juntos).map(async (p) => ({ p, r: await caResp(PARCELA_URL + encodeURIComponent(p.id)) })));
        for (const { p, r } of rs) {
          if (r.ok && r.j && r.j.id != null) linhas.push(linhaParcela(parcelaEnxuta(r.j, p.de), quando));
          else if (r.status === 404) { linhas.push(linhaParcela({ id: String(p.id), de: p.de, sem_parcela: true, baixas: [], ultima_baixa: null }, quando)); st.sem_parcela++; }
          else if (r.status >= 400 && r.status < 500 && ![401, 408, 429].includes(r.status)) { // recusa fixa: marca e segue (volta a buscar se a conta mudar)
            linhas.push(linhaParcela({ id: String(p.id), de: p.de, recusada: r.status, motivo: String(r.j?.message || r.txt || '').slice(0, 120), baixas: [], ultima_baixa: null }, quando)); st.recusadas = (st.recusadas || 0) + 1;
          }
          else { falhas++; if (st.erros.length < 5) st.erros.push(`parcela ${p.id}: ${r.status} ${String(r.j?.message || r.txt || '').slice(0, 120)}`); }
        }
        if (falhas >= 5) break;
      }
      if (linhas.length) { await sb('/rest/v1/ca_registros', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(linhas) }); st.gravados += linhas.length; }
      if (falhas >= 5) break;
    }
    const total = (ant.total || 0) + st.gravados;
    await guardaInfo({ cofre: { ...(info.cofre || {}), parcelas: { total, ...(st.completa ? { em_dia: st.em } : { em_dia: ant.em_dia || null }), ultima: st } } });
    return { ...st, total };
  });
}
