import type {
  Agrupamento, AnaliseObraResponse, ComparativoResponse, ConfigEntrada, ConfigPublica, ConfigSync, CustosObraResponse, DashboardResponse, DetalheItemSC, EstimativaSync, FinanceiroResponse, FontesDados, GrupoComparativo, ImportConfirmacao, ImportListagem, ImportPreview, ImportResultado, JanelaSync, OpcoesSync, OrigemLote, OrigemPedidoItem, QuotaInfo, Sincronizacao, SolicitacaoCompra, TesteConexao, UsuarioEntrada, UsuarioPainel, UsuariosResponse,
} from '@server/types';

export class NaoAutenticado extends Error {}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (r.status === 401 && !url.endsWith('/login')) throw new NaoAutenticado();
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.erro ?? r.statusText);
  return body as T;
}

/**
 * Nome de obra com o código na frente ("500 · Residencial X") em toda tela, filtro, gráfico e busca.
 * shortcut: percorre a resposta toda e troca `obra` (ao lado de `obraId`) e `nome` das listas `obras`/`obrasDisponiveis`;
 * campo novo com nome de obra fora desses dois formatos precisa entrar aqui.
 */
const comCodigo = (id: unknown, nome: unknown) =>
  typeof id === 'string' && id && typeof nome === 'string' && nome && !nome.startsWith(`${id} · `) ? `${id} · ${nome}` : nome;

function codigoNasObras<T>(v: T, chave = ''): T {
  if (Array.isArray(v)) return v.map(x => codigoNasObras(x, chave)) as T;
  if (!v || typeof v !== 'object') return v;
  const o = v as Record<string, unknown>;
  const listaDeObras = ['obras', 'obrasDisponiveis', 'aguardando'].includes(chave);
  const r: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(o)) r[k] = codigoNasObras(x, k);
  if ('obraId' in o && 'obra' in o) r.obra = comCodigo(o.obraId, o.obra);
  else if (listaDeObras && 'id' in o && 'nome' in o) r.nome = comCodigo(o.id, o.nome);
  return r as T;
}

const reqObras = <T>(url: string, init?: RequestInit) => req<T>(url, init).then(codigoNasObras);

