// Solicitações de compra de origem de cada item de pedido (cache permanente: a origem não muda depois do pedido).
import { db } from './db';
import type { DetalheItemSC, OrigemPedidoItem, SolicitacaoCompra, SolicitacaoOrigem } from '../types';

export const OrigemModel = {
  obter(pedido: string, item: number): OrigemPedidoItem | null {
    const r = db.prepare('SELECT json, em FROM pedido_solicitacao WHERE pedido = ? AND item = ?').get(pedido, item) as { json: string; em: string } | undefined;
    return r ? { pedido, item, solicitacoes: JSON.parse(r.json) as SolicitacaoOrigem[], buscadoEm: r.em } : null;
  },

  salvar(o: OrigemPedidoItem): void {
    db.prepare('INSERT OR REPLACE INTO pedido_solicitacao VALUES (?,?,?,?)').run(o.pedido, o.item, JSON.stringify(o.solicitacoes), o.buscadoEm);
  },

  obterSolicitacao(id: string): SolicitacaoCompra | null {
    const r = db.prepare('SELECT json FROM solicitacoes WHERE id = ?').get(id) as { json: string } | undefined;
    return r ? JSON.parse(r.json) as SolicitacaoCompra : null;
  },

  salvarSolicitacao(s: SolicitacaoCompra): void {
    db.prepare('INSERT OR REPLACE INTO solicitacoes VALUES (?,?,?)').run(s.id, JSON.stringify(s), s.buscadoEm);
  },

  /** Apropriação e entregas de um item da SC (mesma tabela, chave "sc/item"). */
  obterItemSolicitacao(id: string, item: number): DetalheItemSC | null {
    const r = db.prepare('SELECT json FROM solicitacoes WHERE id = ?').get(`${id}/${item}`) as { json: string } | undefined;
    return r ? JSON.parse(r.json) as DetalheItemSC : null;
  },

  salvarItemSolicitacao(id: string, item: number, d: DetalheItemSC): void {
    db.prepare('INSERT OR REPLACE INTO solicitacoes VALUES (?,?,?)').run(`${id}/${item}`, JSON.stringify(d), d.buscadoEm);
  },

  /** Quando a fonte foi atualizada pela última vez (null = nunca). */
  ultimaAtualizacao(tabela: 'fornecedores' | 'obra_insumos'): string | null {
    const r = db.prepare(`SELECT MAX(em) em FROM ${tabela}`).get() as { em: string | null };
    return r.em;
  },

  /** Esquece uma SC (cabeçalho e itens, chaves "id" e "id/item"); sem id, esquece todas. */
  esquecerSolicitacao(id?: string): void {
    if (!id) { db.exec('DELETE FROM solicitacoes'); return; }
    db.prepare('DELETE FROM solicitacoes WHERE id = ? OR substr(id, 1, ?) = ?').run(id, id.length + 1, `${id}/`);
  },

  limpar(): void {
    db.exec('DELETE FROM pedido_solicitacao; DELETE FROM solicitacoes;');
  },
};
