// "Medir" o Conta Azul: quantos registros há de cada tipo (e por ano, onde a API exige período) e quanto ocupa cada um.
// Serve para dimensionar o banco antes de importar tudo. NÃO grava nenhum registro: só o token (acesso.js) e o
// resumo da medição em integracoes.info.medicao.
import { comAcesso } from './acesso.js';
export { Falha } from './acesso.js';

// Tipos sem período obrigatório: uma chamada cada.
export const SIMPLES = [
  ['pessoas', '/v1/pessoas?pagina=1&tamanho_pagina=10'],
  ['produtos', '/v1/produtos?pagina=1&tamanho_pagina=10'],
  ['servicos', '/v1/servicos?pagina=1&tamanho_pagina=1000'],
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
  ['notas_fiscais', (de, ate) => `/v1/notas-fiscais?pagina=1&tamanho_pagina=10&data_inicial=${de}&data_final=${ate}`],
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
      tipos[tipo] = { total: t.n, exato: t.exato || (tipo === 'servicos' && t.n < 1000), bytes_item: bytesPorItem(t.itens) };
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
    // NFS-e: a API só aceita 15 dias por chamada; mede só os últimos 15 dias como amostra.
    const hoje = brasil(agora()), ha15 = brasil(agora() - 14 * 86400e3);
    const ns = await pede('notas_servico', `/v1/notas-fiscais-servico?pagina=1&tamanho_pagina=10&data_competencia_de=${ha15}&data_competencia_ate=${hoje}`);
    if (ns) tipos.notas_servico = { total: ns.n, exato: ns.exato, bytes_item: bytesPorItem(ns.itens), amostra: `${ha15} a ${hoje}` };

    const bytes = Object.values(tipos).reduce((s, t) => s + (t.amostra ? 0 : t.total * t.bytes_item), 0);
    const medicao = { em: new Date(agora()).toISOString(), desde: anoInicial, chamadas, incompleto, mb_estimado: Math.round(bytes / 1048576 * 10) / 10, tipos, erros };
    await guardaInfo({ medicao });
    return medicao;
  });
}
