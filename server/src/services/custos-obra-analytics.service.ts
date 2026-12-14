// Custos por obra a partir dos Insumos da Obra do Sienge — funções puras.
// Orçado (itens do orçamento) × pendente (saldos de pedidos e contratos) × atendido (NFs de compra e medições),
// abertos por tipo de insumo, por serviço (item do orçamento na EDT) e por insumo.
import type {
  ApropriacaoInsumo, CustoCategoria, CustoInsumo, CustoObra, CustoServico, Filtros, InsumoObra, ItemPlanilha, TotaisCusto,
} from '../types';

const r2 = (n: number) => Math.round(n * 100) / 100;
const soma = <T>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + f(x), 0);

/** Tipos de insumo do Sienge (campo `category`), com os nomes usados no Sienge. */
export const CATEGORIAS: Record<string, string> = {
  MATERIAL: 'Material',
  LABOR: 'Mão de obra',
  EQUIPMENT: 'Equipamento',
  OTHER: 'Outros',
  OFFICE_SUPPLY: 'Material de escritório',
  FUELS_AND_LUBRICANTS: 'Combustíveis e lubrificantes',
  MAINTENANCE_MATERIAL: 'Material de manutenção',
};
export const nomeCategoria = (c: string) => CATEGORIAS[c] ?? (c || 'Sem tipo');

interface Acumulado { orcado: number; pendente: number; atendido: number; atendidoPeriodo: number }
const zero = (): Acumulado => ({ orcado: 0, pendente: 0, atendido: 0, atendidoPeriodo: 0 });

const fechar = (a: Acumulado): TotaisCusto => ({
  orcado: r2(a.orcado), pendente: r2(a.pendente), atendido: r2(a.atendido), atendidoPeriodo: r2(a.atendidoPeriodo),
  saldo: r2(a.orcado - a.atendido - a.pendente),
});

const peso = (t: TotaisCusto) => t.atendido + t.pendente || t.orcado;

function agrupar<T>(l: T[], k: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of l) { const c = k(x); const g = m.get(c); if (g) g.push(x); else m.set(c, [x]); }
  return m;
}

/** Quando o insumo não trouxe item de orçamento, o orçado da obra sai da planilha (uma vez por item). */
function comPlanilha(obra: CustoObra, planilha: ItemPlanilha[]): CustoObra {
  if (obra.orcado > 0 || !planilha.length) return obra;
  const orcado = r2(soma(planilha, p => p.valor));
  const porEdt = new Map<string, { servico: string; valor: number }>();
  for (const p of planilha) {
    const k = p.edt || p.servico || 'sem-item';
    const x = porEdt.get(k) ?? { servico: p.servico, valor: 0 };
    x.valor += p.valor;
    if (!x.servico && p.servico) x.servico = p.servico;
    porEdt.set(k, x);
  }
  const servicos = obra.servicos.map(s => ({ ...s }));
  for (const [edt, x] of porEdt) {
    const s = servicos.find(i => i.edt === edt);
    if (s) s.orcado = r2(s.orcado + x.valor);
    else servicos.push({ edt, servico: x.servico || edt, orcado: r2(x.valor), pendente: 0, atendido: 0, atendidoPeriodo: 0, saldo: r2(x.valor) });
  }
  for (const s of servicos) s.saldo = r2(s.orcado - s.atendido - s.pendente);

  const porCat = new Map<string, number>();
  for (const p of planilha) for (const c of p.categorias) porCat.set(c.categoria, (porCat.get(c.categoria) ?? 0) + c.valor);
  const categorias = obra.categorias.map(c => ({ ...c }));
  if (porCat.size) {
    for (const [categoria, valor] of porCat) {
      const c = categorias.find(i => i.categoria === categoria);
      if (c) c.orcado = r2(c.orcado + valor);
      else categorias.push({ categoria, nome: nomeCategoria(categoria), orcado: r2(valor), pendente: 0, atendido: 0, atendidoPeriodo: 0, saldo: r2(valor) });
    }
    for (const c of categorias) c.saldo = r2(c.orcado - c.atendido - c.pendente);
  }
  return {
    ...obra, orcado, saldo: r2(orcado - obra.atendido - obra.pendente), orcamentoDaPlanilha: true,
    servicos: servicos.sort((a, b) => peso(b) - peso(a) || a.edt.localeCompare(b.edt)),
    categorias: categorias.sort((a, b) => peso(b) - peso(a)),
  };
}

