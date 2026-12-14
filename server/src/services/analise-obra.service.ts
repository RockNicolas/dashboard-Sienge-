// Análise da obra — funções puras: quanto cada obra gastou, com quais fornecedores e materiais,
// e a decomposição da diferença entre duas obras (preço, quantidade e materiais exclusivos).
import { chavesFornecedor } from './analytics.service';
import type {
  Compra, CustoObra, Dados, DetalheObra, DiferencaObras, FinanceiroData, FinanceiroDaObra, MaterialDaObra, MedidoCusto,
  MaterialDiferenca, ObraResumo, AnaliseObraResponse,
} from '../types';

const r2 = (n: number) => Math.round(n * 100) / 100;
const soma = <T>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + f(x), 0);

function agrupar<T>(l: T[], chave: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of l) { const k = chave(x); const g = m.get(k); if (g) g.push(x); else m.set(k, [x]); }
  return m;
}

interface Total { insumo: string; un: string; qtd: number; valor: number }
const porInsumo = (l: Compra[]) => new Map<string, Total>([...agrupar(l, c => c.insumoId)].map(
  ([id, g]) => [id, { insumo: g[0].insumo, un: g[0].un, qtd: soma(g, c => c.qtd), valor: soma(g, c => c.valor) }],
));
const preco = (t: Total | undefined) => (t && t.qtd > 0 ? t.valor / t.qtd : null);

export interface OpcoesAnaliseObra {
  from: string; to: string;
  obraId?: string; compararId?: string;
  obrasIds?: string[];                // escopo escolhido em Configurações
  financeiro: FinanceiroData | null;  // financeiro do período (todas as obras do escopo)
  custos: CustoObra[];                // Insumos da Obra já salvos das obras analisadas
  medicao?: (obraId: string) => MedidoCusto | null; // medido × custo por competência
}

