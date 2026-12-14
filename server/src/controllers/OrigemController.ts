import type { Request, Response } from 'express';
import { OrigemService } from '../services/origem.service';

const valido = (pedido: unknown, item: unknown): boolean =>
  typeof pedido === 'string' && /^[\w./-]{1,40}$/.test(pedido) && Number.isInteger(item) && (item as number) >= 0;

/** Erro do Sienge nas consultas de solicitação de compra, em português. */
function erroSolicitacao(res: Response, e: unknown): void {
  const m = (e as Error).message;
  const status = /Sienge 403 /.test(m) ? 403 : /Sienge 404 |não encontrad/.test(m) ? 404 : /Cota diária/.test(m) ? 429 : 502;
  res.status(status).json({
    erro: /Sienge 403 /.test(m) ? 'O usuário de API não tem acesso a Solicitações de Compra: libere o recurso "purchase-requests" para ele no Sienge.'
      : /Sienge 404 /.test(m) ? 'Não encontrado no Sienge.' : m,
  });
}

const soDigitos = (v: string) => /^\d{1,12}$/.test(v);

export const OrigemController = {
  /** GET /api/origem/solicitacao/:id/item/:item — apropriação e entregas do item. */
  async itemSolicitacao(req: Request, res: Response): Promise<void> {
    if (!soDigitos(req.params.id) || !soDigitos(req.params.item)) {
      res.status(400).json({ erro: 'Solicitação ou item inválido' });
      return;
    }
    try {
      res.json(await OrigemService.itemSolicitacao(req.params.id, Number(req.params.item)));
    } catch (e) {
      erroSolicitacao(res, e);
    }
  },

  /** GET /api/origem/solicitacao/:id/anexo/:numero — baixa o anexo (sempre como download, nunca aberto no painel). */
  async anexo(req: Request, res: Response): Promise<void> {
    if (!soDigitos(req.params.id) || !soDigitos(req.params.numero)) {
      res.status(400).json({ erro: 'Anexo inválido' });
      return;
    }
    try {
      const a = await OrigemService.anexo(req.params.id, Number(req.params.numero));
      res.attachment(a.nome);
      res.set('X-Content-Type-Options', 'nosniff').send(a.dados);
    } catch (e) {
      erroSolicitacao(res, e);
    }
  },

  /** GET /api/origem — quando cada fonte do Sienge foi atualizada. */
  fontes(_req: Request, res: Response): void {
    res.json(OrigemService.fontes());
  },

  /** POST /api/origem/pedidos { itens: [{ pedido, item }] } — SCs das linhas que estão na tela. */
  async pedidos(req: Request, res: Response): Promise<void> {
    const itens: unknown = req.body?.itens;
    if (!Array.isArray(itens) || itens.length > 500 || !itens.every(i => valido(i?.pedido, i?.item))) {
      res.status(400).json({ erro: 'Lista de itens inválida' });
      return;
    }
    res.json(await OrigemService.lote(itens.map(i => ({ pedido: i.pedido as string, item: i.item as number }))));
  },

  /** GET /api/origem/solicitacao/:id — dados e insumos de uma SC. */
  async solicitacao(req: Request, res: Response): Promise<void> {
    if (!soDigitos(req.params.id)) {
      res.status(400).json({ erro: 'Solicitação inválida' });
      return;
    }
    try {
      res.json(await OrigemService.solicitacao(req.params.id));
    } catch (e) {
      erroSolicitacao(res, e);
    }
  },

  /** GET /api/origem/pedido/:pedido/item/:item — SC de origem do item (busca no Sienge uma vez e guarda). */
  async pedidoItem(req: Request, res: Response): Promise<void> {
    const item = Number(req.params.item);
    if (!valido(req.params.pedido, item)) {
      res.status(400).json({ erro: 'Pedido ou item inválido' });
      return;
    }
    try {
      res.json(await OrigemService.solicitacoesDoItem(req.params.pedido, item));
    } catch (e) {
      const m = (e as Error).message;
      const semAcesso = / 403 /.test(m);
      res.status(semAcesso ? 403 : /Cota diária/.test(m) ? 429 : 502)
        .json({ erro: semAcesso ? 'O usuário de API não tem acesso aos pedidos de compra no Sienge.' : m });
    }
  },
};
