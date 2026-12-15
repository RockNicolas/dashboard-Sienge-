import type { Request, Response } from 'express';
import { MedicoesService } from '../services/medicoes.service';

export const MedicoesController = {
  /** GET /api/medicoes?obra&forcar=1 — medições de contratos (cliente e fornecedores) das obras escolhidas. */
  async medicoes(req: Request, res: Response): Promise<void> {
    const obra = typeof req.query.obra === 'string' && req.query.obra ? req.query.obra : undefined;
    res.json(await MedicoesService.obter(obra, req.query.forcar === '1'));
  },
};
