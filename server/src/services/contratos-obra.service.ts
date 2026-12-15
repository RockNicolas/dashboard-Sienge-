// Contratos do Suprimentos e suas medições por obra.
// Campos conforme as especificações oficiais (https://api.sienge.com.br/docs/yaml-files/*.yaml):
//   contracts-v1 (/supply-contracts/all) e measurement-v1 (/supply-contracts/measurements/all).
// Cada obra custa 2 requisições REST (a lista cabe numa página de 200 na maioria das obras) e é buscada de novo no máximo
// a cada 6 h, no "↻ Sienge" ou quando o Sienge avisa por webhook.
import type { ContratoObra, ContratosObraResponse, ContaReceber, MedicaoContrato, ResumoContratos } from '../types';
import { ContratosModel } from '../models/ContratosModel';
import { DadosModel } from '../models/DadosModel';
import { FinanceiroModel } from '../models/FinanceiroModel';
import { ConfigService } from './config.service';
import { QuotaService } from './quota.service';
import { listarTudo } from './sienge.service';
import { SyncConfigService } from './sync-config.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

const num = (v: unknown) => (v == null ? 0 : Number(v));
const dia = (v: unknown) => String(v ?? '').slice(0, 10);
const txt = (v: unknown) => (v == null ? '' : String(v).trim());
const lista = (v: unknown): Raw[] => (Array.isArray(v) ? v : []);
const r2 = (n: number) => Math.round(n * 100) / 100;

export const INTERVALO_CONTRATOS_MS = 6 * 3600_000;
const REQUISICOES_POR_OBRA = 2;
const falhas = new Map<string, number>();                 // obraId → última tentativa com erro (não insiste por 10 min)
const emAndamento = new Map<string, Promise<string | null>>();

const SITUACAO: Record<string, ContratoObra['situacao']> = {
  PENDING: 'pendente', PARTIALLY_MEASURED: 'em medição', FULLY_MEASURED: 'totalmente medido',
  COMPLETED: 'concluído', RESCINDED: 'rescindido',
};

export const chaveContrato = (documentId: unknown, contractNumber: unknown) => `${txt(documentId)}/${txt(contractNumber)}`;

/** Medição do contrato (measurement-v1 → Measurements). Sem a "nota": isso depende do financeiro (ver `conferirNotas`). */
export function normalizarMedicao(m: Raw): MedicaoContrato {
  return {
    contrato: chaveContrato(m.documentId, m.contractNumber),
    numero: num(m.measurementNumber),
    data: dia(m.measurementDate), vencimento: dia(m.dueDate),
    maoDeObra: num(m.totalLaborValue), material: num(m.totalMaterialValue),
    bruto: num(m.valueToRelease), liquido: num(m.netValue),
    autorizada: m.authorized === true, liberada: m.released === true, finalizada: m.finalized === true,
    observacao: txt(m.notes), responsavel: txt(m.responsibleName),
    nota: null,
  };
}

/**
 * Contrato do Suprimentos (contracts-v1 → ContractDTO) com as medições desta obra. O valor do contrato é a soma das obras
 * dele: quando vale em mais de uma obra, "a medir" e "% medido" não são calculados (o Sienge não divide por obra aqui).
 */
export function normalizarContrato(c: Raw, medicoes: MedicaoContrato[]): ContratoObra {
  const chave = chaveContrato(c.documentId, c.contractNumber);
  const doContrato = medicoes.filter(m => m.contrato === chave);
  const lado = c.contractType === 'CONTRACTED' ? 'cliente' : 'fornecedor';
  const valor = r2(num(c.totalLaborValue) + num(c.totalMaterialValue));
  const obrasDoContrato = Math.max(1, lista(c.buildings).length);
  const medido = r2(doContrato.reduce((s, m) => s + m.bruto, 0));
  const unico = obrasDoContrato === 1;
  return {
    chave, documento: txt(c.documentId), numero: txt(c.contractNumber), lado,
    parteId: txt(lado === 'cliente' ? c.customerId : c.supplierId),
    parte: txt(c.supplierName) || (lado === 'cliente' ? `Cliente ${txt(c.customerId)}` : `Fornecedor ${txt(c.supplierId)}`),
    objeto: txt(c.object),
    situacao: SITUACAO[txt(c.status)] ?? 'pendente',
    autorizado: c.isAuthorized === true,
    data: dia(c.contractDate), inicio: dia(c.startDate), fim: dia(c.endDate),
    valor, obrasDoContrato,
    medido,
    liquido: r2(doContrato.reduce((s, m) => s + m.liquido, 0)),
    medicoes: doContrato.length,
    ultimaMedicao: doContrato.map(m => m.data).sort().at(-1) ?? null,
    pct: unico && valor > 0 ? r2((medido / valor) * 100) : null,
    aMedir: unico ? r2(Math.max(0, valor - medido)) : null,
  };
}

/**
 * Medição ao cliente × nota a receber: a medição vira uma NFSE do mesmo valor ("total a liberar"). Casa pelo valor
 * (cada nota casa uma vez) e marca "sem nota" a medição que ainda não virou título a receber nesta obra.
 */
export function conferirNotas(contratos: ContratoObra[], medicoes: MedicaoContrato[], notas: Pick<ContaReceber, 'valor' | 'documentoTipo' | 'origem'>[]): MedicaoContrato[] {
  const doCliente = new Set(contratos.filter(c => c.lado === 'cliente').map(c => c.chave));
  // só as notas de medição (NFSE ou origem "Medições"), as mesmas que o Medido × Custo usa
  const livres = notas.filter(n => /nfse/i.test(n.documentoTipo ?? '') || /medi/i.test(n.origem ?? '')).map(n => r2(n.valor));
  return medicoes.map(m => {
    if (!doCliente.has(m.contrato)) return m;
    const i = livres.findIndex(v => Math.abs(v - m.bruto) < 0.015);
    if (i >= 0) { livres.splice(i, 1); return { ...m, nota: 'emitida' as const }; }
    return { ...m, nota: 'sem nota' as const };
  });
}

