// De onde vêm os dados: solicitação de compra (SC) de origem de cada item de pedido e quando cada fonte foi atualizada.
import { FinanceiroModel } from '../models/FinanceiroModel';
import { DadosModel } from '../models/DadosModel';
import { ObraInsumosModel } from '../models/ObraInsumosModel';
import { OrigemModel } from '../models/OrigemModel';
import { SincronizacaoModel } from '../models/SincronizacaoModel';
import type { AnexoSolicitacao, DetalheItemSC, FontesDados, OrigemLote, OrigemPedidoItem, SolicitacaoCompra, SolicitacaoOrigem } from '../types';
import { ConfigService } from './config.service';
import { MockService } from './mock.service';
import { QuotaService } from './quota.service';
import { baixar, get, listarTudo } from './sienge.service';
import { SyncConfigService } from './sync-config.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

/** Resposta de /purchase-orders/{id}/items/{n}/purchase-requests (PurchaseRequestOrigemDto) → SCs de origem. */
export function normalizarSolicitacoes(rows: Raw[]): SolicitacaoOrigem[] {
  return rows.filter(r => r.purchaseRequestId != null).map(r => ({
    solicitacao: String(r.purchaseRequestId), item: r.purchaseRequestItemId != null ? String(r.purchaseRequestItemId) : '',
    quantidade: Number(r.attendedQuantity ?? 0),
  }));
}

/** A busca automática (SCs que aparecem sozinhas na tela) para quando resta só esta parte da cota REST do dia. */
export const RESERVA_AUTOMATICA = 0.3;
const SIMULTANEAS = 4;
const emAndamento = new Map<string, Promise<OrigemPedidoItem>>(); // mesma SC pedida duas vezes: gasta uma requisição só
const falhas = new Map<string, number>();                         // item → última tentativa com erro (não insiste por 10 min)
const chave = (pedido: string, item: number) => `${pedido}/${item}`;
const temNumero = (pedido: string) => /^\d+$/.test(pedido);

async function buscar(pedido: string, item: number): Promise<OrigemPedidoItem> {
  const j = await get(ConfigService.efetiva(), `/purchase-orders/${pedido}/items/${item}/purchase-requests`, { limit: 200 });
  const rows: Raw[] = j.results ?? [];
  const o: OrigemPedidoItem = { pedido, item, buscadoEm: new Date().toISOString(), solicitacoes: normalizarSolicitacoes(rows) };
  OrigemModel.salvar(o);
  return o;
}

/** Cabeçalho (GET /purchase-requests/{id}) + itens (GET /purchase-requests/all/items) → solicitação. */
export function normalizarSolicitacaoCompra(cab: Raw, itens: Raw[], obras: Map<string, string> = new Map()): SolicitacaoCompra {
  const txt = (v: unknown) => (v == null ? '' : String(v).trim());
  const obraId = txt(cab.buildingId);
  return {
    id: txt(cab.id), obraId, obra: obraId ? obras.get(obraId) ?? `Obra ${obraId}` : '',
    departamentoId: txt(cab.departamentId), solicitante: txt(cab.requesterUser), data: txt(cab.requestDate).slice(0, 10),
    observacao: txt(cab.notes), situacao: txt(cab.status),
    itens: itens.filter(i => txt(i.purchaseRequestId) === txt(cab.id)).map(i => ({
      item: Number(i.itemNumber), insumoId: txt(i.productId), insumo: txt(i.productDescription) || `Insumo ${txt(i.productId)}`,
      detalhe: txt(i.detailDescription), marca: txt(i.trademarkDescription),
      qtd: Number(i.quantity ?? 0), un: txt(i.unitySymbol), precoEstimado: Number(i.estimatedPrice ?? 0), observacao: txt(i.notes),
    })).sort((a, b) => a.item - b.item),
    buscadoEm: new Date().toISOString(),
  };
}

