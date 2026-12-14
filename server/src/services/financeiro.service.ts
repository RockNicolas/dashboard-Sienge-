// Módulo financeiro do Sienge: contas a pagar, contas a receber, caixa e bancos.
// Campos conforme as especificações oficiais (https://api.sienge.com.br/docs/yaml-files/*.yaml):
//   bulk-data-outcome-v1, bulk-data-income-v1, bulk-data-bank-movement-v1, checking-accounts-v1, accounts-balances-v1,
//   bill-debt-v1 (/bills: dados do título que o bulk de parcelas não traz).
// Os bulk-data trazem o período inteiro em 1 requisição (cota BULK separada da REST: 10/dia no plano Free).
// Se algum campo vier diferente no seu tenant, ajuste só as funções `normalizar*`.
import type {
  Apropriacao, ContaCorrente, ContaPagar, ContaReceber, DadosFinanceiros, MovimentoBancario, Rateio, SaldoConta, SituacaoParcela,
  TituloInfo,
} from '../types';
import { ConfigService, type SiengeCfg } from './config.service';
import { FinanceiroModel } from '../models/FinanceiroModel';
import { QuotaService } from './quota.service';
import { bulkUrl, get, listarTudo } from './sienge.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

// Indexador de correção exigido pelo /outcome. 0 = "REAL" (sem correção), como aparece nas parcelas do Sienge.
const INDEXADOR_SEM_CORRECAO = 0;

const num = (v: unknown) => (v == null ? 0 : Number(v));
const dia = (v: unknown) => String(v ?? '').slice(0, 10);
const txt = (v: unknown) => (v == null ? '' : String(v));
const id = (v: unknown) => (v == null ? '' : String(v));
const lista = (v: unknown): Raw[] => (Array.isArray(v) ? v : []);
const somar = (xs: Raw[], campo: string) => xs.reduce((s, x) => s + num(x[campo]), 0);
const ultimaData = (xs: Raw[]) => xs.map(x => dia(x.paymentDate)).filter(Boolean).sort().at(-1) ?? null;
const r2 = (n: number) => Math.round(n * 100) / 100;

// Baixas que não movem dinheiro: a previsão substituída pela nota, o título cancelado, devolvido ou distratado e o abatimento de
// adiantamento (o dinheiro já saiu no próprio adiantamento). Contar essas baixas somaria a mesma despesa duas vezes.
const BAIXA_SEM_DINHEIRO = /substitui|cancelamento|abatimento de adiantamento|devolu|distrato/i;
function baixas(parcela: Raw, lancamentos: Raw[]) {
  const semDinheiro = (x: Raw) => BAIXA_SEM_DINHEIRO.test(txt(x.operationTypeName));
  const reais = lancamentos.filter(x => !semDinheiro(x));
  return {
    valor: r2(Math.max(0, num(parcela.originalAmount) - somar(lancamentos.filter(semDinheiro), 'netAmount'))),
    reais,
    dinheiro: r2(somar(reais, 'netAmount')),
  };
}

function situacao(saldo: number, vencimento: string, hoje: string): SituacaoParcela {
  if (saldo <= 0.005) return 'quitada';
  return vencimento && vencimento < hoje ? 'vencida' : 'aberta';
}

const rateio = (xs: Raw[], campoId: string, campoNome: string, campoPct: string): Rateio[] =>
  xs.filter(x => x[campoId] != null).map(x => ({ id: id(x[campoId]), nome: txt(x[campoNome]), pct: num(x[campoPct]) }));

const documento = (r: Raw, numero = r.documentNumber) => [txt(r.documentIdentificationId), txt(numero)].filter(Boolean).join(' ');

const centrosCusto = (categorias: Raw[]) => rateio(categorias, 'costCenterId', 'costCenterName', 'financialCategoryRate');

