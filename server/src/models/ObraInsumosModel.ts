// Insumos de cada obra (bulk-data/v1/building/resources) já normalizados. Cada obra custa 1 requisição bulk-data,
// então o que veio fica guardado e só é buscado de novo depois do intervalo (ou no "↻ Sienge").
import { db } from './db';
import type { InsumoObra, ItemPlanilha } from '../types';

export interface InsumosSalvos { obra: string; insumos: InsumoObra[]; planilha: ItemPlanilha[]; em: string }

const lerJson = (json: string): { insumos: InsumoObra[]; planilha: ItemPlanilha[] } => {
  const v = JSON.parse(json) as InsumoObra[] | { insumos?: InsumoObra[]; planilha?: ItemPlanilha[] };
  return Array.isArray(v) ? { insumos: v, planilha: [] } : { insumos: v.insumos ?? [], planilha: v.planilha ?? [] };
};

export const ObraInsumosModel = {
  salvar(obraId: string, obra: string, insumos: InsumoObra[], planilha: ItemPlanilha[] = []): void {
    const json = planilha.length ? JSON.stringify({ insumos, planilha }) : JSON.stringify(insumos);
    db.prepare('INSERT OR REPLACE INTO obra_insumos (obraId, obra, json, em) VALUES (?,?,?,?)')
      .run(obraId, obra, json, new Date().toISOString());
  },

  ler(ids: string[]): Map<string, InsumosSalvos> {
    const q = db.prepare('SELECT obra, json, em FROM obra_insumos WHERE obraId = ?');
    const out = new Map<string, InsumosSalvos>();
    for (const id of ids) {
      const r = q.get(id) as { obra: string; json: string; em: string } | undefined;
      if (r) out.set(id, { obra: r.obra, ...lerJson(r.json), em: r.em });
    }
    return out;
  },

  /** obraId → quando foi atualizada. */
  atualizacoes(): Map<string, string> {
    const rows = db.prepare('SELECT obraId, em FROM obra_insumos').all() as { obraId: string; em: string }[];
    return new Map(rows.map(r => [r.obraId, r.em]));
  },

  limpar(): void {
    db.exec('DELETE FROM obra_insumos');
  },
};
