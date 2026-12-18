// Módulos do painel = telas do menu. O administrador principal (PAINEL_USUARIO do .env) acessa todos;
// cada usuário cadastrado por ele só acessa os módulos marcados.
export const MODULOS = [
  { id: 'geral', nome: 'Visão geral', grupo: '' },
  { id: 'analise-obra', nome: 'Análise da obra', grupo: '' },
  { id: 'comparativos', nome: 'Comparativos', grupo: '' },
  { id: 'resultado-obra', nome: 'Resultado da obra', grupo: '' },
  { id: 'compras', nome: 'Histórico de compras', grupo: 'Suprimentos' },
  { id: 'fornecedores', nome: 'Fornecedores', grupo: 'Suprimentos' },
  { id: 'custos-obra', nome: 'Custos por obra', grupo: 'Suprimentos' },
] as const;

export type ModuloId = (typeof MODULOS)[number]['id'];

export const ehModulo = (v: unknown): v is ModuloId => MODULOS.some(m => m.id === v);

/** Quem está logado: o administrador principal ou um usuário com a lista de módulos liberados. */
export interface Perfil { admin: boolean; modulos: ModuloId[] }

export const todosModulos = (): ModuloId[] => MODULOS.map(m => m.id);

/** O administrador passa em tudo; os demais precisam de ao menos um dos módulos pedidos. */
export const temAcesso = (p: Perfil | undefined, ids: readonly ModuloId[]): boolean =>
  !!p && (p.admin || ids.some(i => p.modulos.includes(i)));
