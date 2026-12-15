// Webhooks do Sienge: o Sienge avisa (POST) quando algo muda e o painel atualiza sem esperar o próximo ciclo de busca.
//
// Fluxo:  Sienge ──POST──▶ receber()  confere token e tenant, grava na caixa de entrada e responde 200 na hora
//                          (o Sienge só espera 2,5 s e reenvia em 10 min, 30, 1 h, 3 h e 5 h se não receber 2xx);
//         agendar() junta a rajada ──▶ processar()  esquece só o cache do que mudou, marca o módulo como
//                          desatualizado ──▶ EventosService avisa o navegador ──▶ a tela busca do banco local.
// O corpo do webhook traz só ids (ex.: {"purchaseOrderId": 123}); o nome do evento vem no cabeçalho x-sienge-event.
// Documentação: https://api.sienge.com.br/docs/ (Hooks)
import crypto from 'node:crypto';
import { ContratosModel } from '../models/ContratosModel';
import { FornecedorModel } from '../models/FornecedorModel';
import { OrigemModel } from '../models/OrigemModel';
import { PedidoItensModel } from '../models/PedidoItensModel';
import { WebhookModel, type EventoWebhook } from '../models/WebhookModel';
import type { ModuloAfetado } from '../types';
import { ConfigService } from './config.service';
import { EventosService } from './eventos.service';
import { esquecerListas } from './sienge.service';
import { SyncService } from './sync.service';

export const WEBHOOK_CAMINHO = '/api/webhooks/sienge';

/** Eventos do Sienge que o painel entende, com a parte do painel que cada um afeta. */
export const EVENTOS_SIENGE: Record<string, ModuloAfetado> = {
  // pedidos de compra
  PURCHASE_ORDER_AUTHORIZATION_CHANGED: 'compras',
  PURCHASE_ORDER_GENERATED_FROM_NEGOCIATION: 'compras',
  PURCHASE_ORDER_ITEM_MODIFIED: 'compras',
  PURCHASE_ORDER_FINANCIAL_FORECAST_UPDATED: 'compras',
  // solicitações de compra
  PURCHASE_REQUEST_ITEM_AUTHORIZATION_UPDATE: 'solicitacoes',
  PURCHASE_REQUEST_ITEM_CREATED: 'solicitacoes',
  PURCHASE_REQUEST_ITEM_UPDATED: 'solicitacoes',
  PURCHASE_REQUEST_ITEM_DELETED: 'solicitacoes',
  PURCHASE_REQUEST_DELETED: 'solicitacoes',
  PURCHASE_REQUEST_UPDATED: 'solicitacoes',
  // contas a pagar
  PAYMENT_BILL_UPDATED: 'financeiro',
  PAYMENT_INSTALLMENT_CREATED: 'financeiro',
  PAYMENT_INSTALLMENT_UPDATE: 'financeiro',
  PAYMENT_INSTALLMENT_REMOVED: 'financeiro',
  PAYMENT_RECEIPT_PROCESSED: 'financeiro',
  PAYMENT_RECEIPT_UPDATED: 'financeiro',
  PAYMENT_RECEIPT_REMOVED: 'financeiro',
  // contas a receber (as notas das medições entram no "Medido × Custo")
  RECEIVABLE_INSTALLMENT_CREATED: 'financeiro',
  RECEIVABLE_INSTALLMENT_UPDATED: 'financeiro',
  RECEIVABLE_INSTALLMENT_REMOVED: 'financeiro',
  RECEIPT_PROCESSED: 'financeiro',
  UPDATE_RECEIVABLE_BILL_SITUATION: 'financeiro',
  // medições de contratos do Suprimentos (fornecedores e cliente)
  MEASUREMENT_AUTHORIZED: 'contratos',
  MEASUREMENT_UNAUTHORIZED: 'contratos',
  // bancos
  BANK_MOVEMENT_CREATED: 'financeiro',
  BANK_MOVEMENT_UPDATED: 'financeiro',
  BANK_MOVEMENT_DELETED: 'financeiro',
  // credores (fornecedores)
  CREDITORS_CREATED: 'fornecedores',
  CREDITORS_UPDATED: 'fornecedores',
  // orçamento da obra: só avisa a tela (os insumos usam a cota bulk-data, que é pequena)
  BUILDING_COST_ESTIMATION_UPDATED: 'orcamento',
  BUILDING_STATUS_UPDATED: 'orcamento',
};

const ATRASO_JUNTAR_MS = 1500; // espera a rajada passar antes de processar

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest();
const idDe = (p: Record<string, unknown>, ...chaves: string[]): string | null => {
  for (const c of chaves) if (p[c] != null && p[c] !== '') return String(p[c]);
  return null;
};

export interface Entrada {
  authorization?: string;
  tenant?: string;
  evento?: string;
  eventoId?: string;
  hookId?: string;
  corpo: unknown;
}

export interface Efeitos {
  modulos: Set<ModuloAfetado>;
  pedidos: Set<string>;
  solicitacoes: Set<string>;   // '*' = não veio o id: esquece todas
  credores: Set<string>;
}