export const CustosObraAnalytics = {
  custos(insumos: InsumoObra[], { from, to }: Filtros, atualizados = new Map<string, string>(), planilhas = new Map<string, ItemPlanilha[]>()): CustoObra[] {
    const noPeriodo = (a: ApropriacaoInsumo) => a.data >= from && a.data <= to;
    const somar = (acc: Acumulado, i: InsumoObra) => {
      acc.orcado += soma(i.orcamento, o => o.valor);
      acc.pendente += soma(i.pendentes, a => a.valor);
      acc.atendido += soma(i.atendidas, a => a.valor);
      acc.atendidoPeriodo += soma(i.atendidas.filter(noPeriodo), a => a.valor);
      return acc;
    };

    return [...agrupar(insumos, i => i.obraId)].map(([obraId, l]): CustoObra => {
      const categorias: CustoCategoria[] = [...agrupar(l, i => i.categoria)]
        .map(([categoria, g]) => ({ categoria, nome: nomeCategoria(categoria), ...fechar(g.reduce(somar, zero())) }))
        .sort((a, b) => peso(b) - peso(a));

      // serviço = item do orçamento (código na EDT); apropriação sem item fica em "Sem item de orçamento"
      const servicos = new Map<string, { servico: string; acc: Acumulado }>();
      const servico = (edt: string, nome: string) => {
        let s = servicos.get(edt);
        if (!s) servicos.set(edt, s = { servico: nome || (edt ? edt : 'Sem item de orçamento'), acc: zero() });
        else if (!s.servico && nome) s.servico = nome;
        return s.acc;
      };
      for (const i of l) {
        for (const o of i.orcamento) servico(o.edt, o.servico).orcado += o.valor;
        for (const a of i.pendentes) servico(a.edt, a.servico).pendente += a.valor;
        for (const a of i.atendidas) {
          const acc = servico(a.edt, a.servico);
          acc.atendido += a.valor;
          if (noPeriodo(a)) acc.atendidoPeriodo += a.valor;
        }
      }
      const listaServicos: CustoServico[] = [...servicos]
        .map(([edt, s]) => ({ edt, servico: s.servico, ...fechar(s.acc) }))
        .sort((a, b) => peso(b) - peso(a) || a.edt.localeCompare(b.edt));

      const listaInsumos: CustoInsumo[] = [...agrupar(l, i => i.insumoId)].map(([insumoId, g]) => ({
        insumoId, insumo: g[0].insumo, un: g[0].un, categoria: g[0].categoria, codigo: g.find(i => i.codigo)?.codigo ?? '',
        qtdOrcada: r2(soma(g, i => soma(i.orcamento, o => o.qtd))),
        qtdPendente: r2(soma(g, i => soma(i.pendentes, a => a.qtd))),
        qtdAtendida: r2(soma(g, i => soma(i.atendidas, a => a.qtd))),
        ...fechar(g.reduce(somar, zero())),
        foraOrcamento: g.every(i => !i.orcamento.length) && g.some(i => i.pendentes.length || i.atendidas.length),
      })).sort((a, b) => peso(b) - peso(a));

      const obra: CustoObra = {
        obraId, obra: l[0].obra || `Obra ${obraId}`,
        ...fechar(l.reduce(somar, zero())),
        categorias, servicos: listaServicos, insumos: listaInsumos,
        atualizado: atualizados.get(obraId) ?? null,
        orcamentoDaPlanilha: false,
        foraOrcamento: listaInsumos.filter(i => i.foraOrcamento).length,
      };
      return comPlanilha(obra, planilhas.get(obraId) ?? []);
    }).sort((a, b) => peso(b) - peso(a));
  },
};
