// Gasto × Retorno: a pergunta da diretoria — quanto gastei na obra, quanto recebi dela e se valeu a pena.
// Gasto = contas a pagar da obra; receita = contas a receber (medições e o resto), as duas pela competência (mês do
// serviço) e sem previsões, com as mesmas regras do resto do painel (realizada, rateio por obra). Só lê o que já está
// salvo: não chama o Sienge.
import type {
  CategoriaCusto, Compra, ConferenciaItem, ContaPagar, ContaReceber, ContratoObra, DadosFinanceiros, GastoRetornoDetalhe,
  GastoRetornoObra, GastoRetornoResponse, MedicaoContrato, Obra, Rateio,
} from '../types';
import { categoriaDoPlano, CATEGORIAS } from './categorias-custo';
import { fatia, movimentoDeCaixa, realizada } from './financeiro-analytics.service';

const r2 = (n: number) => Math.round(n * 100) / 100;
const soma = <T>(xs: T[], v: (x: T) => number) => r2(xs.reduce((s, x) => s + v(x), 0));

export interface Entrada {
  fin: DadosFinanceiros;
  compras: Compra[];            // pedidos de compra do período
  obras: Obra[];                // nomes
  de: string; ate: string;
  obrasIds?: string[];          // escopo (obras escolhidas em Configurações); sem = todas com movimento
  obraId?: string;              // detalhe
  contratos?: (obraId: string) => { contratos: ContratoObra[]; medicoes: MedicaoContrato[] };
  hoje?: string;
}

/** Tolerância para dizer que dois números "batem": R$ 1 ou 2% do maior (bases diferentes: competência × data do pagamento). */
const bate = (a: number, b: number, pct = 0.02) => Math.abs(a - b) <= Math.max(1, Math.max(Math.abs(a), Math.abs(b)) * pct);

function daObra(e: Entrada, obraId: string) {
  const f = (x: { obras: Rateio[] }) => fatia(x.obras, obraId);
  const noPeriodo = (p: ContaPagar | ContaReceber) => p.competencia >= e.de && p.competencia <= e.ate;
  const custos = e.fin.pagar.filter(p => realizada(p) && noPeriodo(p) && f(p) > 0);
  const receitas = e.fin.receber.filter(p => realizada(p) && noPeriodo(p) && f(p) > 0);
  return { f, custos, receitas };
}

function resumo(e: Entrada, obraId: string, nome: string): GastoRetornoObra {
  const hoje = e.hoje ?? new Date().toISOString().slice(0, 10);
  const { f, custos, receitas } = daObra(e, obraId);
  const gasto = soma(custos, p => p.valor * f(p));
  const receita = soma(receitas, p => p.valor * f(p));
  const pago = soma(custos, p => p.pago * f(p));
  const recebido = soma(receitas, p => p.recebido * f(p));
  const cat = new Map<CategoriaCusto, number>();
  for (const p of custos) {
    const planos = p.planos.length ? p.planos : [{ id: '', nome: '', pct: 100 }];
    const totalPct = planos.reduce((s, x) => s + (x.pct || 0), 0) || 100;
    for (const pl of planos) {
      const c = categoriaDoPlano(pl.nome);
      cat.set(c, (cat.get(c) ?? 0) + p.valor * f(p) * ((pl.pct || (100 / planos.length)) / totalPct));
    }
  }
  return {
    obraId, obra: nome,
    gasto, pago, aPagar: soma(custos, p => p.saldo * f(p)),
    receita, medido: soma(receitas.filter(p => p.origem === 'Medições'), p => p.valor * f(p)),
    recebido, aReceber: soma(receitas, p => p.saldo * f(p)),
    vencido: soma(receitas.filter(p => p.saldo > 0.005 && p.vencimento < hoje), p => p.saldo * f(p)),
    resultado: r2(receita - gasto),
    margem: receita > 0 ? r2(((receita - gasto) / receita) * 100) : null,
    caixa: r2(recebido - pago),
    categorias: CATEGORIAS.map(c => ({ categoria: c, valor: r2(cat.get(c) ?? 0), pct: gasto ? r2(((cat.get(c) ?? 0) / gasto) * 100) : 0 }))
      .filter(c => Math.abs(c.valor) >= 0.5).sort((a, b) => b.valor - a.valor),
  };
}

