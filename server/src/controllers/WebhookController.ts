import type { Request, Response } from 'express';
import { WebhookModel } from '../models/WebhookModel';
import { EventosService } from '../services/eventos.service';
import { SiengeHooksService } from '../services/sienge-hooks.service';
import { EVENTOS_SIENGE, WEBHOOK_CAMINHO, WebhookService } from '../services/webhook.service';
import type { WebhookStatus } from '../types';

const cab = (req: Request, nome: string) => {
  const v = req.headers[nome];
  return Array.isArray(v) ? v[0] : v;
};

export const WebhookController = {
  /** Público (sem sessão): quem chama é o Sienge, e a autenticação é o token Bearer do hook. */
  receber(req: Request, res: Response): void {
    const r = WebhookService.receber({
      authorization: cab(req, 'authorization'), tenant: cab(req, 'x-sienge-tenant'), evento: cab(req, 'x-sienge-event'),
      eventoId: cab(req, 'x-sienge-id'), hookId: cab(req, 'x-sienge-hook-id'), corpo: req.body,
    });
    res.status(r.status).json(r.corpo);
  },

  /** Canal ao vivo do navegador (SSE). */
  eventos(_req: Request, res: Response): void {
    EventosService.assinar(res);
  },

  status(_req: Request, res: Response): void {
    res.json(WebhookController.montarStatus());
  },

  montarStatus(): WebhookStatus {
    const c = WebhookModel.config();
    return {
      caminho: WEBHOOK_CAMINHO, cadastrado: !!c, hookId: c?.hookId ?? '', url: c?.url ?? '', eventos: c?.eventos ?? [],
      eventosDisponiveis: Object.keys(EVENTOS_SIENGE), resumo: WebhookModel.resumo(),
      recentes: WebhookModel.recentes(15).map(e => ({ id: e.id, recebido: e.recebido, evento: e.evento, status: e.status, erro: e.erro })),
      navegadoresConectados: EventosService.conectados(),
    };
  },

  async registrar(req: Request, res: Response): Promise<void> {
    const { urlPublica, eventos } = req.body ?? {};
    await SiengeHooksService.registrar(String(urlPublica ?? ''), Array.isArray(eventos) ? eventos.map(String) : undefined);
    res.json(WebhookController.montarStatus());
  },

  async remover(_req: Request, res: Response): Promise<void> {
    await SiengeHooksService.remover();
    res.json(WebhookController.montarStatus());
  },
};
