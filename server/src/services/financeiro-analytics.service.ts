// Cálculos do módulo financeiro — funções puras sobre os dados normalizados.
// Filtro de obra: cada lançamento entra proporcional ao rateio da obra (ex.: título 60% obra A / 40% obra B).
import type {
  Agrupamento, ContaPagar, ContaReceber, DadosFinanceiros, DespesaObra, FinanceiroData, FinanceiroObra, FiltrosFinanceiro,
  MedidoCusto, MovimentoBancario, ParcelaResumo, PontoFinanceiro, Rateio, Titulo, TituloInfo, TotalParceiro, TotalPlano,
} from '../types';

const r2 = (n: number) => Math.round(n * 100) / 100;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const SEM_OBRA = { id: '', nome: 'Sem obra' };

/** Parte do lançamento que pertence à obra (0–1). Sem filtro = 1. Com várias obras, soma o rateio delas. */
export function fatia(obras: Rateio[], obraId?: string, obrasIds?: string[]): number {
  const ids = obraId ? [obraId] : obrasIds;
  if (!ids) return 1;
  const o = obras.filter(x => ids.includes(x.id));
  if (!o.length) return 0;
  const pct = o.reduce((s, x) => s + x.pct, 0);
  return pct > 0 ? Math.min(1, pct / 100) : obras.length === 1 && !!obraId ? 1 : 0;
}

/** Distribui o lançamento entre as obras do rateio (sem rateio = "Sem obra"). */
export function partes(obras: Rateio[]): { id: string; nome: string; f: number }[] {
  if (!obras.length) return [{ ...SEM_OBRA, f: 1 }];
  const total = obras.reduce((s, x) => s + x.pct, 0);
  const l = obras.map(o => ({ id: o.id, nome: o.nome || `Obra ${o.id}`, f: total > 0 ? o.pct / 100 : 1 / obras.length }));
  // rateio parcial: o que não foi para nenhuma obra aparece como "Sem obra" (a soma por obra bate com o total)
  return total > 0 && total < 99.99 ? [...l, { ...SEM_OBRA, f: (100 - total) / 100 }] : l;
}

