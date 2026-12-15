// Caixa de entrada dos webhooks do Sienge + configuração do hook cadastrado.
// O Sienge só espera 2,5 s pela resposta: o evento é gravado aqui e processado depois (ver webhook.service.ts).
import { db } from './db';
import { ConfigModel } from './ConfigModel';

export type StatusEvento = 'pendente' | 'processado' | 'ignorado' | 'erro';

export interface EventoWebhook {
  id: string; recebido: string; hookId: string; tenant: string; evento: string;
  payload: Record<string, unknown>; status: StatusEvento; tentativas: number; processado: string | null; erro: string | null;
}

interface Linha extends Omit<EventoWebhook, 'payload'> { payload: string }
const ler = (r: Linha): EventoWebhook => ({ ...r, payload: JSON.parse(r.payload) as Record<string, unknown> });

const MAX_TENTATIVAS = 5;
const GUARDAR_DIAS = 30;

/** Hook cadastrado no Sienge. O token em claro nunca é guardado: só o hash (SHA-256) para conferir o que chega. */
export interface HookConfig { hookId: string; url: string; eventos: string[]; tokenHash: string }

export const WebhookModel = {
  /** Grava o evento; devolve false se já existia (o Sienge reenvia quando não recebe 2xx a tempo). */
  gravar(e: { id: string; hookId: string; tenant: string; evento: string; payload: unknown }): boolean {
    const r = db.prepare(`INSERT OR IGNORE INTO webhook_eventos (id, recebido, hookId, tenant, evento, payload)
      VALUES (?,?,?,?,?,?)`).run(e.id, new Date().toISOString(), e.hookId, e.tenant, e.evento, JSON.stringify(e.payload ?? {}));
    return Number(r.changes) > 0;
  },

  pendentes(limite = 200): EventoWebhook[] {
    return (db.prepare(`SELECT * FROM webhook_eventos WHERE status = 'pendente'
      OR (status = 'erro' AND tentativas < ?) ORDER BY recebido LIMIT ?`).all(MAX_TENTATIVAS, limite) as unknown as Linha[]).map(ler);
  },

  marcar(ids: string[], status: StatusEvento, erro: string | null = null): void {
    const q = db.prepare(`UPDATE webhook_eventos SET status = ?, erro = ?, processado = ?,
      tentativas = tentativas + ? WHERE id = ?`);
    const agora = new Date().toISOString();
    for (const id of ids) q.run(status, erro, agora, status === 'erro' ? 1 : 0, id);
  },

  recentes(n = 20): EventoWebhook[] {
    return (db.prepare('SELECT * FROM webhook_eventos ORDER BY recebido DESC LIMIT ?').all(n) as unknown as Linha[]).map(ler);
  },

  resumo(): { pendentes: number; erros: number; ultimas24h: number; ultimo: string | null } {
    const desde = new Date(Date.now() - 864e5).toISOString();
    const c = (sql: string, ...p: string[]) => Number((db.prepare(sql).get(...p) as { n: number }).n);
    return {
      pendentes: c("SELECT COUNT(*) n FROM webhook_eventos WHERE status = 'pendente'"),
      erros: c("SELECT COUNT(*) n FROM webhook_eventos WHERE status = 'erro'"),
      ultimas24h: c('SELECT COUNT(*) n FROM webhook_eventos WHERE recebido > ?', desde),
      ultimo: (db.prepare('SELECT MAX(recebido) m FROM webhook_eventos').get() as { m: string | null }).m,
    };
  },

  /** Apaga eventos antigos já resolvidos (a caixa de entrada não cresce para sempre). */
  limparAntigos(): void {
    const limite = new Date(Date.now() - GUARDAR_DIAS * 864e5).toISOString();
    db.prepare("DELETE FROM webhook_eventos WHERE recebido < ? AND status <> 'pendente'").run(limite);
  },

  // ---- hook cadastrado ----
  config(): HookConfig | null {
    const tokenHash = ConfigModel.obter('webhook.tokenHash');
    if (!tokenHash) return null;
    return {
      tokenHash, hookId: ConfigModel.obter('webhook.hookId') ?? '', url: ConfigModel.obter('webhook.url') ?? '',
      eventos: JSON.parse(ConfigModel.obter('webhook.eventos') ?? '[]') as string[],
    };
  },

  salvarConfig(c: HookConfig): void {
    ConfigModel.definir('webhook.tokenHash', c.tokenHash);
    ConfigModel.definir('webhook.hookId', c.hookId);
    ConfigModel.definir('webhook.url', c.url);
    ConfigModel.definir('webhook.eventos', JSON.stringify(c.eventos));
  },

  limparConfig(): void {
    ConfigModel.remover('webhook.tokenHash', 'webhook.hookId', 'webhook.url', 'webhook.eventos');
  },
};
