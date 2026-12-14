// Cálculos do painel — funções puras sobre os dados normalizados.
import type {
  Compra, Consumo, Dados, DashboardData, Filtros, PontoMensal, Resumo, ConsumoMaterial,
  RankingFornecedor, ConsumoObra, ItemABC, CompradoVsConsumido, VariacaoPreco, FornecedorCadastro,
  HistoricoMaterial, CompraObra,
} from '../types';

const soma = <T>(arr: T[], f: (x: T) => number) => arr.reduce((a, x) => a + f(x), 0);
const r2 = (n: number) => Math.round(n * 100) / 100;
const mes = (d: string) => d.slice(0, 7);

/** Linhas de compra devolvidas para a tela de histórico (as mais recentes); os totais consideram todas. */
export const LIMITE_COMPRAS = 3000;
const SEM_OBRA = 'Sem obra';

const classeABC = (acumulado: number): ItemABC['classe'] => (acumulado <= 80 ? 'A' : acumulado <= 95 ? 'B' : 'C');

const normNome = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase();
/** Nome que identifica o fornecedor. "Fornecedor 123" é só o código, não une ninguém. */
const nomeChave = (s: string) => {
  const n = normNome(s);
  return !n || n === 'sem fornecedor' || /^fornecedor \d+$/.test(n) ? '' : n;
};
const docChave = (s: string) => { const d = s.replace(/\D/g, ''); return d.length >= 11 ? d : ''; };

/**
 * Mesmo credor em dois cadastros (mesmo CNPJ, ou o mesmo nome quando o CNPJ falta) vira uma chave só.
 * Quem tem CNPJ é resolvido primeiro, para o cadastro sem documento entrar no grupo do nome.
 */
export function chavesFornecedor(compras: Compra[], cadastros: FornecedorCadastro[] = []): Map<string, string> {
  const cad = new Map(cadastros.map(c => [c.id, c]));
  const nomeDe = (id: string) => nomeChave(cad.get(id)?.nome || compras.find(c => c.fornecedorId === id)?.fornecedor || '');
  const ids = [...new Set(compras.map(c => c.fornecedorId))]
    .sort((a, b) => (docChave(cad.get(b)?.cnpj ?? '') ? 1 : 0) - (docChave(cad.get(a)?.cnpj ?? '') ? 1 : 0));
  const chave = new Map<string, string>();
  const porDoc = new Map<string, string>();
  const porNome = new Map<string, string>();
  for (const id of ids) {
    const doc = docChave(cad.get(id)?.cnpj ?? '');
    const nome = nomeDe(id);
    const k = (doc && porDoc.get(doc)) || (nome && porNome.get(nome)) || id;
    chave.set(id, k);
    if (doc && !porDoc.has(doc)) porDoc.set(doc, k);
    if (nome && !porNome.has(nome)) porNome.set(nome, k);
  }
  return chave;
}

export const contarFornecedores = (compras: Compra[], cadastros: FornecedorCadastro[] = []) =>
  new Set(chavesFornecedor(compras, cadastros).values()).size;

const topInsumos = (l: Compra[], n: number) => [...agrupar(l, x => x.insumoId)]
  .map(([, g]) => ({ insumo: g[0].insumo, valor: r2(soma(g, x => x.valor)) }))
  .sort((a, b) => b.valor - a.valor).slice(0, n);

const maisRecente = (a: Compra, b: Compra) => b.data.localeCompare(a.data) || b.pedido.localeCompare(a.pedido, 'pt-BR', { numeric: true }) || a.item - b.item;

function agrupar<T>(arr: T[], chave: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of arr) {
    const k = chave(x);
    const l = m.get(k);
    if (l) l.push(x); else m.set(k, [x]);
  }
  return m;
}