export const AnaliseObraService = {
  analisar(dados: Dados, o: OpcoesAnaliseObra): Omit<AnaliseObraResponse, 'mock' | 'aviso' | 'de' | 'ate'> {
    const noEscopo = (id: string) => !o.obrasIds || o.obrasIds.includes(id);
    const periodo = dados.compras.filter(c => c.data >= o.from && c.data <= o.to);
    const compras = periodo.filter(c => c.obraId && noEscopo(c.obraId));
    const chaves = chavesFornecedor(compras, dados.fornecedores);
    const cadastros = new Map((dados.fornecedores ?? []).map(f => [f.id, f.nome]));
    const chaveDe = (c: Compra) => chaves.get(c.fornecedorId) ?? c.fornecedorId;
    const nomeDe = (l: Compra[]) => cadastros.get(l[0].fornecedorId) || l[0].fornecedor;
    const porObra = agrupar(compras, c => c.obraId);
    const fin = new Map((o.financeiro?.porObra ?? []).filter(f => f.obraId).map(f => [f.obraId, f]));
    const planos = new Map((o.financeiro?.despesasObra ?? []).map(d => [d.obraId, d.planos]));
    const nomes = new Map(dados.obras.map(x => [x.id, x.nome]));
    const total = soma(compras, c => c.valor);

    const resumo = (obraId: string): ObraResumo => {
      const l = porObra.get(obraId) ?? [];
      const comprado = soma(l, c => c.valor);
      const pedidos = new Set(l.map(c => c.pedido)).size;
      const maior = [...agrupar(l, chaveDe).values()].sort((a, b) => soma(b, c => c.valor) - soma(a, c => c.valor))[0];
      const m = o.medicao?.(obraId) ?? null;
      return {
        obraId, obra: nomes.get(obraId) || l[0]?.obra || fin.get(obraId)?.obra || `Obra ${obraId}`,
        comprado: r2(comprado), participacao: total ? r2((comprado / total) * 100) : 0,
        pedidos, ticketMedio: pedidos ? r2(comprado / pedidos) : 0,
        fornecedores: new Set(l.map(chaveDe)).size, materiais: new Set(l.map(c => c.insumoId)).size,
        maiorFornecedor: maior ? nomeDe(maior) : '',
        despesas: o.financeiro ? r2(fin.get(obraId)?.aPagar ?? 0) : null,
        medido: m?.medido ?? null, custo: m?.custo ?? null,
      };
    };

    const financeiroDe = (obraId: string): FinanceiroDaObra | null => {
      if (!o.financeiro) return null;
      const f = fin.get(obraId);
      return {
        despesas: f?.aPagar ?? 0, pago: f?.pago ?? 0, aberto: f?.pagarAberto ?? 0, vencido: f?.pagarVencido ?? 0,
        receitas: f?.aReceber ?? 0, recebido: f?.recebido ?? 0, previsto: f?.pagarPrevisto ?? 0, planos: planos.get(obraId) ?? [],
      };
    };

    const materiaisDe = (obraId: string): MaterialDaObra[] => {
      const l = porObra.get(obraId) ?? [];
      const outras = porInsumo(compras.filter(c => c.obraId !== obraId));
      const comprado = soma(l, c => c.valor) || 1;
      return [...porInsumo(l)].map(([insumoId, t]) => {
        const p = preco(t);
        const q = preco(outras.get(insumoId));
        return {
          insumoId, insumo: t.insumo, un: t.un, qtd: r2(t.qtd), valor: r2(t.valor), participacao: r2((t.valor / comprado) * 100),
          preco: p == null ? null : r2(p), precoOutras: q == null ? null : r2(q),
          acimaDasOutras: p == null || q == null ? null : r2((p - q) * t.qtd),
        };
      }).sort((a, b) => b.valor - a.valor);
    };

    const detalhe = (obraId: string): DetalheObra => {
      const l = porObra.get(obraId) ?? [];
      const comprado = soma(l, c => c.valor) || 1;
      const custo = o.custos.find(c => c.obraId === obraId);
      return {
        ...resumo(obraId),
        mensal: [...agrupar(l, c => c.data.slice(0, 7))].sort(([a], [b]) => a.localeCompare(b))
          .map(([mes, g]) => ({ mes, valor: r2(soma(g, c => c.valor)) })),
        rankingFornecedores: [...agrupar(l, chaveDe)].map(([id, g]) => {
          const pedidos = [...agrupar(g, c => c.pedido).values()];
          return {
            id, ids: [...new Set(g.map(c => c.fornecedorId))], nome: nomeDe(g), valor: r2(soma(g, c => c.valor)), participacao: r2((soma(g, c => c.valor) / comprado) * 100),
            pedidos: pedidos.length, atrasados: pedidos.filter(p => p[0].atrasado).length,
            principais: [...porInsumo(g).values()].sort((a, b) => b.valor - a.valor).slice(0, 3).map(t => t.insumo),
          };
        }).sort((a, b) => b.valor - a.valor),
        rankingMateriais: materiaisDe(obraId),
        orcamento: custo
          ? { orcado: custo.orcado, atendido: custo.atendido, pendente: custo.pendente, saldo: custo.saldo, atualizado: custo.atualizado }
          : null,
        financeiro: financeiroDe(obraId),
        medicao: o.medicao?.(obraId) ?? null,
      };
    };

    const diferenca = (a: DetalheObra, b: DetalheObra): DiferencaObras => {
      const la = porObra.get(a.obraId) ?? [];
      const lb = porObra.get(b.obraId) ?? [];
      const ma = porInsumo(la);
      const mb = porInsumo(lb);
      let efPreco = 0, efQtd = 0, soA = 0, soB = 0;
      const materiais = [...new Set([...ma.keys(), ...mb.keys()])].map((insumoId): MaterialDiferenca => {
        const x = ma.get(insumoId);
        const y = mb.get(insumoId);
        const pa = preco(x), pb = preco(y);
        const dif = (x?.valor ?? 0) - (y?.valor ?? 0);
        let p = 0, q = 0;
        if (!y) soA += dif;
        else if (!x) soB += dif;
        else {
          // sem quantidade não há preço unitário: a diferença inteira conta como quantidade
          p = pa != null && pb != null ? (pa - pb) * x.qtd : 0;
          q = dif - p;
          efPreco += p; efQtd += q;
        }
        return {
          insumoId, insumo: (x ?? y)!.insumo, un: (x ?? y)!.un,
          qtdA: r2(x?.qtd ?? 0), qtdB: r2(y?.qtd ?? 0), precoA: pa == null ? null : r2(pa), precoB: pb == null ? null : r2(pb),
          valorA: r2(x?.valor ?? 0), valorB: r2(y?.valor ?? 0), diferenca: r2(dif), efeitoPreco: r2(p), efeitoQtd: r2(q),
        };
      }).sort((x, y) => Math.abs(y.diferenca) - Math.abs(x.diferenca));

      const fornecedores = [...agrupar([...la, ...lb], chaveDe)].map(([id, g]) => {
        const valorA = soma(g.filter(c => c.obraId === a.obraId), c => c.valor);
        const valorB = soma(g.filter(c => c.obraId === b.obraId), c => c.valor);
        return { id, nome: nomeDe(g), valorA: r2(valorA), valorB: r2(valorB), diferenca: r2(valorA - valorB) };
      }).sort((x, y) => Math.abs(y.diferenca) - Math.abs(x.diferenca));

      const pa = new Map((a.financeiro?.planos ?? []).map(p => [p.plano, p.valor]));
      const pb = new Map((b.financeiro?.planos ?? []).map(p => [p.plano, p.valor]));
      const difPlanos = [...new Set([...pa.keys(), ...pb.keys()])].map(plano => {
        const valorA = pa.get(plano) ?? 0, valorB = pb.get(plano) ?? 0;
        return { plano, valorA, valorB, diferenca: r2(valorA - valorB) };
      }).sort((x, y) => Math.abs(y.diferenca) - Math.abs(x.diferenca));

      return {
        total: r2(soma(la, c => c.valor) - soma(lb, c => c.valor)),
        preco: r2(efPreco), quantidade: r2(efQtd), soA: r2(soA), soB: r2(soB),
        materiais, fornecedores, planos: difPlanos,
      };
    };

    const ids = [...new Set([...porObra.keys(), ...[...fin.values()].filter(f => f.aPagar > 0 && noEscopo(f.obraId)).map(f => f.obraId)])];
    const obra = o.obraId ? detalhe(o.obraId) : null;
    const comparada = obra && o.compararId && o.compararId !== o.obraId ? detalhe(o.compararId) : null;
    return {
      obras: ids.map(resumo).sort((a, b) => b.comprado - a.comprado || (b.despesas ?? 0) - (a.despesas ?? 0)),
      semObra: r2(soma(periodo.filter(c => !c.obraId), c => c.valor)),
      obra, comparada,
      diferenca: obra && comparada ? diferenca(obra, comparada) : null,
    };
  },
};
