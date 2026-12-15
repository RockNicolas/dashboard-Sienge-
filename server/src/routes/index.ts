import express, { Router } from 'express';
import { AnaliseObraController } from '../controllers/AnaliseObraController';
import { AuthController } from '../controllers/AuthController';
import { ContratosObraController } from '../controllers/ContratosObraController';
import { ComparativoController } from '../controllers/ComparativoController';
import { ConfigController } from '../controllers/ConfigController';
import { MedicoesController } from '../controllers/MedicoesController';
import { OrigemController } from '../controllers/OrigemController';
import { CustosObraController } from '../controllers/CustosObraController';
import { GastoRetornoController } from '../controllers/GastoRetornoController';
import { ImportacaoController } from '../controllers/ImportacaoController';
import { DashboardController } from '../controllers/DashboardController';
import { ExportarController } from '../controllers/ExportarController';
import { FinanceiroController } from '../controllers/FinanceiroController';
import { SincronizacaoController } from '../controllers/SincronizacaoController';
import { WebhookController } from '../controllers/WebhookController';
import { asyncHandler, requireAuth } from '../middlewares/auth';

export const routes = Router();

// públicas
routes.post('/login', AuthController.login);
routes.post('/logout', AuthController.logout);
// quem chama é o Sienge (sem sessão): a autenticação é o token Bearer do hook, conferido em WebhookService.receber
routes.post('/webhooks/sienge', WebhookController.receber);

// protegidas
routes.get('/me', requireAuth, AuthController.me);
routes.get('/eventos', requireAuth, WebhookController.eventos);
routes.get('/webhooks', requireAuth, WebhookController.status);
routes.post('/webhooks', requireAuth, asyncHandler(WebhookController.registrar));
routes.delete('/webhooks', requireAuth, asyncHandler(WebhookController.remover));
routes.get('/dashboard', requireAuth, asyncHandler(DashboardController.dashboard));
routes.get('/historico', requireAuth, DashboardController.historico);
routes.get('/financeiro', requireAuth, asyncHandler(FinanceiroController.dashboard));
routes.get('/comparativos', requireAuth, ComparativoController.comparativo);
routes.get('/analise-obra', requireAuth, asyncHandler(AnaliseObraController.analise));
routes.get('/origem', requireAuth, OrigemController.fontes);
routes.get('/origem/solicitacao/:id', requireAuth, asyncHandler(OrigemController.solicitacao));
routes.get('/origem/solicitacao/:id/item/:item', requireAuth, asyncHandler(OrigemController.itemSolicitacao));
routes.get('/origem/solicitacao/:id/anexo/:numero', requireAuth, asyncHandler(OrigemController.anexo));
routes.post('/origem/pedidos', requireAuth, asyncHandler(OrigemController.pedidos));
routes.get('/origem/pedido/:pedido/item/:item', requireAuth, asyncHandler(OrigemController.pedidoItem));
routes.get('/gasto-retorno', requireAuth, GastoRetornoController.gastoRetorno);
routes.get('/medicoes', requireAuth, asyncHandler(MedicoesController.medicoes));
routes.get('/contratos-obra', requireAuth, asyncHandler(ContratosObraController.contratos));
routes.get('/custos-obra', requireAuth, asyncHandler(CustosObraController.custos));
routes.get('/exportar/excel', requireAuth, asyncHandler(ExportarController.excel));
routes.get('/config', requireAuth, ConfigController.obter);
routes.put('/config', requireAuth, ConfigController.salvar);
routes.post('/config/testar', requireAuth, asyncHandler(ConfigController.testar));
routes.delete('/config/conexao', requireAuth, ConfigController.desconectar);
routes.get('/quota', requireAuth, ConfigController.quota);
routes.get('/sincronizacao', requireAuth, asyncHandler(SincronizacaoController.opcoes));
routes.post('/sincronizacao/estimar', requireAuth, asyncHandler(SincronizacaoController.estimar));
routes.put('/sincronizacao', requireAuth, SincronizacaoController.salvar);
routes.get('/importar', requireAuth, ImportacaoController.listar);
routes.post('/importar/preview', requireAuth, express.raw({ type: () => true, limit: '25mb' }), asyncHandler(ImportacaoController.preview));
routes.post('/importar/confirmar', requireAuth, ImportacaoController.confirmar);
routes.delete('/importar/:id', requireAuth, ImportacaoController.excluir);
