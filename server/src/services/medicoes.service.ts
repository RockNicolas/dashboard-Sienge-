// Tela "Medições": as medições de contratos (cliente e fornecedores) de todas as obras escolhidas, juntas.
// Reaproveita ContratosObraService: cada obra custa 2 requisições REST e é buscada de novo a cada 6 h.
import type { MedicaoLinha, MedicoesResponse } from '../types';
import { ContratosModel } from '../models/ContratosModel';
import { DadosModel } from '../models/DadosModel';
import { ConfigService } from './config.service';
import { ContratosObraService } from './contratos-obra.service';
import { SyncConfigService } from './sync-config.service';

const r2 = (n: number) => Math.round(n * 100) / 100;
/** Sem obras escolhidas nem contratos já buscados, começa por poucas obras (cada uma custa 2 requisições). */
export const MAX_OBRAS_INICIAL = 6;

/** Obras a mostrar: a do filtro; senão as escolhidas em Configurações; senão as que já têm contratos salvos; senão as primeiras. */
export function obrasDasMedicoes(obraId: string | undefined, escolhidas: string[] | null, salvas: string[], todas: string[]): string[] {
  if (obraId) return [obraId];
  if (escolhidas?.length) return escolhidas;
  if (salvas.length) return salvas;
  return todas.slice(0, MAX_OBRAS_INICIAL);
}

export const MedicoesService = {
  async obter(obraId: string | undefined, forcar = false): Promise<MedicoesResponse> {
    const vazio: MedicoesResponse = {
      disponivel: false, aviso: null, obras: [],
      cliente: { medicoes: 0, bruto: 0, liquido: 0, semNota: 0, semNotaValor: 0 },
      fornecedor: { medicoes: 0, bruto: 0, liquido: 0 }, mensal: [], medicoes: [],
    };
    if (ConfigService.mock()) return vazio;

    const ids = obrasDasMedicoes(obraId, SyncConfigService.obter()?.obras ?? null, ContratosModel.obrasSalvas(), DadosModel.obras().map(o => o.id));
    const linhas: MedicaoLinha[] = [];
    const obras: MedicoesResponse['obras'] = [];
    const avisos = new Set<string>();
    for (const id of ids) { // em sequência: cada obra pode buscar no Sienge
      const r = await ContratosObraService.obter(id, forcar);
      if (r.aviso) avisos.add(r.aviso);
      obras.push({ obraId: id, obra: r.obra, atualizado: r.atualizado });
      const contratos = new Map(r.contratos.map(c => [c.chave, c]));
      for (const m of r.medicoes) {
        const c = contratos.get(m.contrato);
        if (c) linhas.push({ ...m, obraId: id, obra: r.obra, lado: c.lado, parte: c.parte, contratoNumero: c.numero, objeto: c.objeto });
      }
    }
    linhas.sort((a, b) => b.data.localeCompare(a.data) || a.obra.localeCompare(b.obra) || b.numero - a.numero);

    const soma = (xs: MedicaoLinha[], k: 'bruto' | 'liquido') => r2(xs.reduce((s, m) => s + m[k], 0));
    const cli = linhas.filter(m => m.lado === 'cliente');
    const forn = linhas.filter(m => m.lado === 'fornecedor');
    const semNota = cli.filter(m => m.nota === 'sem nota');
    const mensal = new Map<string, { cliente: number; fornecedor: number }>();
    for (const m of linhas) {
      const p = m.data.slice(0, 7);
      const x = mensal.get(p) ?? { cliente: 0, fornecedor: 0 };
      x[m.lado] += m.bruto;
      mensal.set(p, x);
    }
    return {
      disponivel: true,
      aviso: [...avisos].join(' ') || null,
      obras,
      cliente: { medicoes: cli.length, bruto: soma(cli, 'bruto'), liquido: soma(cli, 'liquido'), semNota: semNota.length, semNotaValor: soma(semNota, 'bruto') },
      fornecedor: { medicoes: forn.length, bruto: soma(forn, 'bruto'), liquido: soma(forn, 'liquido') },
      mensal: [...mensal].sort(([a], [b]) => a.localeCompare(b)).map(([periodo, v]) => ({ periodo, cliente: r2(v.cliente), fornecedor: r2(v.fornecedor) })),
      medicoes: linhas,
    };
  },
};
