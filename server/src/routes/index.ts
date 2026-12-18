import express, { Router } from 'express';
import { AnaliseObraController } from '../controllers/AnaliseObraController';
import { AuthController } from '../controllers/AuthController';
import { ComparativoController } from '../controllers/ComparativoController';
import { ConfigController } from '../controllers/ConfigController';
import { OrigemController } from '../controllers/OrigemController';
import { CustosObraController } from '../controllers/CustosObraController';
import { ImportacaoController } from '../controllers/ImportacaoController';
import { DashboardController } from '../controllers/DashboardController';
import { ExportarController } from '../controllers/ExportarController';
import { FinanceiroController } from '../controllers/FinanceiroController';
import { SincronizacaoController } from '../controllers/SincronizacaoController';
import { UsuariosController } from '../controllers/UsuariosController';
import { asyncHandler, requireAdmin, requireAuth, requireModulo } from '../middlewares/auth';
import type { ModuloId } from '../modulos';

export const routes = Router();

// públicas
routes.post('/login', AuthController.login);
routes.post('/logout', AuthController.logout);

// protegidas: `modulo(...)` = logado e com acesso a um dos módulos; `admin` = só o administrador principal (PAINEL_USUARIO)
const modulo = (...ids: ModuloId[]) => [requireAuth, requireModulo(...ids)];
const admin = [requireAuth, requireAdmin];

routes.get('/me', requireAuth, AuthController.me);
// o dashboard alimenta o menu e os filtros de todas as telas: qualquer módulo basta (o controller tira os detalhes de compras de quem não tem esses módulos)
routes.get('/dashboard', requireAuth, asyncHandler(DashboardController.dashboard));
routes.get('/historico', requireAuth, DashboardController.historico);
routes.get('/financeiro', modulo('resultado-obra'), asyncHandler(FinanceiroController.dashboard));
routes.get('/comparativos', modulo('comparativos'), ComparativoController.comparativo);
routes.get('/analise-obra', modulo('analise-obra'), asyncHandler(AnaliseObraController.analise));
routes.get('/origem', requireAuth, OrigemController.fontes);
routes.get('/origem/solicitacao/:id', modulo('compras', 'fornecedores'), asyncHandler(OrigemController.solicitacao));
routes.get('/origem/solicitacao/:id/item/:item', modulo('compras', 'fornecedores'), asyncHandler(OrigemController.itemSolicitacao));
routes.get('/origem/solicitacao/:id/anexo/:numero', modulo('compras', 'fornecedores'), asyncHandler(OrigemController.anexo));
routes.post('/origem/pedidos', modulo('compras', 'fornecedores'), asyncHandler(OrigemController.pedidos));
routes.get('/origem/pedido/:pedido/item/:item', modulo('compras', 'fornecedores'), asyncHandler(OrigemController.pedidoItem));
routes.get('/custos-obra', modulo('custos-obra'), asyncHandler(CustosObraController.custos));
routes.get('/exportar/excel', requireAuth, asyncHandler(ExportarController.excel)); // o controller filtra as seções pelos módulos
routes.get('/quota', requireAuth, ConfigController.quota);

// só o administrador: conexão com o Sienge, o que puxar, importação de relatórios e cadastro de usuários
routes.get('/config', admin, ConfigController.obter);
routes.put('/config', admin, ConfigController.salvar);
routes.post('/config/testar', admin, asyncHandler(ConfigController.testar));
routes.delete('/config/conexao', admin, ConfigController.desconectar);
routes.get('/sincronizacao', admin, asyncHandler(SincronizacaoController.opcoes));
routes.post('/sincronizacao/estimar', admin, asyncHandler(SincronizacaoController.estimar));
routes.put('/sincronizacao', admin, SincronizacaoController.salvar);
routes.get('/importar', admin, ImportacaoController.listar);
routes.post('/importar/preview', admin, express.raw({ type: () => true, limit: '25mb' }), asyncHandler(ImportacaoController.preview));
routes.post('/importar/confirmar', admin, ImportacaoController.confirmar);
routes.delete('/importar/:id', admin, ImportacaoController.excluir);
routes.get('/usuarios', admin, UsuariosController.listar);
routes.post('/usuarios', admin, UsuariosController.criar);
routes.put('/usuarios/:usuario', admin, UsuariosController.atualizar);
routes.delete('/usuarios/:usuario', admin, UsuariosController.excluir);