const resumo = (contratos: ContratoObra[], medicoes: MedicaoContrato[]): ResumoContratos => {
  const unicos = contratos.filter(c => c.obrasDoContrato === 1);
  return {
    contratos: contratos.length,
    valor: r2(unicos.reduce((s, c) => s + c.valor, 0)),
    medido: r2(medicoes.reduce((s, m) => s + m.bruto, 0)),
    aMedir: r2(unicos.reduce((s, c) => s + (c.aMedir ?? 0), 0)),
    contratosMultiObra: contratos.length - unicos.length,
  };
};

export function montarResposta(
  obraId: string, obra: string, contratos: ContratoObra[], medicoes: MedicaoContrato[], atualizado: string | null, aviso: string | null,
): ContratosObraResponse {
  const fornecedores = contratos.filter(c => c.lado === 'fornecedor');
  const clientes = contratos.filter(c => c.lado === 'cliente');
  const medFor = medicoes.filter(m => fornecedores.some(c => c.chave === m.contrato));
  const medCli = medicoes.filter(m => clientes.some(c => c.chave === m.contrato));
  const semNota = medCli.filter(m => m.nota === 'sem nota');
  return {
    disponivel: true, aviso, obraId, obra, atualizado,
    fornecedores: resumo(fornecedores, medFor),
    clientes: { ...resumo(clientes, medCli), semNota: semNota.length, semNotaValor: r2(semNota.reduce((s, m) => s + m.bruto, 0)) },
    contratos: [...contratos].sort((a, b) => b.medido - a.medido || b.valor - a.valor),
    medicoes: [...medicoes].sort((a, b) => b.data.localeCompare(a.data) || b.numero - a.numero),
  };
}

const vazia = (obraId: string, obra: string, aviso: string | null): ContratosObraResponse =>
  ({ ...montarResposta(obraId, obra, [], [], null, aviso), disponivel: false });

/** Busca contratos e medições da obra no Sienge (2 requisições) e guarda. Devolve um aviso se algo falhou. */
async function sincronizar(obraId: string, nome: string): Promise<string | null> {
  const cfg = ConfigService.efetiva();
  if (QuotaService.disponivel() < REQUISICOES_POR_OBRA) return 'Cota diária da API do Sienge no limite: contratos e medições mostram o que já estava salvo.';
  const ate = new Date(); ate.setFullYear(ate.getFullYear() + 10);
  const fim = ate.toISOString().slice(0, 10);
  try {
    const contratos = await listarTudo(cfg, '/supply-contracts/all', { contractStartDate: '2000-01-01', contractEndDate: fim, buildingId: obraId });
    const medicoes = (await listarTudo(cfg, '/supply-contracts/measurements/all', { measurementStartDate: '2000-01-01', measurementEndDate: fim, buildingId: obraId }))
      .map(normalizarMedicao);
    ContratosModel.salvar(obraId, contratos.map(c => normalizarContrato(c, medicoes)), medicoes);
    return null;
  } catch (e) {
    const m = (e as Error).message;
    falhas.set(obraId, Date.now());
    if (/Cota diária/.test(m)) return m;
    if (/Sienge (401|403) /.test(m)) return 'O usuário de API não tem acesso a "Contratos do Suprimentos" no Sienge.';
    return `Contratos e medições de ${nome} não vieram — ${m.slice(0, 160)}`;
  }
}

export const ContratosObraService = {
  async obter(obraId: string | undefined, forcar = false): Promise<ContratosObraResponse> {
    if (!obraId) return vazia('', '', null);
    const nome = DadosModel.obras().find(o => o.id === obraId)?.nome ?? `Obra ${obraId}`;
    if (ConfigService.mock()) return vazia(obraId, nome, null);

    let aviso: string | null = null;
    const em = ContratosModel.atualizacao(obraId);
    const venceu = !em || Date.now() - Date.parse(em) > INTERVALO_CONTRATOS_MS;
    if (ConfigService.completa() && SyncConfigService.obter()?.financeiro !== false
        && (forcar || venceu) && Date.now() - (falhas.get(obraId) ?? 0) > 10 * 60_000) {
      let p = emAndamento.get(obraId);
      if (!p) { p = sincronizar(obraId, nome).finally(() => emAndamento.delete(obraId)); emAndamento.set(obraId, p); }
      aviso = await p;
    }

    // o contrato com o cliente não traz o nome dele; o título a receber da mesma obra traz
    const contratos = ContratosModel.contratos(obraId);
    const notas = FinanceiroModel.ler('2000-01-01', '2100-12-31', DadosModel.obras()).receber
      .filter(r => r.obras.some(o => o.id === obraId));
    for (const c of contratos) {
      if (c.lado === 'cliente' && /^Cliente \d+$/.test(c.parte)) c.parte = notas.find(n => n.clienteId === c.parteId)?.cliente || c.parte;
    }
    const medicoes = conferirNotas(contratos, ContratosModel.medicoes(obraId), notas);
    const atualizado = ContratosModel.atualizacao(obraId);
    if (!atualizado) aviso ??= 'Contratos e medições ainda não foram buscados do Sienge para esta obra.';
    return montarResposta(obraId, nome, contratos, medicoes, atualizado, aviso);
  },
};
