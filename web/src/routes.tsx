import type { ReactNode } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import type { ModuloId } from '@server/modulos';
import Layout from './components/Layout';
import { useDashboard } from './hooks/useDashboard';
import LoginPage from './pages/LoginPage';
import GeralPage from './pages/GeralPage';
import ComprasPage from './pages/ComprasPage';
import FornecedoresPage from './pages/FornecedoresPage';
import CustosObraPage from './pages/CustosObraPage';
import ResultadoObraPage from './pages/ResultadoObraPage';
import ComparativosPage from './pages/ComparativosPage';
import AnaliseObraPage from './pages/AnaliseObraPage';
import ConfigPage from './pages/ConfigPage';
import OrigemPage from './pages/OrigemPage';
import UsuariosPage from './pages/UsuariosPage';
import ErroPage from './pages/ErroPage';
// Telas ocultas por enquanto (foco em Visão geral + Suprimentos). Para voltar com uma delas,
// descomente o import, o item do MENU e a rota correspondente.
// import UsoPage from './pages/UsoPage';
// import MaterialPage from './pages/MaterialPage';
// import ObrasPage from './pages/ObrasPage';
// import AbcPage from './pages/AbcPage';
// import PrecosPage from './pages/PrecosPage';
// import HistoricoPage from './pages/HistoricoPage';
// import ImportPage from './pages/ImportPage';
// import FinanceiroPage from './pages/FinanceiroPage';
// import ContasPagarPage from './pages/ContasPagarPage';
// import ContasReceberPage from './pages/ContasReceberPage';
// import CaixaPage from './pages/CaixaPage';

// Menu lateral: uma rota por tela; `secao` abre um grupo no menu.
// Configurações fica no rodapé do menu (não é um módulo).
// `modulo` = o que o administrador libera para cada usuário (server/src/modulos.ts); sem acesso, o item some do menu.
export const MENU: { to: string; label: string; icone: string; modulo: ModuloId; end?: boolean; secao?: string }[] = [
  { to: '/', label: 'Visão geral', icone: 'home', modulo: 'geral', end: true },
  { to: '/analise-obra', label: 'Análise da obra', icone: 'lupa', modulo: 'analise-obra' },
  { to: '/comparativos', label: 'Comparativos', icone: 'compare', modulo: 'comparativos' },
  { to: '/resultado-obra', label: 'Resultado da obra', icone: 'chart', modulo: 'resultado-obra' },
  // a seção vai em todos os itens do grupo: se o primeiro estiver oculto, o título continua aparecendo no primeiro visível
  { to: '/compras', label: 'Histórico de compras', icone: 'clock', modulo: 'compras', secao: 'Suprimentos' },
  { to: '/fornecedores', label: 'Fornecedores', icone: 'truck', modulo: 'fornecedores', secao: 'Suprimentos' },
  { to: '/custos-obra', label: 'Custos por obra', icone: 'building', modulo: 'custos-obra', secao: 'Suprimentos' },
  // { to: '/comprado-consumido', label: 'Comprado × Consumido', icone: 'compare', secao: 'Compras e consumo' },
  // { to: '/material', label: 'Consumo de material', icone: 'box' },
  // { to: '/obras', label: 'Consumo por obra', icone: 'building' },
  // { to: '/abc', label: 'Insumos que mais gastam', icone: 'chart' },
  // { to: '/precos', label: 'Oportunidades de preço', icone: 'tag' },
  // { to: '/financeiro', label: 'Financeiro geral', icone: 'money', secao: 'Financeiro' },
  // { to: '/contas-pagar', label: 'Contas a pagar', icone: 'out' },
  // { to: '/contas-receber', label: 'Contas a receber', icone: 'in' },
  // { to: '/caixa', label: 'Caixa e bancos', icone: 'bank' },
  // { to: '/historico', label: 'Histórico', icone: 'clock', secao: 'Sistema' },
  // { to: '/importar', label: 'Importar relatórios', icone: 'upload' },
];

/** Títulos das telas que não estão no menu lateral. */
export const OUTRAS_TELAS: Record<string, string> = { '/configuracoes': 'Configurações', '/origem-dados': 'Origem dos dados', '/usuarios': 'Usuários' };

/** Tela de um módulo (ou só do administrador): sem acesso, vai para a primeira tela liberada. */
function Acesso({ modulo, children }: { modulo: ModuloId | 'admin'; children: ReactNode }) {
  const { dados } = useDashboard();
  if (!dados) return null;
  if (modulo === 'admin' ? dados.admin : dados.modulos.includes(modulo)) return <>{children}</>;
  return <Navigate to={MENU.find(m => dados.modulos.includes(m.modulo))?.to ?? '/origem-dados'} replace />;
}
const com = (modulo: ModuloId | 'admin', tela: ReactNode) => <Acesso modulo={modulo}>{tela}</Acesso>;

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage />, errorElement: <ErroPage /> },
  {
    path: '/',
    element: <Layout />,
    errorElement: <ErroPage />,
    children: [
      { index: true, element: com('geral', <GeralPage />) },
      { path: 'analise-obra', element: com('analise-obra', <AnaliseObraPage />) },
      { path: 'comparativos', element: com('comparativos', <ComparativosPage />) },
      { path: 'compras', element: com('compras', <ComprasPage />) },
      { path: 'fornecedores', element: com('fornecedores', <FornecedoresPage />) },
      { path: 'custos-obra', element: com('custos-obra', <CustosObraPage />) },
      { path: 'resultado-obra', element: com('resultado-obra', <ResultadoObraPage />) },
      { path: 'configuracoes', element: com('admin', <ConfigPage />) },
      { path: 'usuarios', element: com('admin', <UsuariosPage />) },
      { path: 'origem-dados', element: <OrigemPage /> },
      // { path: 'comprado-consumido', element: <UsoPage /> },
      // { path: 'material', element: <MaterialPage /> },
      // { path: 'obras', element: <ObrasPage /> },
      // { path: 'abc', element: <AbcPage /> },
      // { path: 'precos', element: <PrecosPage /> },
      // { path: 'financeiro', element: <FinanceiroPage /> },
      // { path: 'contas-pagar', element: <ContasPagarPage /> },
      // { path: 'contas-receber', element: <ContasReceberPage /> },
      // { path: 'caixa', element: <CaixaPage /> },
      // { path: 'historico', element: <HistoricoPage /> },
      // { path: 'importar', element: <ImportPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);