// Obra: usa a apropriação por obra quando o Sienge manda; senão o centro de custo (no Sienge cada obra costuma ter o seu).
// Apropriação por obra parcial (ex.: 60% em obras e 40% no ADM central): o que falta entra pelos centros de custo que
// não são obra; se eles não fecharem a conta, como "Sem obra" — assim a soma por obra bate com o total do título.
function obrasOuCentros(obras: Rateio[], categorias: Raw[]): Rateio[] {
  const centros = centrosCusto(categorias);
  if (!obras.length) return centros;
  const soma = obras.reduce((s, o) => s + o.pct, 0);
  if (soma <= 0 || soma >= 99.99) return obras;
  const falta = 100 - soma;
  const resto = centros.filter(c => !obras.some(o => o.id === c.id));
  const somaResto = resto.reduce((s, c) => s + c.pct, 0);
  return Math.abs(somaResto - falta) < 0.5 ? [...obras, ...resto] : [...obras, { id: '', nome: 'Sem obra', pct: falta }];
}

// cada linha de categoria do Sienge já junta centro de custo + plano financeiro + percentual
const apropriacoes = (categorias: Raw[]): Apropriacao[] => categorias.map(c => ({
  centroCustoId: id(c.costCenterId), centroCusto: txt(c.costCenterName),
  planoId: id(c.financialCategoryId), plano: txt(c.financialCategoryName),
  pct: num(c.financialCategoryRate),
}));

function parcelaBase(r: Raw, categorias: Raw[], obras: Rateio[], hoje: string) {
  const saldo = num(r.balanceAmount);
  const vencimento = dia(r.dueDate);
  return {
    empresaId: id(r.companyId), empresa: txt(r.companyName),
    tituloId: id(r.billId), parcelaId: id(r.installmentId),
    documento: documento(r),
    documentoTipo: txt(r.documentIdentificationId), documentoNome: txt(r.documentIdentificationName),
    numeroDocumento: txt(r.documentNumber),
    emissao: dia(r.issueDate), vencimento, competencia: dia(r.billDate),
    dataBase: dia(r.installmentBaseDate), indexador: txt(r.indexerName),
    valor: num(r.originalAmount), desconto: num(r.discountAmount), impostos: num(r.taxAmount), saldo,
    situacao: situacao(saldo, vencimento, hoje),
    apropriacoes: apropriacoes(categorias),
    planos: rateio(categorias, 'financialCategoryId', 'financialCategoryName', 'financialCategoryRate'),
    centrosCusto: centrosCusto(categorias),
    obras: obrasOuCentros(obras, categorias),
  };
}

export function normalizarContaPagar(r: Raw, hoje: string): ContaPagar {
  const b = baixas(r, lista(r.payments));
  const obras = rateio(lista(r.buildingsCosts), 'buildingId', 'buildingName', 'rate');
  return {
    ...parcelaBase(r, lista(r.paymentsCategories), obras, hoje),
    credorId: id(r.creditorId), credor: txt(r.creditorName),
    valor: b.valor,
    previsao: r.forecastDocument === 'S',
    pago: b.dinheiro,
    ultimoPagamento: ultimaData(b.reais),
    autorizada: r.authorizationStatus === 'S',
  };
}

// originId do /income (bulk-data-income-v1)
const ORIGENS_RECEBER: Record<string, string> = {
  CR: 'Contas a Receber', CO: 'Comercial', ME: 'Medições', CA: 'Contrapartida', CI: 'Controle de Investidores',
  AR: 'Administração de Obras', SC: 'Condomínios', LO: 'Locações', NE: 'Nota Fiscal Eletrônica',
  NS: 'Nota Fiscal de Serviço Eletrônica', AC: 'Administração de Compras', NF: 'Solicitação de Nota Fiscal',
};

// O /income não traz apropriação por obra: a obra sai do centro de custo das categorias (confirmar no tenant).
export function normalizarContaReceber(r: Raw, hoje: string): ContaReceber {
  const b = baixas(r, lista(r.receipts));
  return {
    ...parcelaBase(r, lista(r.receiptsCategories), [], hoje),
    clienteId: id(r.clientId), cliente: txt(r.clientName),
    valor: b.valor,
    previsao: r.documentForecast === 'S' || r.forecastDocument === 'S',
    recebido: b.dinheiro,
    ultimoRecebimento: ultimaData(b.reais),
    inadimplencia: txt(r.defaulterSituation),
    unidade: txt(r.mainUnit),
    origem: ORIGENS_RECEBER[txt(r.originId)] ?? txt(r.originId),
    condicao: txt(r.paymentTerm?.id ?? r.paymentTerm),
    parcelaNumero: txt(r.installmentNumber ?? r.installmentId),
  };
}

