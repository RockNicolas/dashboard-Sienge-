import type { Request, Response } from 'express';
import { SincronizacaoModel } from '../models/SincronizacaoModel';
import { AnalyticsService } from '../services/analytics.service';
import { ComparativoService } from '../services/comparativo.service';
import { DadosModel } from '../models/DadosModel';
import { cobertura } from './ComparativoController';
import { ConfigService } from '../services/config.service';
import { QuotaService } from '../services/quota.service';
import { CustosObraService } from '../services/custos-obra.service';
import { escopoObras, SyncConfigService } from '../services/sync-config.service';
import { SyncService } from '../services/sync.service';
import { temAcesso } from '../modulos';
import type { DashboardResponse } from '../types';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const param = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export const DashboardController = {
  async dashboard(req: Request, res: Response): Promise<void> {
    const perfil = req.perfil!;
    if (!perfil.modulos.length) throw Object.assign(new Error('Você ainda não tem acesso a nenhum módulo: peça ao administrador.'), { status: 403 });
    const hoje = new Date();
    // sem datas no filtro: o período escolhido em Configurações (o que vem do Sienge) ou os últimos 12 meses
    const janela = ConfigService.mock() ? null : SyncConfigService.janela(hoje);
    const to = param(req.query.to) ?? janela?.ate ?? iso(hoje);
    const from = param(req.query.from) ?? janela?.de ?? iso(new Date(hoje.getFullYear(), hoje.getMonth() - 11, 1));
    const forcar = req.query.forcar === '1';
    const { dados, aviso: avisoCompras } = await SyncService.obterDados(from, to, forcar);
    // com obras escolhidas, o filtro de obra do topo mostra só elas; "todas" no resultado é esse conjunto
    const obraId = param(req.query.obra);
    const escolhidas = janela ? SyncConfigService.obter()?.obras ?? null : null;
    const obrasIds = ConfigService.mock() ? undefined : escopoObras(obraId);
    // ↻ Sienge: compras já foram forçadas; insumos e financeiro vão juntos (não só quando a tela deles está aberta)
    const extras: (string | null)[] = [];
    if (forcar && !ConfigService.mock() && ConfigService.completa()) {
      const [fin, custos] = await Promise.all([
        SyncService.obterFinanceiro(from, to, true).catch(e => ({ aviso: (e as Error).message })),
        CustosObraService.obter({ from, to }, true).catch(e => ({ aviso: (e as Error).message })),
      ]);
      extras.push(fin.aviso, custos.aviso);
    }
    const aviso = [avisoCompras, ...extras].filter(Boolean).join(' ') || null;
    // período anterior de mesmo tamanho, só do que já está salvo (setas ▲▼ dos cards)
    const ant = ComparativoService.periodoAnterior(from, to);
    const mock = ConfigService.mock();
    const anterior = ComparativoService.resumoAnterior(
      mock ? dados : DadosModel.ler(ant.de, ant.ate), ant, obraId, cobertura().compras, obrasIds,
    );

    const body: DashboardResponse = {
      mock: ConfigService.mock(),
      de: from, ate: to,
      janela,
      aviso,
      usuario: req.usuario ?? '',
      admin: perfil.admin,
      modulos: perfil.modulos,
      atualizado: SincronizacaoModel.ultima()?.em ?? new Date().toISOString(),
      obrasDisponiveis: escolhidas ? dados.obras.filter(o => escolhidas.includes(o.id)) : dados.obras,
      escopoObras: escolhidas,
      sincronias: mock
        ? { compras: { em: null, velho: false }, insumos: { em: null, velho: false }, financeiro: { em: null, velho: false } }
        : SyncService.situacao(),
      quota: QuotaService.info(),
      anterior,
      ...AnalyticsService.dashboard(dados, { from, to, obraId, obrasIds }),
    };
    // quem não tem os módulos de compras recebe só o necessário para o menu e os filtros (sem itens de pedido nem fornecedores)
    // shortcut: os totais do resumo ainda vão; separar o dashboard em endpoints por módulo se isso importar.
    if (!temAcesso(perfil, ['geral', 'compras', 'fornecedores'])) Object.assign(body, { compras: [], historico: [], fornecedores: [] });
    res.json(body);
  },

  historico(_req: Request, res: Response): void {
    res.json(SincronizacaoModel.historico());
  },
};