// filtro de obra: compras pela obra do pedido (buildingId); consumo pela obra do movimento
function filtrar(d: Dados, { from, to, obraId, obrasIds }: Filtros): Dados {
  const dentro = (x: { data: string }) => x.data >= from && x.data <= to;
  const daObra = (x: { obraId: string }) => (obraId ? x.obraId === obraId : !obrasIds || obrasIds.includes(x.obraId));
  return {
    obras: d.obras,
    compras: d.compras.filter(c => dentro(c) && daObra(c)),
    consumos: d.consumos.filter(c => dentro(c) && daObra(c)),
    fornecedores: d.fornecedores,
  };
}

function serieMensal(arr: { data: string; valor: number }[]): PontoMensal[] {
  const m = new Map<string, number>();
  for (const x of arr) m.set(mes(x.data), (m.get(mes(x.data)) ?? 0) + x.valor);
  return [...m].sort().map(([k, v]) => ({ mes: k, valor: r2(v) }));
}

function resumo(compras: Compra[], consumos: Consumo[], cadastros: FornecedorCadastro[] = []): Resumo {
  const comprado = soma(compras, c => c.valor);
  const consumido = soma(consumos, c => c.valor);
  const pedidos = new Set(compras.map(c => c.pedido)).size;
  return {
    comprado: r2(comprado), consumido: r2(consumido), saldo: r2(comprado - consumido),
    pctConsumido: comprado ? r2((consumido / comprado) * 100) : 0,
    fornecedores: contarFornecedores(compras, cadastros),
    insumos: new Set(compras.map(c => c.insumoId)).size,
    pedidos,
    obras: new Set(consumos.map(c => c.obraId)).size,
    obrasComCompra: new Set(compras.map(c => c.obraId).filter(Boolean)).size,
    ticketMedio: pedidos ? r2(comprado / pedidos) : 0,
    compradoMensal: serieMensal(compras),
    consumidoMensal: serieMensal(consumos),
  };
}

// 1) Consumo de material
function consumoMaterial(consumos: Consumo[]): ConsumoMaterial[] {
  return [...agrupar(consumos, c => c.insumoId)].map(([insumoId, l]) => ({
    insumoId, insumo: l[0].insumo, un: l[0].un,
    qtd: r2(soma(l, x => x.qtd)), valor: r2(soma(l, x => x.valor)), mensal: serieMensal(l),
  })).sort((a, b) => b.valor - a.valor);
}

// 2) Ranking de fornecedores (com o cadastro do credor no Sienge e a curva ABC de fornecedores)
function rankingFornecedores(compras: Compra[], cadastros: FornecedorCadastro[] = []): RankingFornecedor[] {
  const total = soma(compras, c => c.valor) || 1;
  const cad = new Map(cadastros.map(c => [c.id, c]));
  const chaves = chavesFornecedor(compras, cadastros);
  let acum = 0;
  return [...agrupar(compras, c => chaves.get(c.fornecedorId) ?? c.fornecedorId)].map(([fornecedorId, l]) => {
    const prazos = l.filter(x => x.prazoEntrega != null);
    const valor = soma(l, x => x.valor);
    const pedidos = agrupar(l, x => x.pedido);
    const ids = [...new Set(l.map(x => x.fornecedorId))];
    const cadastro = ids.map(id => cad.get(id)).find(c => c?.cnpj) ?? ids.map(id => cad.get(id)).find(Boolean) ?? null;
    const nome = cadastro?.nome || l.find(x => nomeChave(x.fornecedor))?.fornecedor || l[0].fornecedor;
    return {
      fornecedorId, fornecedor: nome,
      valor: r2(valor),
      participacao: r2((valor / total) * 100),
      pedidos: pedidos.size,
      itens: new Set(l.map(x => x.insumoId)).size,
      prazoMedio: prazos.length ? r2(soma(prazos, x => x.prazoEntrega ?? 0) / prazos.length) : null,
      acumulado: 0, classe: 'C' as RankingFornecedor['classe'],
      ticketMedio: r2(valor / (pedidos.size || 1)),
      obras: new Set(l.map(x => x.obraId).filter(Boolean)).size,
      atrasados: [...pedidos.values()].filter(g => g[0].atrasado).length,
      ultimaCompra: l.reduce((m, x) => (x.data > m ? x.data : m), ''),
      topInsumos: topInsumos(l, 3),
      cadastro,
      ids,
    };
  }).sort((a, b) => b.valor - a.valor).map(f => {
    acum += f.valor;
    const acumulado = r2(Math.min(100, (acum / total) * 100));
    return { ...f, acumulado, classe: classeABC(acumulado) };
  });
}

