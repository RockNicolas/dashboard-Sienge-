import type { Request, Response } from 'express';
import { ContratosObraService } from '../services/contratos-obra.service';

export const ContratosObraController = {
  /** GET /api/contratos-obra?obra&forcar=1 — contratos do Suprimentos e medições de uma obra (fornecedores e cliente). */
  async contratos(req: Request, res: Response): Promise<void> {
    const obra = typeof req.query.obra === 'string' && req.query.obra ? req.query.obra : undefined;
    res.json(await ContratosObraService.obter(obra, req.query.forcar === '1'));
  },
};