// bankMovementOperationType: 'E' = entrada, 'S' = saída (conferido com dados reais). O valor vem positivo; negativo é
// estorno, que tem o efeito contrário (estorno de saída = dinheiro voltando). Por isso a saída só inverte o sinal.
const ehSaida = (tipo: unknown) => /^(d|s)/i.test(txt(tipo));

export function normalizarMovimento(r: Raw): MovimentoBancario {
  const v = num(r.bankMovementAmount);
  const categorias = lista(r.financialCategories);
  // "buldingCosts" é a grafia da própria especificação do Sienge
  const obras = rateio(lista(r.buldingCosts ?? r.buildingsCosts), 'buildingId', 'name', 'rate');
  return {
    id: id(r.bankMovementId),
    data: dia(r.bankMovementDate),
    empresaId: id(r.companyId), empresa: txt(r.companyName),
    conta: txt(r.accountNumber),
    valor: ehSaida(r.bankMovementOperationType) ? -v : v,
    operacao: txt(r.bankMovementOperationName),
    historico: txt(r.bankMovementHistoricName),
    conciliado: r.bankMovementReconcile === 'S',
    tituloId: r.billId != null ? id(r.billId) : null,
    parceiro: txt(r.creditorName || r.clientName),
    planos: rateio(categorias, 'financialCategoryId', 'financialCategoryName', 'financialCategoryRate'),
    obras: obrasOuCentros(obras, categorias),
  };
}

export function normalizarContaCorrente(r: Raw): ContaCorrente {
  return {
    conta: txt(r.accountNumber), nome: txt(r.accountName),
    banco: txt(r.bankName), agencia: txt(r.agencyNumber),
    tipo: txt(r.accountType?.description ?? r.accountType),
    empresaId: id(r.companyId), empresa: txt(r.companyName),
    ativa: r.accountStatus !== 'DISABLED',
  };
}

// originId do /bills (bill-debt-v1)
const ORIGENS: Record<string, string> = {
  AC: 'Administração de Compras', RA: 'Administração de Obras', AI: 'Apuração de Impostos', CO: 'Comercial',
  CF: 'Conhecimento de Frete', CP: 'Contas a Pagar', ME: 'Contratos e Medições', MO: 'Controle de Mão de Obra',
  DV: 'Devolução de Nota Fiscal', RF: 'Financiamento Bancário', FP: 'Folha de Pagamento', FE: 'Frota de Equipamentos',
  GI: 'Guia de Impostos', LO: 'Locação de Imóveis', SE: 'Sistemas Externos',
};

export function normalizarTitulo(r: Raw): TituloInfo {
  return {
    id: id(r.id),
    observacao: txt(r.notes).trim(),
    valorTotal: num(r.totalInvoiceAmount),
    desconto: num(r.discount),
    parcelas: num(r.installmentsNumber),
    pedidoCompra: txt(r.formattedPurchaseOrderId || r.purchaseOrderId),
    contrato: txt(r.contractNumber),
    origem: ORIGENS[txt(r.originId)] ?? txt(r.originId),
  };
}

/** Título a receber do REST /accounts-receivable/receivable-bills (só ele traz a observação). */
export function normalizarTituloReceber(r: Raw): TituloInfo {
  return {
    id: id(r.receivableBillId),
    observacao: txt(r.note).trim(),
    valorTotal: num(r.receivableBillValue),
    desconto: 0, parcelas: 0, pedidoCompra: '', contrato: '', origem: '',
  };
}

export function normalizarSaldo(r: Raw): SaldoConta {
  return {
    conta: txt(r.accountNumber), empresaId: id(r.companyId),
    data: dia(r.balanceDate),
    saldo: num(r.amount), conciliado: num(r.reconciledAmount),
  };
}