/** Os pontos que têm que bater, para a diretoria confiar no número. */
export function conferir(e: Entrada, obraId: string, r: GastoRetornoObra): ConferenciaItem[] {
  const { f, custos } = daObra(e, obraId);
  const itens: ConferenciaItem[] = [];
  const item = (x: Omit<ConferenciaItem, 'diferenca' | 'ok'>, ok: boolean) => itens.push({ ...x, a: r2(x.a), b: r2(x.b), diferenca: r2(x.a - x.b), ok });

  // 1) o que foi medido no contrato virou nota a receber (todas as datas: medição e nota caem em meses diferentes)
  const ct = e.contratos?.(obraId);
  const doCliente = new Set(ct?.contratos.filter(c => c.lado === 'cliente').map(c => c.chave) ?? []);
  if (doCliente.size) {
    const medidoContrato = soma(ct!.medicoes.filter(m => doCliente.has(m.contrato)), m => m.bruto);
    const notas = soma(e.fin.receber.filter(p => realizada(p) && p.origem === 'Medições' && f(p) > 0), p => p.valor * f(p));
    item({
      id: 'medicao-nota', titulo: 'Medição do contrato com o cliente × notas de medição a receber',
      rotuloA: 'Medido no contrato', a: medidoContrato, rotuloB: 'Notas emitidas', b: notas,
      explicacao: medidoContrato > notas
        ? 'Há medição que ainda não virou nota a receber (ou o financeiro ainda não trouxe a nota).'
        : 'Toda medição do contrato já virou nota a receber.',
    }, bate(medidoContrato, notas, 0.005));
  }

  // 2) pedidos de compra × títulos a pagar dos mesmos fornecedores nesta obra
  const cObra = e.compras.filter(c => c.obraId === obraId);
  if (cObra.length) {
    const fornecedores = new Set(cObra.map(c => c.fornecedorId));
    const pedidos = soma(cObra, c => c.valor);
    const titulos = soma(custos.filter(p => fornecedores.has(p.credorId)), p => p.valor * f(p));
    item({
      id: 'pedido-titulo', titulo: 'Pedidos de compra × contas a pagar dos mesmos fornecedores',
      rotuloA: 'Pedidos de compra', a: pedidos, rotuloB: 'Contas a pagar', b: titulos,
      explicacao: bate(pedidos, titulos, 0.05) ? 'O que foi pedido é o que está sendo cobrado.'
        : titulos > pedidos ? 'Os fornecedores cobraram mais do que os pedidos do período (frete, nota sem pedido ou pedido de outro período).'
        : 'Há pedido ainda não faturado (material a entregar ou nota a lançar).',
    }, bate(pedidos, titulos, 0.05));

    // 3) quanto do material passou por pedido de compra
    const materiais = r.categorias.find(c => c.categoria === 'Materiais')?.valor ?? 0;
    if (materiais > 0) {
      item({
        id: 'material-pedido', titulo: 'Material com pedido de compra × material no financeiro',
        rotuloA: 'Pedidos de compra', a: pedidos, rotuloB: 'Materiais no contas a pagar', b: materiais,
        explicacao: pedidos >= materiais * 0.7 ? 'A maior parte do material foi comprada com pedido.'
          : `Só ${Math.round((pedidos / materiais) * 100)}% do material passou por pedido de compra: o resto foi comprado sem pedido (ou o pedido é de outro período).`,
      }, pedidos >= materiais * 0.7);
    }
  }

  // 4) medições de fornecedores × contas a pagar desses credores
  const forn = ct?.contratos.filter(c => c.lado === 'fornecedor') ?? [];
  if (forn.length) {
    const chaves = new Set(forn.map(c => c.chave));
    const credores = new Set(forn.map(c => c.parteId));
    const medido = soma(ct!.medicoes.filter(m => chaves.has(m.contrato) && m.data >= e.de && m.data <= e.ate), m => m.bruto);
    const titulos = soma(custos.filter(p => credores.has(p.credorId)), p => p.valor * f(p));
    item({
      id: 'medicao-fornecedor', titulo: 'Medições de fornecedores e subempreiteiros × contas a pagar deles',
      rotuloA: 'Medido pelos fornecedores', a: medido, rotuloB: 'Contas a pagar', b: titulos,
      explicacao: bate(medido, titulos, 0.05) ? 'O que os fornecedores mediram é o que está sendo pago.'
        : 'Diferença entre o medido e o cobrado: veja os contratos internos (folha, equipamentos) e medições ainda sem título.',
    }, bate(medido, titulos, 0.05));
  }

  // 5) o que o financeiro diz que foi pago saiu do banco — ou foi compensado (encontro de contas na conta de retenção)
  const virtuais = new Set(e.fin.contas.filter(c => /reten[cç]/i.test(c.nome)).map(c => c.conta));
  const saidasDa = (virtual: boolean) => -soma(e.fin.movimentos.filter(m => m.valor < 0 && movimentoDeCaixa(m)
    && virtuais.has(m.conta) === virtual && fatia(m.obras, obraId) > 0), m => m.valor * fatia(m.obras, obraId));
  const banco = saidasDa(false), compensado = saidasDa(true);
  const pagoTotal = soma(e.fin.pagar.filter(p => realizada(p) && f(p) > 0), p => p.pago * f(p)); // todas as datas, como o banco
  if (pagoTotal > 0 || banco > 0) {
    item({
      id: 'pago-caixa', titulo: 'Pago no contas a pagar × saídas do banco',
      rotuloA: 'Pago', a: pagoTotal, rotuloB: compensado > 0.5 ? 'Saídas do banco + compensações' : 'Saídas do banco', b: banco + compensado,
      explicacao: (bate(pagoTotal, banco + compensado) ? 'O que consta como pago saiu do banco' : 'Há pagamento sem saída do banco correspondente')
        + (compensado > 0.5 ? `; R$ ${Math.round(compensado).toLocaleString('pt-BR')} foram compensados na conta de retenção (encontro de contas, sem sair dinheiro).` : '.'),
    }, bate(pagoTotal, banco + compensado));
  }
  return itens;
}