/** Chave do período: AAAA-MM (mês) ou a segunda-feira da semana (AAAA-MM-DD). */
export function periodo(data: string, agrupar: Agrupamento): string {
  if (agrupar === 'mes') return data.slice(0, 7);
  const d = new Date(data + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return iso(d);
}

/** Todos os períodos entre de e ate (inclusive), para o gráfico não pular meses/semanas vazios. */
export function periodos(de: string, ate: string, agrupar: Agrupamento): string[] {
  const out: string[] = [];
  const inicio = agrupar === 'mes' ? `${de.slice(0, 7)}-01` : periodo(de, agrupar);
  const d = new Date(inicio + 'T00:00:00Z');
  const fim = periodo(ate, agrupar);
  while (out.length < 400) { // trava de segurança (~7 anos de semanas)
    const k = periodo(iso(d), agrupar);
    if (k > fim) break;
    out.push(k);
    if (agrupar === 'mes') d.setUTCMonth(d.getUTCMonth() + 1); else d.setUTCDate(d.getUTCDate() + 7);
  }
  return out;
}

const vencida = (p: { saldo: number; vencimento: string }, hoje: string) => p.saldo > 0.005 && p.vencimento < hoje;

type Parcela = ContaPagar | ContaReceber;
// GREC = guia de imposto a recuperar: é o imposto retido na própria nota, lançado de novo como crédito (não é outra receita)
const creditoDeImposto = (p: Parcela) => p.documentoTipo?.trim() === 'GREC';
/** Conta de verdade: fora as previsões, as guias de imposto retido e o que foi baixado inteiro sem dinheiro. */
export const realizada = (p: Parcela) => !p.previsao && !creditoDeImposto(p) && (p.valor > 0.005 || p.saldo > 0.005);
/** Previsão que ainda não virou nota nem medição. */
export const prevista = (p: Parcela) => !!p.previsao && p.saldo > 0.005;
/** Transferência entre contas da empresa e reapropriação não são entrada nem saída de dinheiro. */
export const movimentoDeCaixa = (m: MovimentoBancario) => !/^(transf|reaprop)/i.test(m.operacao);

function parceiros<T extends ContaPagar | ContaReceber>(l: T[], nome: (x: T) => string, obraId: string | undefined, obrasIds: string[] | undefined, hoje: string): TotalParceiro[] {
  const m = new Map<string, TotalParceiro>();
  for (const p of l) {
    const f = fatia(p.obras, obraId, obrasIds);
    const k = nome(p) || '—';
    const t = m.get(k) ?? { nome: k, total: 0, aberto: 0, vencido: 0, parcelas: 0 };
    t.total += p.valor * f; t.aberto += p.saldo * f; t.parcelas++;
    if (vencida(p, hoje)) t.vencido += p.saldo * f;
    m.set(k, t);
  }
  return [...m.values()].map(t => ({ ...t, total: r2(t.total), aberto: r2(t.aberto), vencido: r2(t.vencido) }))
    .sort((a, b) => b.aberto - a.aberto || b.total - a.total).slice(0, 10);
}

function planos(movs: MovimentoBancario[], obraId?: string, obrasIds?: string[]): TotalPlano[] {
  const m = new Map<string, TotalPlano>();
  for (const mv of movs) {
    const f = fatia(mv.obras, obraId, obrasIds);
    const ps = mv.planos.length ? mv.planos : [{ id: '', nome: 'Sem plano financeiro', pct: 100 }];
    const total = ps.reduce((s, x) => s + x.pct, 0);
    for (const p of ps) {
      const v = mv.valor * f * (total > 0 ? p.pct / total : 1 / ps.length);
      const t = m.get(p.nome) ?? { plano: p.nome || p.id, entradas: 0, saidas: 0 };
      if (v >= 0) t.entradas += v; else t.saidas -= v;
      m.set(p.nome, t);
    }
  }
  return [...m.values()].map(t => ({ ...t, entradas: r2(t.entradas), saidas: r2(t.saidas) }))
    .sort((a, b) => b.saidas + b.entradas - (a.saidas + a.entradas)).slice(0, 12);
}

function resumoParcela(tipo: ParcelaResumo['tipo'], p: ContaPagar | ContaReceber, f: number): ParcelaResumo {
  return {
    tipo, parceiro: 'credor' in p ? p.credor : p.cliente, documento: p.documento,
    obra: [...new Set(p.obras.filter(o => o.nome.trim()).map(o => (o.id ? `${o.id} · ${o.nome.trim()}` : o.nome.trim())))].join(', ') || '—',
    vencimento: p.vencimento, valor: r2(p.valor * f), saldo: r2(p.saldo * f), situacao: p.situacao,
  };
}

/**
 * Títulos (como no cadastro de títulos do Sienge): agrupa as parcelas pelo título.
 * Entram os títulos com alguma parcela vencendo no período; totais consideram todas as parcelas sincronizadas do título
 * e, quando o REST do título foi sincronizado, valor total, nº de parcelas e observação vêm dele.
 */
export function agruparTitulos<T extends ContaPagar | ContaReceber>(
  todas: T[], noPeriodo: Set<string>, infos: Map<string, TituloInfo>, hoje: string,
): Titulo[] {
  const grupos = new Map<string, T[]>();
  for (const p of todas) if (noPeriodo.has(p.tituloId)) {
    const g = grupos.get(p.tituloId);
    if (g) g.push(p); else grupos.set(p.tituloId, [p]);
  }
  return [...grupos].map(([tituloId, ps]): Titulo => {
    const p0 = ps[0];
    const info = infos.get(tituloId);
    const pagar = 'credor' in p0;
    const saldo = ps.reduce((s, p) => s + p.saldo, 0);
    const abertas = ps.filter(p => p.saldo > 0.005).map(p => p.vencimento).sort();
    const quitado = ps.reduce((s, p) => s + ('pago' in p ? p.pago : p.recebido), 0);
    // "1/3" (parâmetro 651 do Sienge) já diz o total de parcelas do título
    const totalPorNumero = Math.max(0, ...ps.map(p => ('parcelaNumero' in p ? Number(p.parcelaNumero.split('/')[1]) || 0 : 0)));
    return {
      tipo: pagar ? 'pagar' : 'receber',
      tituloId,
      documentoTipo: p0.documentoTipo, documentoNome: p0.documentoNome, numeroDocumento: p0.numeroDocumento,
      empresa: p0.empresa,
      parceiroId: 'credor' in p0 ? p0.credorId : p0.clienteId, parceiro: 'credor' in p0 ? p0.credor : p0.cliente,
      emissao: p0.emissao, competencia: p0.competencia,
      valorTotal: r2(info?.valorTotal || ps.reduce((s, p) => s + p.valor, 0)),
      desconto: r2(info?.desconto || ps.reduce((s, p) => s + p.desconto, 0)),
      impostos: r2(ps.reduce((s, p) => s + p.impostos, 0)),
      parcelas: info?.parcelas || totalPorNumero || ps.length,
      parcelasQuitadas: ps.filter(p => p.saldo <= 0.005).length,
      quitado: r2(quitado), saldo: r2(saldo),
      proximoVencimento: abertas[0] ?? null,
      situacao: saldo <= 0.005 ? 'quitada' : abertas.some(v => v < hoje) ? 'vencida' : 'aberta',
      autorizado: ps.every(p => !('autorizada' in p) || p.autorizada),
      apropriacoes: p0.apropriacoes, obras: p0.obras,
      observacao: info?.observacao ?? '',
      origem: info?.origem || ('origem' in p0 ? p0.origem : ''),
      pedidoCompra: info?.pedidoCompra ?? '', contrato: info?.contrato ?? '',
      unidade: 'unidade' in p0 ? p0.unidade : '', condicao: 'condicao' in p0 ? p0.condicao : '',
    };
  }).sort((a, b) => b.emissao.localeCompare(a.emissao) || Number(b.tituloId) - Number(a.tituloId));
}

/** Medições faturadas ao cliente × custo da obra, pela competência. Recebe o financeiro inteiro (não só o do vencimento). */
export function medidoCusto(d: DadosFinanceiros, obraId: string, from: string, to: string, hoje = iso(new Date())): MedidoCusto {
  const vale = (p: Parcela) => realizada(p) && p.competencia >= from && p.competencia <= to && fatia(p.obras, obraId) > 0;
  const f = (p: Parcela) => fatia(p.obras, obraId);
  const medicoes = d.receber.filter(p => p.origem === 'Medições' && vale(p));
  const custos = d.pagar.filter(vale);
  const soma = <T extends Parcela>(l: T[], v: (p: T) => number) => r2(l.reduce((s, p) => s + v(p) * f(p), 0));
  const meses = new Map<string, { medido: number; custo: number }>();
  const somarNoMes = (l: Parcela[], campo: 'medido' | 'custo') => {
    for (const p of l) {
      const k = p.competencia.slice(0, 7);
      const m = meses.get(k) ?? { medido: 0, custo: 0 };
      m[campo] += p.valor * f(p);
      meses.set(k, m);
    }
  };
  somarNoMes(medicoes, 'medido');
  somarNoMes(custos, 'custo');
  return {
    medido: soma(medicoes, p => p.valor), custo: soma(custos, p => p.valor),
    impostos: soma(medicoes, p => p.impostos), recebido: soma(medicoes, p => p.recebido),
    vencido: soma(medicoes.filter(p => vencida(p, hoje)), p => p.saldo),
    meses: [...meses].sort(([a], [b]) => a.localeCompare(b)).map(([periodo, m]) => ({ periodo, medido: r2(m.medido), custo: r2(m.custo) })),
    medicoes: medicoes.map(p => ({
      documento: p.documento.replace(/\s+/g, ' '), cliente: p.cliente, competencia: p.competencia, vencimento: p.vencimento,
      valor: r2(p.valor * f(p)), impostos: r2(p.impostos * f(p)), recebido: r2(p.recebido * f(p)), saldo: r2(p.saldo * f(p)),
      situacao: p.saldo <= 0.005 ? 'quitada' as const : vencida(p, hoje) ? 'vencida' as const : 'aberta' as const,
    })).sort((a, b) => a.competencia.localeCompare(b.competencia) || a.documento.localeCompare(b.documento)),
  };
}

export const FinanceiroAnalytics = {
  dashboard(d: DadosFinanceiros, { from, to, obraId, obrasIds, agrupar }: FiltrosFinanceiro, hoje = iso(new Date())): FinanceiroData {
    const noPeriodo = (data: string) => data >= from && data <= to;
    const daObra = <T extends { obras: Rateio[] }>(x: T) => fatia(x.obras, obraId, obrasIds) > 0;
    const contasPagar = d.pagar.filter(p => realizada(p) && daObra(p));
    const contasReceber = d.receber.filter(p => realizada(p) && daObra(p));
    const pagar = contasPagar.filter(p => noPeriodo(p.vencimento));
    const receber = contasReceber.filter(p => noPeriodo(p.vencimento));
    const previstoPagar = d.pagar.filter(p => prevista(p) && daObra(p) && noPeriodo(p.vencimento));
    const previstoReceber = d.receber.filter(p => prevista(p) && daObra(p) && noPeriodo(p.vencimento));
    // caixa de retenção/compensação é conta de controle: nada entra nem sai de banco por ela
    const virtuais = new Set(d.contas.filter(c => /reten[cç]/i.test(c.nome)).map(c => c.conta));
    const movs = d.movimentos.filter(m => noPeriodo(m.data) && daObra(m) && movimentoDeCaixa(m) && !virtuais.has(m.conta));
    const f = (x: { obras: Rateio[] }) => fatia(x.obras, obraId, obrasIds);
    const naLista = (id: string) => (obraId ? id === obraId : !obrasIds || obrasIds.includes(id));

    // série por mês/semana
    const ks = periodos(from, to, agrupar);
    const serie = new Map<string, PontoFinanceiro>(ks.map(k => [k, {
      periodo: k, aPagar: 0, pago: 0, aReceber: 0, recebido: 0, entradas: 0, saidas: 0, saldoAcumulado: 0,
    }]));
    const ponto = (data: string) => serie.get(periodo(data, agrupar));
    for (const p of pagar) { const s = ponto(p.vencimento); if (s) { s.aPagar += p.valor * f(p); s.pago += p.pago * f(p); } }
    for (const p of receber) { const s = ponto(p.vencimento); if (s) { s.aReceber += p.valor * f(p); s.recebido += p.recebido * f(p); } }
    for (const m of movs) {
      const s = ponto(m.data);
      if (!s) continue;
      const v = m.valor * f(m);
      if (v >= 0) s.entradas += v; else s.saidas -= v;
    }
    // nos períodos à frente, o que se espera pagar e receber inclui as previsões em aberto
    const agora = periodo(hoje, agrupar);
    for (const p of previstoPagar) { const s = ponto(p.vencimento); if (s && s.periodo > agora) s.aPagar += p.saldo * f(p); }
    for (const p of previstoReceber) { const s = ponto(p.vencimento); if (s && s.periodo > agora) s.aReceber += p.saldo * f(p); }
    let acum = 0;
    const pontos = [...serie.values()].map(s => {
      acum += s.entradas - s.saidas;
      return {
        periodo: s.periodo, aPagar: r2(s.aPagar), pago: r2(s.pago), aReceber: r2(s.aReceber), recebido: r2(s.recebido),
        entradas: r2(s.entradas), saidas: r2(s.saidas), saldoAcumulado: r2(acum),
      };
    });

    // geral: totais do período
    const soma = <T>(l: T[], fn: (x: T) => number) => r2(l.reduce((a, x) => a + fn(x), 0));
    const entradas = soma(movs, m => Math.max(0, m.valor) * f(m));
    const saidas = soma(movs, m => Math.max(0, -m.valor) * f(m));

    // por obra (todas as obras, mesmo com filtro de período)
    const obras = new Map<string, FinanceiroObra>();
    const linha = (o: { id: string; nome: string }) => {
      let l = obras.get(o.id);
      if (!l) obras.set(o.id, l = {
        obraId: o.id, obra: o.nome, aPagar: 0, pagarAberto: 0, pagarVencido: 0, pago: 0,
        aReceber: 0, receberAberto: 0, receberVencido: 0, recebido: 0, entradas: 0, saidas: 0, resultado: 0,
        pagarPrevisto: 0, receberPrevisto: 0,
      });
      return l;
    };
    // despesas por obra abertas pelo plano financeiro (rateio da obra × rateio do plano)
    const despesas = new Map<string, { obra: string; planos: Map<string, number> }>();
    for (const p of pagar) for (const o of partes(p.obras)) {
      const l = linha(o);
      l.aPagar += p.valor * o.f; l.pagarAberto += p.saldo * o.f; l.pago += p.pago * o.f;
      if (vencida(p, hoje)) l.pagarVencido += p.saldo * o.f;
      const d = despesas.get(o.id) ?? { obra: o.nome, planos: new Map<string, number>() };
      const ps = p.planos.length ? p.planos : [{ id: '', nome: 'Sem plano financeiro', pct: 100 }];
      const totalPct = ps.reduce((s, x) => s + x.pct, 0);
      for (const pl of ps) {
        const nome = pl.nome || pl.id;
        d.planos.set(nome, (d.planos.get(nome) ?? 0) + p.valor * o.f * (totalPct > 0 ? pl.pct / totalPct : 1 / ps.length));
      }
      despesas.set(o.id, d);
    }
    for (const p of receber) for (const o of partes(p.obras)) {
      const l = linha(o);
      l.aReceber += p.valor * o.f; l.receberAberto += p.saldo * o.f; l.recebido += p.recebido * o.f;
      if (vencida(p, hoje)) l.receberVencido += p.saldo * o.f;
    }
    for (const p of previstoPagar) for (const o of partes(p.obras)) linha(o).pagarPrevisto += p.saldo * o.f;
    for (const p of previstoReceber) for (const o of partes(p.obras)) linha(o).receberPrevisto += p.saldo * o.f;
    for (const m of movs) for (const o of partes(m.obras)) {
      const l = linha(o);
      if (m.valor >= 0) l.entradas += m.valor * o.f; else l.saidas -= m.valor * o.f;
    }
    const porObra = [...obras.values()]
      .filter(l => naLista(l.obraId))
      .map(l => ({
        ...l, aPagar: r2(l.aPagar), pagarAberto: r2(l.pagarAberto), pagarVencido: r2(l.pagarVencido), pago: r2(l.pago),
        aReceber: r2(l.aReceber), receberAberto: r2(l.receberAberto), receberVencido: r2(l.receberVencido), recebido: r2(l.recebido),
        entradas: r2(l.entradas), saidas: r2(l.saidas), resultado: r2(l.entradas - l.saidas),
        pagarPrevisto: r2(l.pagarPrevisto), receberPrevisto: r2(l.receberPrevisto),
      }))
      .sort((a, b) => b.aPagar + b.aReceber - (a.aPagar + a.aReceber));
    const despesasObra: DespesaObra[] = [...despesas]
      .filter(([id]) => naLista(id))
      .map(([id, d]) => {
        const planosObra = [...d.planos].map(([plano, valor]) => ({ plano, valor: r2(valor) })).sort((a, b) => b.valor - a.valor);
        return { obraId: id, obra: d.obra, total: r2(planosObra.reduce((s, x) => s + x.valor, 0)), planos: planosObra };
      })
      .sort((a, b) => b.total - a.total);

    // parcelas em destaque: vencidas (do período) e próximos 30 dias (independe do período)
    const em30 = iso(new Date(Date.parse(hoje + 'T00:00:00Z') + 30 * 864e5));
    const todas = [
      ...contasPagar.map(p => ({ tipo: 'pagar' as const, p })),
      ...contasReceber.map(p => ({ tipo: 'receber' as const, p })),
    ];
    const vencidas = todas.filter(({ p }) => noPeriodo(p.vencimento) && vencida(p, hoje))
      .map(({ tipo, p }) => resumoParcela(tipo, { ...p, situacao: 'vencida' }, f(p)))
      .sort((a, b) => b.saldo - a.saldo).slice(0, 15);
    const proximos = todas.filter(({ p }) => p.saldo > 0.005 && p.vencimento >= hoje && p.vencimento <= em30)
      .map(({ tipo, p }) => resumoParcela(tipo, p, f(p)))
      .sort((a, b) => a.vencimento.localeCompare(b.vencimento)).slice(0, 20);

    const contas = new Map(d.contas.map(c => [c.conta, c]));
    const saldos = d.saldos.map(s => ({
      ...s, nome: contas.get(s.conta)?.nome ?? s.conta, banco: contas.get(s.conta)?.banco ?? '', empresa: contas.get(s.conta)?.empresa ?? '',
    })).sort((a, b) => b.saldo - a.saldo);

    return {
      resumo: {
        aPagar: soma(pagar, p => p.valor * f(p)), pago: soma(pagar, p => p.pago * f(p)),
        pagarAberto: soma(pagar, p => p.saldo * f(p)), pagarVencido: soma(pagar.filter(p => vencida(p, hoje)), p => p.saldo * f(p)),
        parcelasPagar: pagar.length,
        pagarPrevisto: soma(previstoPagar, p => p.saldo * f(p)), receberPrevisto: soma(previstoReceber, p => p.saldo * f(p)),
        aReceber: soma(receber, p => p.valor * f(p)), recebido: soma(receber, p => p.recebido * f(p)),
        receberAberto: soma(receber, p => p.saldo * f(p)), receberVencido: soma(receber.filter(p => vencida(p, hoje)), p => p.saldo * f(p)),
        parcelasReceber: receber.length,
        entradas, saidas, resultadoCaixa: r2(entradas - saidas),
        saldoBancos: obraId || obrasIds ? null : soma(d.saldos, s => s.saldo),
      },
      serie: pontos,
      porObra,
      despesasObra,
      credores: parceiros(pagar, p => p.credor, obraId, obrasIds, hoje),
      clientes: parceiros(receber, p => p.cliente, obraId, obrasIds, hoje),
      planos: planos(movs, obraId, obrasIds),
      vencidas,
      proximos,
      saldos,
      movimentos: [...movs].sort((a, b) => b.data.localeCompare(a.data)).slice(0, 30),
      titulosPagar: agruparTitulos(contasPagar, new Set(pagar.map(p => p.tituloId)),
        new Map(d.titulos.map(t => [t.id, t])), hoje).slice(0, 300),
      titulosReceber: agruparTitulos(contasReceber, new Set(receber.map(p => p.tituloId)),
        new Map(d.titulosReceber.map(t => [t.id, t])), hoje).slice(0, 300),
    };
  },
};