/** O que cada evento exige do painel (puro: não mexe em nada). Evento desconhecido não entra. */
export function efeitosDe(eventos: Pick<EventoWebhook, 'evento' | 'payload'>[]): Efeitos {
  const e: Efeitos = { modulos: new Set(), pedidos: new Set(), solicitacoes: new Set(), credores: new Set() };
  for (const { evento, payload } of eventos) {
    const modulo = EVENTOS_SIENGE[evento];
    if (!modulo) continue;
    e.modulos.add(modulo);
    if (modulo === 'compras') {
      const id = idDe(payload, 'purchaseOrderId', 'id');
      if (id) e.pedidos.add(id);
    } else if (modulo === 'solicitacoes') {
      e.solicitacoes.add(idDe(payload, 'purchaseRequestId', 'id') ?? '*');
    } else if (modulo === 'fornecedores') {
      const id = idDe(payload, 'creditorId', 'id');
      if (id) e.credores.add(id);
    }
  }
  return e;
}

/** Aplica os efeitos: esquece só o cache do que mudou e marca os módulos como desatualizados (a busca vem depois). */
export function aplicar(e: Efeitos): void {
  if (e.pedidos.size) PedidoItensModel.remover([...e.pedidos]);
  if (e.modulos.has('compras')) esquecerListas();
  if (e.solicitacoes.has('*')) OrigemModel.esquecerSolicitacao();
  else e.solicitacoes.forEach(id => OrigemModel.esquecerSolicitacao(id));
  e.credores.forEach(id => FornecedorModel.remover(id));
  if (e.modulos.has('contratos')) ContratosModel.marcarVelho();
  SyncService.marcarDesatualizado({
    compras: e.modulos.has('compras') || e.modulos.has('fornecedores'),
    financeiro: e.modulos.has('financeiro'),
  });
}

let agendado: NodeJS.Timeout | null = null;
let processando = false;

export const WebhookService = {
  /**
   * Valida e guarda o evento. Responde rápido (nada de chamar o Sienge aqui): o Sienge desiste em 2,5 s.
   * Sem hook cadastrado no painel, ou com token errado, nada é aceito.
   */
  receber(entrada: Entrada): { status: number; corpo: { ok?: true; duplicado?: true; erro?: string } } {
    const cfg = WebhookModel.config();
    if (!cfg) return { status: 503, corpo: { erro: 'Webhook não configurado neste painel.' } };

    const m = /^Bearer\s+(.+)$/i.exec(entrada.authorization ?? '');
    const esperado = Buffer.from(cfg.tokenHash, 'hex');
    const recebido = sha256(m?.[1] ?? '');
    if (!m || esperado.length !== recebido.length || !crypto.timingSafeEqual(esperado, recebido))
      return { status: 401, corpo: { erro: 'Token inválido.' } };

    const sub = ConfigService.efetiva().subdominio.toLowerCase();
    const tenant = (entrada.tenant ?? '').trim().toLowerCase().split('.')[0];
    if (sub && tenant && tenant !== sub) return { status: 403, corpo: { erro: 'Empresa diferente da conectada.' } };

    const evento = (entrada.evento ?? '').trim();
    if (!/^[A-Z0-9_]{3,80}$/.test(evento)) return { status: 400, corpo: { erro: 'Evento ausente ou inválido.' } };

    const payload = entrada.corpo && typeof entrada.corpo === 'object' && !Array.isArray(entrada.corpo) ? entrada.corpo : {};
    // x-sienge-id identifica o evento (o Sienge reenvia o mesmo id nas novas tentativas); sem ele, usa o conteúdo
    const id = (entrada.eventoId ?? '').trim().slice(0, 100)
      || sha256(`${tenant}|${evento}|${JSON.stringify(payload)}`).toString('hex');

    const novo = WebhookModel.gravar({ id, hookId: (entrada.hookId ?? '').slice(0, 100), tenant, evento, payload });
    if (!novo) return { status: 200, corpo: { ok: true, duplicado: true } };
    this.agendar();
    return { status: 200, corpo: { ok: true } };
  },

  /** Junta uma rajada de eventos (ex.: 30 parcelas alteradas de uma vez) em um único processamento. */
  agendar(atrasoMs = ATRASO_JUNTAR_MS): void {
    if (agendado) return;
    agendado = setTimeout(() => {
      agendado = null;
      void this.processar();
    }, atrasoMs);
    agendado.unref();
  },

  /** Processa a caixa de entrada: aplica os efeitos, avisa os navegadores abertos e marca cada evento. */
  async processar(): Promise<number> {
    if (processando) return 0;
    processando = true;
    try {
      const lote = WebhookModel.pendentes();
      if (!lote.length) return 0;
      const conhecidos = lote.filter(ev => EVENTOS_SIENGE[ev.evento]);
      WebhookModel.marcar(lote.filter(ev => !EVENTOS_SIENGE[ev.evento]).map(ev => ev.id), 'ignorado');
      if (!conhecidos.length) return lote.length;
      try {
        const e = efeitosDe(conhecidos);
        aplicar(e);
        WebhookModel.marcar(conhecidos.map(ev => ev.id), 'processado');
        EventosService.emitir({ tipo: 'dados', modulos: [...e.modulos], eventos: conhecidos.length, em: new Date().toISOString() });
      } catch (err) {
        WebhookModel.marcar(conhecidos.map(ev => ev.id), 'erro', (err as Error).message.slice(0, 300));
        console.warn('[webhook] falhou ao processar:', (err as Error).message);
      }
      WebhookModel.limparAntigos();
      return lote.length;
    } finally {
      processando = false;
    }
  },

  /** Ao ligar o servidor: o que chegou e não foi processado (ex.: desligou no meio) é retomado. */
  retomar(): void {
    if (WebhookModel.pendentes(1).length) this.agendar(500);
  },
};