const hojeIso = () => iso(new Date());

async function bulk(cfg: SiengeCfg, path: string, params: Record<string, string | number>): Promise<Raw[]> {
  const j = await get(cfg, path, params, bulkUrl(cfg));
  return lista(j.data);
}

/** Requisições bulk-data gastas por sincronização completa (a pagar, a receber, movimentos). */
export const BULK_POR_SYNC = 3;

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Janela fixa sincronizada (não depende do filtro da tela, para não gastar cota a cada mudança de período):
 * vencimentos de 12 meses atrás até 6 meses à frente; movimentos de 12 meses atrás até hoje;
 * títulos (/bills, filtra por emissão) dos últimos 2 meses (os demais ficam com o valor somado das parcelas).
 */
export function janelaFinanceira(hoje = new Date()) {
  const vencDe = iso(new Date(Date.UTC(hoje.getFullYear(), hoje.getMonth() - 12, 1)));
  const vencAte = iso(new Date(Date.UTC(hoje.getFullYear(), hoje.getMonth() + 7, 0)));
  // títulos: só os emitidos nos últimos 2 meses (com volume real, 15 meses passaria de 50 páginas e acabaria a cota REST)
  const titDe = iso(new Date(Date.UTC(hoje.getFullYear(), hoje.getMonth() - 2, 1)));
  return { vencDe, vencAte, movDe: vencDe, movAte: iso(hoje), titDe, titAte: iso(hoje) };
}

// /bills é REST paginado (200 por página): só busca se sobrar folga na cota do dia
const FOLGA_REST_TITULOS = 15;

export interface CargaFinanceira {
  dados: Partial<Omit<DadosFinanceiros, 'obras'>>;
  erros: string[];   // módulos que falharam (o resto é gravado mesmo assim)
}

