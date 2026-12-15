import type { Request, Response } from 'express';
import { ContratosModel } from '../models/ContratosModel';
import { DadosModel } from '../models/DadosModel';
import { FinanceiroModel } from '../models/FinanceiroModel';
import { ConfigService } from '../services/config.service';
import { gastoRetorno } from '../services/gasto-retorno.service';
import { MockService } from '../services/mock.service';
import { escopoObras, SyncConfigService } from '../services/sync-config.service';
import type { GastoRetornoResponse } from '../types';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const param = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export const GastoRetornoController = {
  /** GET /api/gasto-retorno?from&to&obra — quanto gastei, quanto recebi e o resultado de cada obra (só dados salvos). */
  gastoRetorno(req: Request, res: Response): void {
    const hoje = new Date();
    const mock = ConfigService.mock();
    const janela = mock ? null : SyncConfigService.janela(hoje);
    const ate = param(req.query.to) ?? janela?.ate ?? iso(hoje);
    const de = param(req.query.from) ?? janela?.de ?? iso(new Date(hoje.getFullYear(), hoje.getMonth() - 11, 1));
    const obraId = param(req.query.obra);
    const fin = mock ? MockService.financeiro() : FinanceiroModel.ultima() ? FinanceiroModel.ler('0000-01-01', '9999-12-31', DadosModel.obras()) : null;
    if (!fin) {
      res.json({
        mock, aviso: 'O financeiro ainda não foi sincronizado com o Sienge: sem ele não dá para saber o gasto da obra.', de, ate,
        total: { gasto: 0, pago: 0, receita: 0, recebido: 0, resultado: 0, margem: null }, obras: [], obra: null,
      } satisfies GastoRetornoResponse);
      return;
    }
    const compras = mock ? MockService.carregar().compras.filter(c => c.data >= de && c.data <= ate) : DadosModel.ler(de, ate).compras;
    const r = gastoRetorno({
      fin, compras, obras: mock ? MockService.carregar().obras : DadosModel.obras(), de, ate, obraId,
      obrasIds: mock ? undefined : escopoObras(),
      contratos: mock ? undefined : id => ({ contratos: ContratosModel.contratos(id), medicoes: ContratosModel.medicoes(id) }),
    });
    res.json({ mock, aviso: null, ...r } satisfies GastoRetornoResponse);
  },
};