function detalhe(e: Entrada, obraId: string, nome: string): GastoRetornoDetalhe {
  const r = resumo(e, obraId, nome);
  const { f, custos, receitas } = daObra(e, obraId);
  const meses = new Map<string, { gasto: number; receita: number }>();
  const somar = (xs: (ContaPagar | ContaReceber)[], k: 'gasto' | 'receita') => xs.forEach(p => {
    const m = meses.get(p.competencia.slice(0, 7)) ?? { gasto: 0, receita: 0 };
    m[k] += p.valor * f(p);
    meses.set(p.competencia.slice(0, 7), m);
  });
  somar(custos, 'gasto');
  somar(receitas, 'receita');
  let acumulado = 0;
  const credores = new Map<string, { valor: number; cats: Map<CategoriaCusto, number> }>();
  for (const p of custos) {
    const x = credores.get(p.credor) ?? { valor: 0, cats: new Map() };
    x.valor += p.valor * f(p);
    const c = categoriaDoPlano(p.planos[0]?.nome ?? '');
    x.cats.set(c, (x.cats.get(c) ?? 0) + p.valor * f(p));
    credores.set(p.credor, x);
  }
  const ct = e.contratos?.(obraId);
  const cli = ct?.contratos.filter(c => c.lado === 'cliente') ?? [];
  const valor = soma(cli, c => c.valor), medidoCt = soma(cli, c => c.medido);
  return {
    ...r,
    contrato: cli.length ? { valor, medido: medidoCt, aMedir: r2(Math.max(0, valor - medidoCt)), pct: valor ? r2((medidoCt / valor) * 100) : null } : null,
    mensal: [...meses].sort(([a], [b]) => a.localeCompare(b))
      .map(([periodo, m]) => ({ periodo, gasto: r2(m.gasto), receita: r2(m.receita), acumulado: r2((acumulado += m.receita - m.gasto)) })),
    maioresDespesas: [...credores].sort((a, b) => b[1].valor - a[1].valor).slice(0, 10).map(([credor, x]) => ({
      credor: credor || '(sem credor)', valor: r2(x.valor), categoria: [...x.cats].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Outros',
    })),
    conferencia: conferir(e, obraId, r),
  };
}

export function gastoRetorno(e: Entrada): Omit<GastoRetornoResponse, 'mock' | 'aviso'> {
  const nomes = new Map(e.obras.map(o => [o.id, o.nome]));
  // obras com algum gasto ou receita no período (dentro do escopo, se houver)
  const ids = new Set<string>(e.obrasIds ?? []);
  if (!e.obrasIds) {
    for (const p of [...e.fin.pagar, ...e.fin.receber]) {
      if (!realizada(p) || p.competencia < e.de || p.competencia > e.ate) continue;
      for (const o of p.obras) { ids.add(o.id); if (!nomes.has(o.id) && o.nome) nomes.set(o.id, o.nome); }
    }
  }
  const obras = [...ids].map(id => resumo(e, id, nomes.get(id)?.trim() || `Obra ${id}`))
    .filter(o => o.gasto || o.receita).sort((a, b) => b.gasto - a.gasto);
  const t = { gasto: soma(obras, o => o.gasto), pago: soma(obras, o => o.pago), receita: soma(obras, o => o.receita), recebido: soma(obras, o => o.recebido) };
  return {
    de: e.de, ate: e.ate,
    total: { ...t, resultado: r2(t.receita - t.gasto), margem: t.receita > 0 ? r2(((t.receita - t.gasto) / t.receita) * 100) : null },
    obras,
    obra: e.obraId ? detalhe(e, e.obraId, nomes.get(e.obraId)?.trim() || `Obra ${e.obraId}`) : null,
  };
}