/** EDT → nome do item do orçamento e da unidade construtiva, pelo que já está salvo dos Insumos da Obra. */
export type Orcamento = Map<string, { servico: string; unidades: Set<string> }>;

function orcamentoDaObra(obraId: string): Orcamento {
  const m: Orcamento = new Map();
  const anotar = (edt: string, servico: string, unidade: string) => {
    if (!edt) return;
    const x = m.get(edt) ?? { servico: '', unidades: new Set<string>() };
    x.servico ||= servico;
    if (unidade) x.unidades.add(unidade);
    m.set(edt, x);
  };
  const salvo = ConfigService.mock()
    ? { insumos: MockService.insumosObra().filter(i => i.obraId === obraId), planilha: [] }
    : ObraInsumosModel.ler([obraId]).get(obraId);
  for (const p of salvo?.planilha ?? []) anotar(p.edt, p.servico, p.unidade);
  for (const i of salvo?.insumos ?? []) for (const a of [...i.orcamento, ...i.pendentes, ...i.atendidas]) anotar(a.edt, a.servico, a.unidade);
  return m;
}

/** buildings-appropriations + delivery-requirements de um item da SC. */
export function normalizarItemSolicitacao(apropriacoes: Raw[], entregas: Raw[], qtdItem: number, orcamento: Orcamento = new Map()): DetalheItemSC {
  return {
    apropriacoes: apropriacoes.map(a => {
      const referencia = String(a.costEstimationItemReference ?? '');
      const o = orcamento.get(referencia);
      const pct = Number(a.percentage ?? 0);
      return {
        unidadeId: String(a.buildingUnitId ?? ''), unidade: o?.unidades.size === 1 ? [...o.unidades][0] : '',
        referencia, servico: o?.servico ?? '', pct, qtd: Math.round(qtdItem * pct * 100) / 10_000,
      };
    }),
    entregas: entregas.map(e => {
      const prevista = Number(e.requirementQuantity ?? 0);
      const entregue = Number(e.attendedQuantity ?? 0);
      // openQuantity false = o saldo foi cancelado (só importa quando ainda faltava entregar)
      return { data: String(e.requirementDate ?? '').slice(0, 10), prevista, entregue, saldoCancelado: e.openQuantity === false && entregue < prevista };
    }).sort((a, b) => a.data.localeCompare(b.data)),
    buscadoEm: new Date().toISOString(),
  };
}

const anexo = (a: Raw): AnexoSolicitacao => ({
  numero: Number(a.attachmentNumber), nome: String(a.name ?? '') || `anexo-${a.attachmentNumber}`, descricao: String(a.description ?? ''),
});

/** Lista os anexos (1 requisição) e guarda a SC. Sem acesso ou sem cota: a SC aparece assim mesmo, com o aviso. */
async function comAnexos(s: SolicitacaoCompra): Promise<SolicitacaoCompra> {
  let completa: SolicitacaoCompra;
  try {
    const j = await get(ConfigService.efetiva(), `/purchase-requests/${s.id}/attachments`);
    completa = { ...s, anexos: ((j.results ?? []) as Raw[]).map(anexo), avisoAnexos: undefined };
  } catch (e) {
    const m = (e as Error).message;
    completa = { ...s, avisoAnexos: /Sienge 403 /.test(m) ? 'O usuário de API não tem acesso aos anexos da solicitação.' : m };
  }
  OrigemModel.salvarSolicitacao(completa);
  return completa;
}

/** SC atendida ou cancelada não muda mais; as outras são buscadas de novo depois de um dia. */
const encerrada = (s: SolicitacaoCompra) => s.situacao === 'FULLY_ATTENDED' || s.situacao === 'CANCELED';
const recente = (em: string) => Date.now() - Date.parse(em) < 24 * 3600_000;
const vale = (s: SolicitacaoCompra) => encerrada(s) || recente(s.buscadoEm);