const json = (method: string, body: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

export interface FiltrosUI { from: string; to: string; obra: string }

export const api = {
  login: (usuario: string, senha: string) =>
    req<{ ok: true }>('/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario, senha }),
    }),
  logout: () => req<{ ok: true }>('/api/logout', { method: 'POST' }),
  dashboard: (f: FiltrosUI, forcar = false) => {
    const q = new URLSearchParams();
    if (f.from) q.set('from', f.from);
    if (f.to) q.set('to', f.to);
    if (f.obra) q.set('obra', f.obra);
    if (forcar) q.set('forcar', '1');
    return reqObras<DashboardResponse>('/api/dashboard?' + q);
  },
  /** Gasto, fornecedores e materiais de uma obra; com `comparar`, o porquê da diferença entre duas. */
  analiseObra: (f: FiltrosUI, comparar: string) => {
    const q = new URLSearchParams();
    if (f.from) q.set('from', f.from);
    if (f.to) q.set('to', f.to);
    if (f.obra) q.set('obra', f.obra);
    if (comparar) q.set('comparar', comparar);
    return reqObras<AnaliseObraResponse>('/api/analise-obra?' + q);
  },
  historico: () => req<Sincronizacao[]>('/api/historico'),
  financeiro: (f: FiltrosUI, agrupar: Agrupamento, forcar = false) => {
    const q = new URLSearchParams({ agrupar });
    if (f.from) q.set('from', f.from);
    if (f.to) q.set('to', f.to);
    if (f.obra) q.set('obra', f.obra);
    if (forcar) q.set('forcar', '1');
    return reqObras<FinanceiroResponse>('/api/financeiro?' + q);
  },
  /** Comparativo semanal/mensal/anual: só lê o que já está salvo (não gasta cota do Sienge). */
  comparativos: (agrupar: GrupoComparativo, ref: string, obra: string) => {
    const q = new URLSearchParams({ agrupar });
    if (ref) q.set('ref', ref);
    if (obra) q.set('obra', obra);
    return reqObras<ComparativoResponse>('/api/comparativos?' + q);
  },
  custosObra: (f: FiltrosUI, forcar = false) => {
    const q = new URLSearchParams();
    if (f.from) q.set('from', f.from);
    if (f.to) q.set('to', f.to);
    if (f.obra) q.set('obra', f.obra);
    if (forcar) q.set('forcar', '1');
    return reqObras<CustosObraResponse>('/api/custos-obra?' + q);
  },
  /** Relatório em Excel (gerado no servidor). Devolve o arquivo e o nome sugerido. */
  exportarExcel: async (f: FiltrosUI, secoes: string[], graficos: boolean) => {
    const q = new URLSearchParams({ secoes: secoes.join(',') });
    if (f.from) q.set('from', f.from);
    if (f.to) q.set('to', f.to);
    if (f.obra) q.set('obra', f.obra);
    if (graficos) q.set('graficos', '1');
    const r = await fetch('/api/exportar/excel?' + q);
    if (r.status === 401) throw new NaoAutenticado();
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro ?? r.statusText);
    return { blob: await r.blob(), cabecalho: r.headers.get('Content-Disposition') };
  },
  config: () => req<ConfigPublica>('/api/config'),
  salvarConfig: (c: ConfigEntrada) => req<ConfigPublica>('/api/config', json('PUT', c)),
  testarConfig: (c: ConfigEntrada) => req<TesteConexao>('/api/config/testar', json('POST', c)),
  desconectarSienge: () => req<ConfigPublica>('/api/config/conexao', { method: 'DELETE' }),
  quota: () => req<QuotaInfo>('/api/quota'),
  /** Quando cada fonte do Sienge foi atualizada (tela Origem dos dados). */
  origem: () => req<FontesDados>('/api/origem'),
  /** SC de origem de um item de pedido (busca no Sienge uma vez e o painel guarda). */
  origemPedidoItem: (pedido: string, item: number) =>
    req<OrigemPedidoItem>(`/api/origem/pedido/${encodeURIComponent(pedido)}/item/${item}`),
  /** SCs de várias linhas de uma vez (as guardadas não gastam cota). */
  origemPedidos: (itens: { pedido: string; item: number }[]) => req<OrigemLote>('/api/origem/pedidos', json('POST', { itens })),
  /** Dados e insumos de uma SC (2 requisições na primeira vez). */
  solicitacao: (id: string) => reqObras<SolicitacaoCompra>(`/api/origem/solicitacao/${encodeURIComponent(id)}`),
  /** Apropriação e entregas de um item da SC (2 requisições na primeira vez). */
  itemSolicitacao: (id: string, item: number) => req<DetalheItemSC>(`/api/origem/solicitacao/${encodeURIComponent(id)}/item/${item}`),
  anexoSolicitacao: async (id: string, numero: number) => {
    const r = await fetch(`/api/origem/solicitacao/${encodeURIComponent(id)}/anexo/${numero}`);
    if (r.status === 401) throw new NaoAutenticado();
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro ?? r.statusText);
    return { blob: await r.blob(), cabecalho: r.headers.get('Content-Disposition') };
  },
  /** O que puxar do Sienge: escolha salva + obras que o usuário de API enxerga. */
  sincronizacao: () => req<OpcoesSync>('/api/sincronizacao'),
  /** Cota que as escolhas gastam (mudar o período lista os pedidos de novo no Sienge). */
  estimarSincronizacao: (c: ConfigSync) => req<EstimativaSync>('/api/sincronizacao/estimar', json('POST', c)),
  salvarSincronizacao: (c: ConfigSync) => req<{ config: ConfigSync; janela: JanelaSync }>('/api/sincronizacao', json('PUT', c)),
  /** Cadastro de usuários e módulos (só o administrador principal). */
  usuarios: () => req<UsuariosResponse>('/api/usuarios'),
  criarUsuario: (u: UsuarioEntrada) => req<UsuarioPainel>('/api/usuarios', json('POST', u)),
  atualizarUsuario: (usuario: string, u: UsuarioEntrada) => req<UsuarioPainel>(`/api/usuarios/${encodeURIComponent(usuario)}`, json('PUT', u)),
  excluirUsuario: (usuario: string) => req<{ ok: true }>(`/api/usuarios/${encodeURIComponent(usuario)}`, { method: 'DELETE' }),
  importacoes: () => req<ImportListagem>('/api/importar'),
  importarPreview: (arq: File) =>
    req<ImportPreview>('/api/importar/preview', {
      method: 'POST', headers: { 'Content-Type': 'application/pdf', 'X-Arquivo': encodeURIComponent(arq.name) }, body: arq,
    }),
  importarConfirmar: (c: ImportConfirmacao) => req<ImportResultado>('/api/importar/confirmar', json('POST', c)),
  importarExcluir: (id: number) => req<{ ok: true }>(`/api/importar/${id}`, { method: 'DELETE' }),
};