// Histórico de compras por material: preço mín/médio/máx, último preço pago e preço médio de cada mês
function historicoMateriais(compras: Compra[]): HistoricoMaterial[] {
  return [...agrupar(compras, c => c.insumoId)].map(([insumoId, l]) => {
    const ps = l.map(x => x.preco).filter(p => p > 0);
    const min = ps.length ? Math.min(...ps) : 0;
    const max = ps.length ? Math.max(...ps) : 0;
    const qtd = soma(l, x => x.qtd);
    const valor = soma(l, x => x.valor);
    const ultima = [...l].sort(maisRecente)[0];
    const precoMensal = [...agrupar(l, x => mes(x.data))].sort(([a], [b]) => a.localeCompare(b)).map(([m, g]) => {
      const q = soma(g, x => x.qtd);
      return { mes: m, valor: r2(q ? soma(g, x => x.valor) / q : 0) };
    });
    return {
      insumoId, insumo: l[0].insumo, un: l[0].un,
      codigo: l.find(x => x.codigo)?.codigo ?? '',
      compras: l.length,
      pedidos: new Set(l.map(x => x.pedido)).size,
      fornecedores: new Set(l.map(x => x.fornecedorId)).size,
      qtd: r2(qtd), valor: r2(valor),
      precoMin: r2(min), precoMedio: r2(qtd ? valor / qtd : 0), precoMax: r2(max),
      variacao: min ? r2(((max - min) / min) * 100) : 0,
      ultimoPreco: r2(ultima.preco), ultimaData: ultima.data, ultimoFornecedor: ultima.fornecedor,
      precoMensal,
    };
  }).sort((a, b) => b.valor - a.valor);
}

// Material comprado por obra (pela obra do pedido de compra)
function comprasPorObra(compras: Compra[]): CompraObra[] {
  const total = soma(compras, c => c.valor) || 1;
  return [...agrupar(compras, c => c.obraId)].map(([obraId, l]) => ({
    obraId, obra: obraId ? l[0].obra || `Obra ${obraId}` : SEM_OBRA,
    valor: r2(soma(l, x => x.valor)),
    participacao: r2((soma(l, x => x.valor) / total) * 100),
    pedidos: new Set(l.map(x => x.pedido)).size,
    fornecedores: new Set(l.map(x => x.fornecedorId)).size,
    insumos: new Set(l.map(x => x.insumoId)).size,
    mensal: serieMensal(l),
    topInsumos: topInsumos(l, 5),
  })).sort((a, b) => b.valor - a.valor);
}

// 3) Consumo por obra
function consumoObra(consumos: Consumo[]): ConsumoObra[] {
  const total = soma(consumos, c => c.valor) || 1;
  return [...agrupar(consumos, c => c.obraId)].map(([obraId, l]) => ({
    obraId, obra: l[0].obra,
    valor: r2(soma(l, x => x.valor)),
    participacao: r2((soma(l, x => x.valor) / total) * 100),
    mensal: serieMensal(l),
    topInsumos: [...agrupar(l, x => x.insumoId)]
      .map(([, g]) => ({ insumo: g[0].insumo, valor: r2(soma(g, x => x.valor)) }))
      .sort((a, b) => b.valor - a.valor).slice(0, 5),
  })).sort((a, b) => b.valor - a.valor);
}

