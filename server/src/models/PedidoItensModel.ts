// Itens de pedido de compra já baixados do Sienge (resposta crua da API). Cada pedido custa 1 requisição,
// então o que já veio fica guardado e a sincronização seguinte só busca os pedidos novos.
import { db } from './db';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

export const PedidoItensModel = {
  obter(pedidos: string[]): Map<string, Raw[]> {
    const q = db.prepare('SELECT itens FROM pedido_itens WHERE pedido = ?');
    const out = new Map<string, Raw[]>();
    for (const p of pedidos) {
      const r = q.get(p) as { itens: string } | undefined;
      if (r) out.set(p, JSON.parse(r.itens) as Raw[]);
    }
    return out;
  },

  /** Quais desses pedidos já têm os itens salvos (sem ler os itens). */
  salvos(pedidos: string[]): Set<string> {
    const q = db.prepare('SELECT 1 FROM pedido_itens WHERE pedido = ?');
    return new Set(pedidos.filter(p => q.get(p)));
  },

  /** Quando os itens de cada pedido foram baixados: pedido alterado no Sienge depois disso é baixado de novo. */
  baixadosEm(pedidos: string[]): Map<string, string> {
    const q = db.prepare('SELECT em FROM pedido_itens WHERE pedido = ?');
    const out = new Map<string, string>();
    for (const p of pedidos) {
      const r = q.get(p) as { em: string } | undefined;
      if (r) out.set(p, r.em);
    }
    return out;
  },

  /** Esquece os itens destes pedidos (o Sienge avisou que mudaram): a próxima sincronização baixa de novo. */
  remover(pedidos: string[]): void {
    const q = db.prepare('DELETE FROM pedido_itens WHERE pedido = ?');
    pedidos.forEach(p => q.run(p));
  },

  limpar(): void {
    db.exec('DELETE FROM pedido_itens');
  },

  salvar(pedido: string, itens: Raw[]): void {
    db.prepare('INSERT OR REPLACE INTO pedido_itens VALUES (?,?,?)').run(pedido, JSON.stringify(itens), new Date().toISOString());
  },
};