/** Demonstração: monta a SC com as compras que apontam para ela (mesma conta de solicitacoesDoItem). */
function solicitacaoDemo(id: string): SolicitacaoCompra {
  const l = MockService.carregar().compras.filter(c => String((Number(c.pedido) % 900) + 100) === id);
  return {
    id, anexos: [{ numero: 1, nome: 'cotacao-demonstracao.txt', descricao: 'Arquivo de demonstração' }],
    obraId: l[0]?.obraId ?? '', obra: l[0]?.obra ?? '', departamentoId: '4', solicitante: 'DEMONSTRACAO',
    data: l[0]?.data ?? '', observacao: '', situacao: 'FULLY_ATTENDED', buscadoEm: new Date().toISOString(),
    itens: l.map(c => ({
      item: c.item, insumoId: c.insumoId, insumo: c.insumo, detalhe: c.detalhe, marca: c.marca, qtd: c.qtd, un: c.un, precoEstimado: 0, observacao: '',
    })),
  };
}

export const OrigemService = {
  /** Quem pediu, quando, o quê e os anexos: 3 requisições REST por SC na primeira vez; depois vem do que está guardado. */
  async solicitacao(id: string): Promise<SolicitacaoCompra> {
    if (ConfigService.mock()) return solicitacaoDemo(id);
    const salva = OrigemModel.obterSolicitacao(id);
    if (salva && vale(salva)) return salva.anexos ? salva : comAnexos(salva);
    try {
      const cfg = ConfigService.efetiva();
      const cab = await get(cfg, `/purchase-requests/${id}`);
      const itens = await listarTudo(cfg, '/purchase-requests/all/items', { purchaseRequestId: id });
      const s = normalizarSolicitacaoCompra(cab, itens, new Map(DadosModel.obras().map(o => [o.id, o.nome])));
      return await comAnexos(s);
    } catch (e) {
      if (salva) return salva; // sem cota ou sem conexão: mostra o que já tinha
      throw e;
    }
  },

  /** Apropriação e entregas de um item da SC: 2 requisições na primeira vez. */
  async itemSolicitacao(id: string, item: number): Promise<DetalheItemSC> {
    const sc = await OrigemService.solicitacao(id);
    const it = sc.itens.find(i => i.item === item);
    if (!it) throw new Error('Item não encontrado na solicitação.');
    if (ConfigService.mock()) {
      const orc = orcamentoDaObra(sc.obraId);
      const edt = [...orc.keys()][0] ?? '01.001.001';
      return normalizarItemSolicitacao(
        [{ buildingUnitId: 1, costEstimationItemReference: edt, percentage: 100 }],
        [{ requirementDate: sc.data, requirementQuantity: it.qtd, attendedQuantity: it.qtd, openQuantity: true }], it.qtd, orc,
      );
    }
    const salvo = OrigemModel.obterItemSolicitacao(id, item);
    // o nome do orçamento é aplicado na leitura: os Insumos da Obra podem ter chegado depois
    const nomear = (d: DetalheItemSC): DetalheItemSC => {
      const orc = orcamentoDaObra(sc.obraId);
      return {
        ...d,
        apropriacoes: d.apropriacoes.map(a => {
          const o = orc.get(a.referencia);
          return { ...a, servico: o?.servico || a.servico, unidade: o?.unidades.size === 1 ? [...o.unidades][0] : a.unidade };
        }),
      };
    };
    if (salvo && (encerrada(sc) || recente(salvo.buscadoEm))) return nomear(salvo);
    try {
      const cfg = ConfigService.efetiva();
      const base = `/purchase-requests/${id}/items/${item}`;
      const apropriacoes = await listarTudo(cfg, `${base}/buildings-appropriations`);
      const entregas = (await get(cfg, `${base}/delivery-requirements`)).results ?? [];
      const d = normalizarItemSolicitacao(apropriacoes, entregas, it.qtd);
      OrigemModel.salvarItemSolicitacao(id, item, d);
      return nomear(d);
    } catch (e) {
      if (salvo) return nomear(salvo);
      throw e;
    }
  },

  /** Arquivo de um anexo da SC (1 requisição; não fica guardado). */
  async anexo(id: string, numero: number): Promise<{ nome: string; dados: Buffer }> {
    const sc = await OrigemService.solicitacao(id);
    const a = sc.anexos?.find(x => x.numero === numero);
    if (!a) throw new Error('Anexo não encontrado nesta solicitação.');
    const dados = ConfigService.mock()
      ? Buffer.from(`Anexo de demonstração da solicitação ${id}.\n`)
      : await baixar(ConfigService.efetiva(), `/purchase-requests/${id}/attachments/${numero}`);
    return { nome: a.nome, dados };
  },

  /**
   * SCs que originaram um item de pedido. O Sienge só informa item a item (1 requisição REST), então só se busca o que
   * está na tela e a resposta fica guardada para sempre. O número do pedido usado é o id do Sienge.
   */
  async solicitacoesDoItem(pedido: string, item: number): Promise<OrigemPedidoItem> {
    const salvo = OrigemModel.obter(pedido, item);
    if (salvo) return salvo;
    if (ConfigService.mock()) {
      // demonstração: uma SC "de mentira" derivada do número do pedido (nada é gravado)
      return { pedido, item, solicitacoes: [{ solicitacao: String((Number(pedido) % 900) + 100), item: String(item || 1), quantidade: 0 }], buscadoEm: new Date().toISOString() };
    }
    if (!temNumero(pedido)) throw new Error('Pedido com número formatado (parâmetro 415 do Sienge): a origem precisa do número interno.');
    const k = chave(pedido, item);
    let p = emAndamento.get(k);
    if (!p) {
      p = buscar(pedido, item).finally(() => emAndamento.delete(k));
      emAndamento.set(k, p);
    }
    return p;
  },

  /** SCs de várias linhas: as guardadas saem de graça; as que faltam são buscadas enquanto a cota permitir. */
  async lote(itens: { pedido: string; item: number }[]): Promise<OrigemLote> {
    const out: OrigemPedidoItem[] = [];
    const fila: { pedido: string; item: number }[] = [];
    const mock = ConfigService.mock();
    for (const i of itens) {
      const salvo = OrigemModel.obter(i.pedido, i.item);
      if (salvo) out.push(salvo);
      else if (mock) out.push(await OrigemService.solicitacoesDoItem(i.pedido, i.item));
      else if (temNumero(i.pedido) && Date.now() - (falhas.get(chave(i.pedido, i.item)) ?? 0) > 10 * 60_000) fila.push(i);
    }
    let semCota = false;
    let parar = !ConfigService.completa();
    const reserva = Math.ceil(ConfigService.efetiva().limiteDiario * RESERVA_AUTOMATICA);
    await Promise.all(Array.from({ length: SIMULTANEAS }, async () => {
      while (!parar && fila.length) {
        if (QuotaService.disponivel() <= reserva) { semCota = true; break; }
        const i = fila.shift()!;
        try {
          out.push(await OrigemService.solicitacoesDoItem(i.pedido, i.item));
        } catch (e) {
          const m = (e as Error).message;
          falhas.set(chave(i.pedido, i.item), Date.now());
          if (/Cota diária/.test(m)) semCota = parar = true;
          else if (/Sienge (401|403) /.test(m)) parar = true; // sem acesso: não adianta tentar as outras
        }
      }
    }));
    return { itens: out, semCota };
  },

  fontes(): FontesDados {
    const s = SincronizacaoModel.ultima();
    const escolha = SyncConfigService.obter();
    return {
      mock: ConfigService.mock(),
      conectado: ConfigService.completa(),
      compras: s ? { em: s.em, de: s.de, ate: s.ate } : null,
      fornecedores: OrigemModel.ultimaAtualizacao('fornecedores'),
      custos: OrigemModel.ultimaAtualizacao('obra_insumos'),
      financeiro: FinanceiroModel.ultima(),
      obrasEscolhidas: escolha?.obras?.length ?? null,
    };
  },
};