// 4) Insumos que mais gastam — Curva ABC pelo valor comprado
function curvaABC(compras: Compra[]): ItemABC[] {
  const total = soma(compras, c => c.valor) || 1;
  let acum = 0;
  return [...agrupar(compras, c => c.insumoId)].map(([insumoId, l]) => ({
    insumoId, insumo: l[0].insumo, un: l[0].un,
    qtd: r2(soma(l, x => x.qtd)), valor: r2(soma(l, x => x.valor)),
  })).sort((a, b) => b.valor - a.valor).map(x => {
    acum += x.valor;
    const pct = (acum / total) * 100;
    return { ...x, participacao: r2((x.valor / total) * 100), acumulado: r2(pct), classe: classeABC(pct) };
  });
}

// 5) Comprado x consumido por insumo, aberto por obra
function compradoVsConsumido(compras: Compra[], consumos: Consumo[]): CompradoVsConsumido[] {
  const cons = agrupar(consumos, c => c.insumoId);
  return [...agrupar(compras, c => c.insumoId)].map(([insumoId, l]) => {
    const cl = cons.get(insumoId) ?? [];
    const qCompra = soma(l, x => x.qtd);
    const qCons = soma(cl, x => x.qtd);
    return {
      insumoId, insumo: l[0].insumo, un: l[0].un,
      comprado: r2(qCompra), consumido: r2(qCons), saldo: r2(qCompra - qCons),
      pctUso: qCompra ? r2((qCons / qCompra) * 100) : 0,
      valorComprado: r2(soma(l, x => x.valor)),
      porObra: [...agrupar(cl, x => x.obraId)].map(([obraId, g]) => ({
        obraId, obra: g[0].obra, qtd: r2(soma(g, x => x.qtd)), valor: r2(soma(g, x => x.valor)),
        pctDoComprado: qCompra ? r2((soma(g, x => x.qtd) / qCompra) * 100) : 0,
      })).sort((a, b) => b.qtd - a.qtd),
    };
  }).sort((a, b) => b.valorComprado - a.valorComprado);
}

// Extra: variação de preço unitário e economia potencial
function variacaoPreco(compras: Compra[]): VariacaoPreco[] {
  return [...agrupar(compras, c => c.insumoId)].map(([, l]) => {
    const ps = l.map(x => x.preco).filter(p => p > 0);
    const min = ps.length ? Math.min(...ps) : 0;
    const max = ps.length ? Math.max(...ps) : 0;
    const qtd = soma(l, x => x.qtd);
    return {
      insumo: l[0].insumo, un: l[0].un, min: r2(min), max: r2(max),
      medio: r2(qtd ? soma(l, x => x.valor) / qtd : 0),
      variacao: min ? r2(((max - min) / min) * 100) : 0,
      melhorFornecedor: l.find(x => x.preco === min)?.fornecedor,
      economiaPotencial: r2(soma(l, x => (x.preco > 0 ? (x.preco - min) * x.qtd : 0))),
    };
  }).sort((a, b) => b.economiaPotencial - a.economiaPotencial);
}

export const AnalyticsService = {
  /** Todas as linhas de compra do período e da obra, mais recentes primeiro (sem o limite da tela). */
  compras(dados: Dados, filtros: Filtros): Compra[] {
    return [...filtrar(dados, filtros).compras].sort(maisRecente);
  },

  dashboard(dados: Dados, filtros: Filtros): DashboardData {
    const { compras, consumos, fornecedores } = filtrar(dados, filtros);
    return {
      resumo: resumo(compras, consumos, fornecedores),
      consumoMaterial: consumoMaterial(consumos),
      fornecedores: rankingFornecedores(compras, fornecedores),
      obras: consumoObra(consumos),
      abc: curvaABC(compras),
      compradoVsConsumido: compradoVsConsumido(compras, consumos),
      variacaoPreco: variacaoPreco(compras),
      historico: historicoMateriais(compras),
      compras: [...compras].sort(maisRecente).slice(0, LIMITE_COMPRAS),
      comprasTotal: compras.length,
      comprasObra: comprasPorObra(compras),
    };
  },
};
