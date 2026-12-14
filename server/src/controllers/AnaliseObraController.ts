import type { Request, Response } from 'express';
import { DadosModel } from '../models/DadosModel';
import { FinanceiroModel } from '../models/FinanceiroModel';
import { ObraInsumosModel } from '../models/ObraInsumosModel';
import { AnaliseObraService } from '../services/analise-obra.service';
import { ConfigService } from '../services/config.service';
import { CustosObraAnalytics } from '../services/custos-obra-analytics.service';
import { FinanceiroAnalytics, medidoCusto } from '../services/financeiro-analytics.service';
import { MockService } from '../services/mock.service';
import { escopoObras, SyncConfigService } from '../services/sync-config.service';
import { SyncService } from '../services/sync.service';
import type { AnaliseObraResponse, CustoObra } from '../types';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const param = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

/** Orçado × realizado só do que já está salvo (quem busca no Sienge é a tela Custos por obra). */
function custosSalvos(ids: string[], from: string, to: string): CustoObra[] {
  if (ConfigService.mock()) return CustosObraAnalytics.custos(MockService.insumosObra().filter(i => ids.includes(i.obraId)), { from, to });
  const salvos = ObraInsumosModel.ler(ids);
  return CustosObraAnalytics.custos(
    [...salvos.values()].flatMap(s => s.insumos), { from, to },
    new Map([...salvos].map(([id, s]) => [id, s.em])), new Map([...salvos].map(([id, s]) => [id, s.planilha])),
  );
}

export const AnaliseObraController = {
  /** GET /api/analise-obra?from&to&obra&comparar — mesmo período padrão e mesmas compras do dashboard. */
  async analise(req: Request, res: Response): Promise<void> {
    const hoje = new Date();
    const mock = ConfigService.mock();
    const janela = mock ? null : SyncConfigService.janela(hoje);
    const to = param(req.query.to) ?? janela?.ate ?? iso(hoje);
    const from = param(req.query.from) ?? janela?.de ?? iso(new Date(hoje.getFullYear(), hoje.getMonth() - 11, 1));
    const obraId = param(req.query.obra);
    const compararId = param(req.query.comparar);
    const { dados, aviso } = await SyncService.obterDados(from, to);
    const obrasIds = mock ? undefined : escopoObras();

    const fin = mock ? MockService.financeiro()
      : FinanceiroModel.ultima() ? FinanceiroModel.ler(from, to, DadosModel.obras()) : null;
    // a medição vai pela competência, e o banco é indexado pelo vencimento: lê tudo e filtra depois
    const tudo = mock ? fin : fin && FinanceiroModel.ler('0000-01-01', '9999-12-31', DadosModel.obras());

    const body: AnaliseObraResponse = {
      mock, aviso, de: from, ate: to,
      ...AnaliseObraService.analisar(dados, {
        from, to, obraId, compararId, obrasIds,
        financeiro: fin ? FinanceiroAnalytics.dashboard(fin, { from, to, obrasIds, agrupar: 'mes' }) : null,
        medicao: tudo ? id => medidoCusto(tudo, id, from, to) : undefined,
        custos: custosSalvos([obraId, compararId].filter((x): x is string => !!x), from, to),
      }),
    };
    res.json(body);
  },
};