export const FinanceiroService = {
  /** Busca os três módulos de forma independente: se um falhar, os outros seguem. */
  async sincronizar(j = janelaFinanceira(), cfg = ConfigService.efetiva()): Promise<CargaFinanceira> {
    const dados: CargaFinanceira['dados'] = {};
    const erros: string[] = [];
    const tentar = async <K extends keyof CargaFinanceira['dados']>(nome: string, k: K, fn: () => Promise<CargaFinanceira['dados'][K]>) => {
      // erro (inclusive cota) só invalida o próprio módulo: o que já veio é gravado
      try { dados[k] = await fn(); } catch (e) {
        console.warn(`[financeiro] ${nome}:`, (e as Error).message);
        erros.push(`${nome}: ${(e as Error).message.slice(0, 160)}`);
      }
    };
    // em sequência: o bulk-data aceita só 20 requisições por minuto
    await tentar('Contas a pagar', 'pagar', () => this.contasPagar(j.vencDe, j.vencAte, cfg));
    await tentar('Contas a receber', 'receber', () => this.contasReceber(j.vencDe, j.vencAte, cfg));
    await tentar('Caixa e bancos', 'movimentos', () => this.movimentos(j.movDe, j.movAte, cfg));
    await tentar('Contas correntes', 'contas', () => this.contasCorrentes(cfg));
    await tentar('Saldos', 'saldos', () => this.saldos(j.movAte, cfg));
    // títulos: a 1ª vez busca a janela toda; depois só os emitidos desde a última sincronização (com 7 dias de folga),
    // porque a observação e o valor total do título não mudam — e cada página custa 1 requisição REST
    const ultimaSync = FinanceiroModel.ultima();
    const desde = ultimaSync && FinanceiroModel.idsTitulos('titulo').size
      ? new Date(new Date(ultimaSync).getTime() - 7 * 864e5).toISOString().slice(0, 10) : j.titDe;
    if (QuotaService.disponivel() >= FOLGA_REST_TITULOS)
      await tentar('Títulos a pagar (observação e valor total)', 'titulos', () => this.titulos(desde > j.titDe ? desde : j.titDe, j.titAte, cfg));
    else erros.push('Títulos a pagar (observação e valor total): cota REST do dia baixa, fica para a próxima sincronização');
    if (dados.receber?.length)
      await tentar('Títulos a receber (observação)', 'titulosReceber', () => {
        // o Sienge só lista títulos a receber por cliente: busca só os clientes com algum título que ainda não está guardado
        const conhecidos = FinanceiroModel.idsTitulos('titulo-receber');
        return this.titulosReceber(dados.receber!.filter(r => !conhecidos.has(r.tituloId)).map(r => r.clienteId), cfg);
      });
    return { dados, erros };
  },

  /**
   * Títulos a receber (REST): o Sienge só lista por cliente, então faz 1 consulta por cliente das parcelas,
   * parando antes de comer a folga da cota do dia (o que faltar vem na próxima sincronização).
   */
  async titulosReceber(clientes: string[], cfg = ConfigService.efetiva()): Promise<TituloInfo[]> {
    const out: TituloInfo[] = [];
    for (const c of [...new Set(clientes.filter(Boolean))]) {
      if (QuotaService.disponivel() < FOLGA_REST_TITULOS) break;
      const rows = await listarTudo(cfg, '/accounts-receivable/receivable-bills', { customerId: c });
      out.push(...rows.map(normalizarTituloReceber));
    }
    return out;
  },

  /** Títulos a pagar emitidos no período (REST /bills): observação, valor total, nº de parcelas, pedido, contrato, origem. */
  async titulos(de: string, ate: string, cfg = ConfigService.efetiva()): Promise<TituloInfo[]> {
    // página a página, parando antes de comer a folga da cota do dia (o que faltar vem na próxima sincronização)
    const out: TituloInfo[] = [];
    for (let offset = 0; QuotaService.disponivel() >= FOLGA_REST_TITULOS; offset += 200) {
      const j = await get(cfg, '/bills', { startDate: de, endDate: ate, limit: 200, offset });
      const rows: Raw[] = j.results ?? [];
      out.push(...rows.map(normalizarTitulo));
      if (!rows.length || offset + 200 >= (j.resultSetMetadata?.count ?? 0)) break;
    }
    return out;
  },

  /** Parcelas a pagar com vencimento no período (selectionType D), com pagamentos e rateios. 1 requisição BULK. */
  async contasPagar(de: string, ate: string, cfg = ConfigService.efetiva()): Promise<ContaPagar[]> {
    const hoje = hojeIso();
    const rows = await bulk(cfg, '/outcome', {
      startDate: de, endDate: ate, selectionType: 'D',
      correctionIndexerId: INDEXADOR_SEM_CORRECAO, correctionDate: hoje,
    });
    return rows.map(r => normalizarContaPagar(r, hoje));
  },

  /** Parcelas a receber com vencimento no período, com recebimentos. 1 requisição BULK. */
  async contasReceber(de: string, ate: string, cfg = ConfigService.efetiva()): Promise<ContaReceber[]> {
    const hoje = hojeIso();
    const rows = await bulk(cfg, '/income', { startDate: de, endDate: ate, selectionType: 'D' });
    return rows.map(r => normalizarContaReceber(r, hoje));
  },

  /** Movimentos de caixa e bancos pela data do movimento (selectionType M). 1 requisição BULK. */
  async movimentos(de: string, ate: string, cfg = ConfigService.efetiva()): Promise<MovimentoBancario[]> {
    const rows = await bulk(cfg, '/bank-movement', { startDate: de, endDate: ate, selectionType: 'M' });
    return rows.map(normalizarMovimento);
  },

  /** Contas correntes cadastradas. REST paginado (normalmente 1 requisição). */
  async contasCorrentes(cfg = ConfigService.efetiva()): Promise<ContaCorrente[]> {
    return (await listarTudo(cfg, '/checking-accounts')).map(normalizarContaCorrente);
  },

  /** Saldo de cada conta na data (usa o último saldo se não houver movimento no dia). REST paginado. */
  async saldos(data = hojeIso(), cfg = ConfigService.efetiva()): Promise<SaldoConta[]> {
    const rows = await listarTudo(cfg, '/accounts-balances', { balanceDate: data, showLastBalanceIfNotExistBalance: 'S' });
    return rows.map(normalizarSaldo);
  },
};
