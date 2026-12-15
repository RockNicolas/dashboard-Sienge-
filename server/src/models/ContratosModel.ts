// Contratos do Suprimentos e medições, guardados por obra. Cada obra custa 2 requisições REST (contratos e medições),
// então o que veio fica salvo e só é buscado de novo depois do intervalo, no "↻ Sienge" ou quando o Sienge avisa (webhook).
import { db, transacao } from './db';
import type { ContratoObra, MedicaoContrato } from '../types';

const ler = <T>(obraId: string, tipo: 'contrato' | 'medicao'): T[] =>
  (db.prepare('SELECT json FROM contratos_sienge WHERE obraId = ? AND tipo = ?').all(obraId, tipo) as { json: string }[])
    .map(r => JSON.parse(r.json) as T);

export const ContratosModel = {
  /** Substitui tudo da obra (captura edições e exclusões feitas no Sienge). */
  salvar(obraId: string, contratos: ContratoObra[], medicoes: MedicaoContrato[]): void {
    transacao(() => {
      db.prepare('DELETE FROM contratos_sienge WHERE obraId = ?').run(obraId);
      const ins = db.prepare('INSERT OR REPLACE INTO contratos_sienge VALUES (?,?,?,?)');
      contratos.forEach(c => ins.run(obraId, 'contrato', c.chave, JSON.stringify(c)));
      medicoes.forEach(m => ins.run(obraId, 'medicao', `${m.contrato}/${m.numero}`, JSON.stringify(m)));
      db.prepare('INSERT OR REPLACE INTO contratos_sync VALUES (?,?)').run(obraId, new Date().toISOString());
    });
  },

  contratos: (obraId: string) => ler<ContratoObra>(obraId, 'contrato'),
  medicoes: (obraId: string) => ler<MedicaoContrato>(obraId, 'medicao'),

  atualizacao(obraId: string): string | null {
    const r = db.prepare('SELECT em FROM contratos_sync WHERE obraId = ?').get(obraId) as { em: string } | undefined;
    return r?.em ?? null;
  },

  /** Obras que já têm contratos buscados. */
  obrasSalvas(): string[] {
    return (db.prepare('SELECT obraId FROM contratos_sync ORDER BY obraId').all() as { obraId: string }[]).map(r => r.obraId);
  },

  /** O Sienge avisou que contratos/medições mudaram: na próxima consulta, busca de novo (todas as obras). */
  marcarVelho(): void {
    db.exec('DELETE FROM contratos_sync');
  },

  limpar(): void {
    db.exec('DELETE FROM contratos_sienge; DELETE FROM contratos_sync;');
  },
};
