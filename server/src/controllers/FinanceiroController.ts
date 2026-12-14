import type { Request, Response } from 'express';
import { ConfigService } from '../services/config.service';
import { FinanceiroAnalytics } from '../services/financeiro-analytics.service';
import { escopoObras, SyncConfigService } from '../services/sync-config.service';
import { SyncService } from '../services/sync.service';
import type { Agrupamento, FinanceiroResponse } from '../types';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const param = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export const FinanceiroController = {
  /** GET /api/financeiro?from&to&obra&agrupar=mes|semana&forcar=1 */
  async dashboard(req: Request, res: Response): Promise<void> {
    const hoje = new Date();
    // padrão: do início do período escolhido em Configurações (ou 12 meses atrás) + 2 meses à frente (vencimentos futuros)
    const janela = ConfigService.mock() ? null : SyncConfigService.janela(hoje);
    const from = param(req.query.from) ?? janela?.de ?? iso(new Date(Date.UTC(hoje.getFullYear(), hoje.getMonth() - 11, 1)));
    const to = param(req.query.to) ?? iso(new Date(Date.UTC(hoje.getFullYear(), hoje.getMonth() + 3, 0)));
    const agrupar: Agrupamento = req.query.agrupar === 'semana' ? 'semana' : 'mes';
    const obraId = param(req.query.obra);

    // lê até 30 dias à frente de hoje mesmo que o filtro termine antes ("próximos vencimentos")
    const em30 = iso(new Date(hoje.getTime() + 30 * 864e5));
    const { dados, aviso, atualizado } = await SyncService.obterFinanceiro(from, to > em30 ? to : em30, req.query.forcar === '1');

    const body: FinanceiroResponse = {
      mock: ConfigService.mock(),
      aviso, atualizado, agrupar, de: from, ate: to,
      ...FinanceiroAnalytics.dashboard(dados, { from, to, obraId, obrasIds: ConfigService.mock() ? undefined : escopoObras(obraId), agrupar }),
    };
    res.json(body);
  },
};
