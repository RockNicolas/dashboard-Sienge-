// Tipos de domínio e contratos da API (importados também pelo frontend, apenas como tipo).

/**
 * Item de pedido de compra do Sienge (GET /purchase-orders + /purchase-orders/{id}/items, spec purchase-orders-v1).
 * Ao lado de cada campo, o nome original na API.
 */
export interface Compra {
  data: string;            // date (data do pedido)
  pedido: string;          // formattedPurchaseOrderId (parâmetro 415) ou id
  fornecedorId: string;    // supplierId
  fornecedor: string;      // nome do credor (/creditors/{supplierId}); o pedido não traz o nome
  insumoId: string;        // resourceId (Id do insumo = número/código do insumo no Sienge)
  insumo: string;          // resourceDescription
  un: string;              // unitOfMeasure
  qtd: number;             // quantity
  preco: number;           // netPrice (preço unitário líquido); sem ele, unitPrice
  valor: number;           // quantity × preço líquido (a API não manda o total do item)
  prazoEntrega: number | null;
  obraId: string;          // buildingId do pedido ('' = pedido sem obra)
  obra: string;            // nome da obra (/enterprises)
  item: number;            // itemNumber
  codigo: string;          // resourceCode (código auxiliar do insumo)
  detalhe: string;         // detailDescription
  marca: string;           // trademarkDescription
  precoUnitario: number;   // unitPrice (antes de desconto/acréscimo)
  situacao: string;        // status: PENDING | PARTIALLY_DELIVERED | FULLY_DELIVERED | CANCELED
  autorizado: boolean;     // authorized
  atrasado: boolean;       // deliveryLate (algum item com entrega em atraso)
  comprador: string;       // buyerId (usuário do Sienge)
  condicaoPagamento: string; // paymentCondition
}

/** Credor do Sienge (GET /creditors, spec creditor-v1). Campos vazios quando o Sienge não mandou. */
export interface FornecedorCadastro {
  id: string;              // id
  nome: string;            // name
  fantasia: string;        // tradeName
  cnpj: string;            // cnpj (ou cpf)
  cidade: string;          // address.cityName (o endereço do credor não traz UF)
  telefone: string;        // phones[] (o principal): ddd + number
  email: string;           // contacts[].email (o primeiro)
  ativo: boolean;          // active
}

export interface Consumo {
  data: string;
  obraId: string;
  obra: string;
  insumoId: string;
  insumo: string;
  un: string;
  qtd: number;
  valor: number;
}

export interface Obra { id: string; nome: string }

export interface Dados { compras: Compra[]; consumos: Consumo[]; obras: Obra[]; fornecedores?: FornecedorCadastro[] }

export interface Filtros {
  from: string; to: string; obraId?: string;
  obrasIds?: string[];   // sem obra específica: só estas (as escolhidas em Configurações). Ausente = sem restrição.
}

// ---------- respostas do dashboard ----------
export interface PontoMensal { mes: string; valor: number }

export interface Resumo {
  comprado: number; consumido: number; saldo: number; pctConsumido: number;
  fornecedores: number; insumos: number; pedidos: number; obras: number;
  obrasComCompra: number;  // obras com pedido de compra no período
  ticketMedio: number;     // valor médio por pedido
  compradoMensal: PontoMensal[]; consumidoMensal: PontoMensal[];
}

export interface ConsumoMaterial {
  insumoId: string; insumo: string; un: string; qtd: number; valor: number; mensal: PontoMensal[];
}

export interface RankingFornecedor {
  fornecedorId: string; fornecedor: string; valor: number; participacao: number;
  pedidos: number; itens: number; prazoMedio: number | null;
  acumulado: number;              // % acumulado no ranking (curva ABC de fornecedores)
  classe: 'A' | 'B' | 'C';
  ticketMedio: number;            // valor médio por pedido
  obras: number;                  // obras atendidas
  atrasados: number;              // pedidos com entrega em atraso (deliveryLate)
  ultimaCompra: string;           // AAAA-MM-DD
  topInsumos: { insumo: string; valor: number }[];
  cadastro: FornecedorCadastro | null;   // credor no Sienge (null enquanto não foi buscado)
  ids: string[];         // códigos de credor unidos neste lugar do ranking (mesmo CNPJ ou mesmo nome)
}

/** Histórico de compras de um material (insumo) no período. */
export interface HistoricoMaterial {
  insumoId: string; insumo: string; un: string;   // insumoId = número do insumo no Sienge (resourceId)
  codigo: string;                 // código auxiliar do insumo (resourceCode), quando cadastrado
  compras: number;                // linhas de pedido
  pedidos: number;
  fornecedores: number;
  qtd: number; valor: number;
  precoMin: number; precoMedio: number; precoMax: number;
  variacao: number;               // (máx − mín) / mín, em %
  ultimoPreco: number; ultimaData: string; ultimoFornecedor: string;
  precoMensal: PontoMensal[];     // preço médio ponderado de cada mês
}

/** Material comprado por obra (pela obra do pedido de compra). */
export interface CompraObra {
  obraId: string; obra: string; valor: number; participacao: number;
  pedidos: number; fornecedores: number; insumos: number;
  mensal: PontoMensal[]; topInsumos: { insumo: string; valor: number }[];
}

export interface ConsumoObra {
  obraId: string; obra: string; valor: number; participacao: number;
  mensal: PontoMensal[]; topInsumos: { insumo: string; valor: number }[];
}

export interface ItemABC {
  insumoId: string; insumo: string; un: string; qtd: number; valor: number;
  participacao: number; acumulado: number; classe: 'A' | 'B' | 'C';
}

export interface UsoPorObra { obraId: string; obra: string; qtd: number; valor: number; pctDoComprado: number }

export interface CompradoVsConsumido {
  insumoId: string; insumo: string; un: string;
  comprado: number; consumido: number; saldo: number; pctUso: number; valorComprado: number;
  porObra: UsoPorObra[];
}

export interface VariacaoPreco {
  insumo: string; un: string; min: number; max: number; medio: number; variacao: number;
  melhorFornecedor?: string; economiaPotencial: number;
}

export interface DashboardData {
  resumo: Resumo;
  consumoMaterial: ConsumoMaterial[];
  fornecedores: RankingFornecedor[];
  obras: ConsumoObra[];
  abc: ItemABC[];
  compradoVsConsumido: CompradoVsConsumido[];
  variacaoPreco: VariacaoPreco[];
  historico: HistoricoMaterial[];
  compras: Compra[];              // linhas de compra do período, mais recentes primeiro (até LIMITE_COMPRAS)
  comprasTotal: number;           // total de linhas no período (pode passar do que veio em `compras`)
  comprasObra: CompraObra[];
}

// ---------- sincronização: o que puxar do Sienge (escolhido ao cadastrar o usuário de API) ----------
/** Período puxado do Sienge: atalhos relativos a hoje (andam com o calendário) ou datas fixas. */
export type PeriodoSync = 'mes' | 'mes-passado' | '3m' | '6m' | 'ano' | '12m' | 'personalizado';

export interface ConfigSync {
  periodo: PeriodoSync;
  de: string; ate: string;          // só no personalizado (ate '' = até hoje)
  obras: string[] | null;           // null = todas as obras que o usuário de API enxerga
  fornecedores: boolean;            // cadastro de credores (/creditors) → nome, CNPJ, contato
  insumosObra: boolean;             // Insumos da Obra (bulk building/resources) → Custos por obra
  financeiro: boolean;              // contas a pagar/receber e caixa (bulk outcome/income/bank-movement) → Resultado da obra
}

/** Datas (data do pedido) que o período escolhido representa hoje. */
export interface JanelaSync { de: string; ate: string }

export interface OpcoesSync {
  config: ConfigSync | null;        // null = ainda não escolhido
  obras: Obra[];                    // obras que o usuário de API enxerga no Sienge (/enterprises)
  aviso: string | null;             // ex.: não conseguiu listar as obras
  mock: boolean;
}

/** Requisições que as escolhas vão gastar (REST e bulk-data têm cotas diárias separadas). */
export interface EstimativaSync {
  janela: JanelaSync;
  pedidos: number;                  // pedidos (válidos) das obras escolhidas no período
  porObra: { id: string; nome: string; pedidos: number; pendentes: number }[]; // pendentes = itens ainda não baixados
  semObra: number;                  // pedidos sem obra (entram só com "todas as obras")
  rest: { obras: number; listagem: number; itens: number; fornecedores: number; financeiro: number; total: number };
  bulk: { insumosObra: number; financeiro: number; total: number };
  porAtualizacao: { rest: number; bulk: number }; // depois da 1ª carga, a cada atualização
  gastoNaEstimativa: number;        // REST que esta estimativa gastou listando os pedidos (a sincronização reaproveita)
  plano: PlanoSienge | null;
  hoje: { rest: number | null; bulk: number | null }; // quanto ainda dá para usar hoje (null = sem plano)
  dias: number;                     // dias para terminar a 1ª carga (1 = cabe hoje; 0 = sem plano para calcular)
  mock: boolean;
}

export interface DashboardResponse extends DashboardData {
  mock: boolean;
  de: string; ate: string; // período usado (sem filtro de datas: o período sincronizado ou os últimos 12 meses)
  janela: (JanelaSync & { periodo: PeriodoSync }) | null; // o que vem do Sienge (null = sem escolha: segue o filtro)
  aviso: string | null;    // sincronização com o Sienge falhou ou ficou parcial (cota, conexão...)
  usuario: string;
  atualizado: string;
  obrasDisponiveis: Obra[];
  escopoObras: string[] | null;  // obras de "O que puxar" (null = sem restrição: "Todas as obras" é a empresa)
  sincronias: Sincronias;
  quota: QuotaInfo;
  anterior: ResumoAnterior | null;   // mesmo tamanho de período, logo antes do filtro (setas ▲▼ da Visão geral)
}

/** Última busca de cada módulo e se já passou do intervalo em que o painel atualiza sozinho. */
export interface SincroniaModulo { em: string | null; velho: boolean }
export interface Sincronias { compras: SincroniaModulo; insumos: SincroniaModulo; financeiro: SincroniaModulo }

/** Totais de compras do período imediatamente anterior ao filtro, para as variações dos cards. */
export interface ResumoAnterior {
  de: string; ate: string;
  comprado: number; pedidos: number; ticketMedio: number;
  fornecedores: number; insumos: number; obrasComCompra: number;
  semDados: boolean;       // o período anterior não foi sincronizado (comparar não faz sentido)
}

// ---------- comparativos: semanal / mensal / anual ----------
export type GrupoComparativo = 'semana' | 'mes' | 'ano';

/** Um dos períodos comparados. */
export interface PeriodoComparado {
  de: string; ate: string;       // AAAA-MM-DD
  rotulo: string;                // "nov/26", "03/11 a 09/11/26", "2026"
  semDados: boolean;             // fora do que foi sincronizado do Sienge
}

/** Um número no período atual, no anterior e no mesmo período do ano passado (null no anual). */
export interface Metrica { atual: number; anterior: number; anoAnterior: number | null }

export interface PontoComparativo {
  periodo: string;               // chave do período (AAAA-MM, AAAA-MM-DD da segunda-feira ou AAAA)
  rotulo: string;
  comprado: number; compradoAnoAnterior: number | null;
  receitas: number; despesas: number;
}

export interface FornecedorComparado { id: string; nome: string; atual: number; anterior: number; diferenca: number }

export interface MaterialComparado {
  insumoId: string; insumo: string; un: string;
  qtdAtual: number; qtdAnterior: number;
  precoAtual: number | null; precoAnterior: number | null;   // preço médio (valor ÷ quantidade); null sem compra no período
  valorAtual: number; valorAnterior: number;
  impactoPreco: number | null;   // (preço atual − anterior) × qtd atual: quanto o preço encareceu/barateou a compra
}

export interface ObraComparada {
  obraId: string; obra: string;
  compradoAtual: number; compradoAnterior: number;
  receitasAtual: number; receitasAnterior: number;
  despesasAtual: number; despesasAnterior: number;
}

export interface ComparativoResponse {
  mock: boolean;
  agrupar: GrupoComparativo;
  ref: string;                   // data de referência (o período atual é o que contém esta data)
  parcial: boolean;              // período atual ainda em andamento: os anteriores são cortados no mesmo ponto
  periodos: { atual: PeriodoComparado; anterior: PeriodoComparado; anoAnterior: PeriodoComparado | null };
  compras: { comprado: Metrica; pedidos: Metrica; ticketMedio: Metrica; itens: Metrica; fornecedores: Metrica; materiais: Metrica };
  resultado: { receitas: Metrica; despesas: Metrica; resultado: Metrica; recebido: Metrica; pago: Metrica };
  serie: PontoComparativo[];     // últimos 12 meses / 12 semanas / 5 anos até o período atual
  fornecedores: FornecedorComparado[];
  materiais: MaterialComparado[];
  obras: ObraComparada[];
  avisos: string[];              // ex.: período anterior não sincronizado
}

// ---------- origem dos dados no Sienge ----------
/** Solicitação de compra (SC) que originou um item de pedido (GET /purchase-orders/{id}/items/{n}/purchase-requests). */
export interface SolicitacaoOrigem { solicitacao: string; item: string; quantidade: number }

export interface OrigemPedidoItem {
  pedido: string; item: number;
  solicitacoes: SolicitacaoOrigem[];   // vazio = pedido sem solicitação (feito direto)
  buscadoEm: string;                   // quando veio do Sienge (fica guardado: a origem não muda)
}

/** SCs das linhas que estão na tela. semCota = parou de buscar para não gastar a reserva da cota do dia. */
export interface OrigemLote { itens: OrigemPedidoItem[]; semCota: boolean }

export interface ItemSolicitacao {
  item: number;                // itemNumber
  insumoId: string; insumo: string;   // productId, productDescription
  detalhe: string; marca: string;
  qtd: number; un: string;     // quantity, unitySymbol
  precoEstimado: number;       // estimatedPrice (0 = não informado)
  observacao: string;
}

/** Solicitação de compra (GET /purchase-requests/{id} + /purchase-requests/all/items). A API não traz o nome do solicitante nem do departamento. */
export interface SolicitacaoCompra {
  id: string;
  obraId: string; obra: string;
  departamentoId: string;      // departamentId (grafia do Sienge)
  solicitante: string;         // requesterUser (usuário do Sienge)
  data: string;                // requestDate
  observacao: string;          // notes
  situacao: string;            // status: PENDING | PARTIALLY_ATTENDED | FULLY_ATTENDED | CANCELED
  itens: ItemSolicitacao[];
  anexos?: AnexoSolicitacao[]; // ausente = não deu para consultar (ver avisoAnexos)
  avisoAnexos?: string;
  buscadoEm: string;
}

export interface AnexoSolicitacao { numero: number; nome: string; descricao: string } // attachmentNumber, name, description

/** Apropriação do item da SC (buildings-appropriations). A API manda só a referência e o %; o nome sai do orçamento da obra. */
export interface ApropriacaoSC {
  unidadeId: string; unidade: string;   // buildingUnitId e, quando o orçamento da obra está salvo, o nome
  referencia: string; servico: string;  // costEstimationItemReference e a descrição do item do orçamento
  pct: number; qtd: number;             // percentage e quantidade do item × %
}

/** Entrega prevista do item da SC (delivery-requirements). */
export interface EntregaSC { data: string; prevista: number; entregue: number; saldoCancelado: boolean }

export interface DetalheItemSC { apropriacoes: ApropriacaoSC[]; entregas: EntregaSC[]; buscadoEm: string }

/** Quando cada fonte foi atualizada pela última vez (null = nunca). */
export interface FontesDados {
  mock: boolean;
  conectado: boolean;
  compras: { em: string; de: string; ate: string } | null;   // pedidos de compra (período sincronizado)
  fornecedores: string | null;   // cadastro de credores
  custos: string | null;         // Insumos da Obra (a mais recente entre as obras)
  financeiro: string | null;     // contas a pagar/receber e caixa
  obrasEscolhidas: number | null; // null = todas as obras que o usuário de API enxerga
}

export interface Sincronizacao {
  id: number; em: string; de: string; ate: string;
  compras: number; consumos: number; comprado: number; consumido: number;
}

// ---------- custos por obra: Insumos da Obra (bulk-data/v1/building/resources, spec bulk-data-building-resource-v1) ----------
// Mesma regra do "Relatório de Apropriações de Insumos" do Sienge.

/** Apropriação de obra de um insumo (pendente: saldo de pedido/contrato; atendida: NF de compra/medição). */
export interface ApropriacaoInsumo {
  documento: string;       // documentLabel, ex.: "NF/001", "CT/0001"
  data: string;            // date (emissão do título; para medições, data da medição)
  edt: string;             // costEstimationItemReference (item do orçamento na EDT)
  servico: string;         // costEstimationItemDescription
  unidade: string;         // buildingUnitName (unidade construtiva)
  qtd: number;             // quantity
  pct: number;             // percentage
  valor: number;           // value
}

/** Item do orçamento em que o insumo está (buildingCostEstimationItems). */
export interface OrcamentoInsumo {
  edt: string;             // wbsCode
  servico: string;         // description
  unidade: string;         // buildingUnitName
  qtd: number;             // quantity (orçada)
  valor: number;           // totalPrice (orçado, sem BDI e sem encargos)
}

export interface InsumoObra {
  obraId: string; obra: string;                 // buildingId, buildingName
  insumoId: string; insumo: string;             // id, description
  codigo: string;                               // resourceCode
  un: string;                                   // unitOfMeasure
  categoria: string;                            // category: MATERIAL, LABOR, EQUIPMENT, OTHER…
  grupo: string;                                // resourceGroup
  detalhe: string; marca: string;               // detailDescription, trademarkDescription
  precoUnitario: number;                        // unitPrice
  orcamento: OrcamentoInsumo[];
  pendentes: ApropriacaoInsumo[];               // buildingAppropriations.pending
  atendidas: ApropriacaoInsumo[];               // buildingAppropriations.attended
}

/** Orçado × pendente × atendido. `saldo` = orçado − atendido − pendente (negativo = passou do orçamento). */
export interface TotaisCusto {
  orcado: number;
  pendente: number;        // comprometido: saldos de pedidos e contratos
  atendido: number;        // realizado até hoje: NFs de compra e medições
  atendidoPeriodo: number; // realizado com data no período do filtro
  saldo: number;
}

export interface CustoCategoria extends TotaisCusto { categoria: string; nome: string }
export interface CustoServico extends TotaisCusto { edt: string; servico: string }
export interface CustoInsumo extends TotaisCusto {
  insumoId: string; insumo: string; un: string; categoria: string;   // insumoId = código do insumo (id)
  codigo: string;                                                     // código auxiliar (resourceCode)
  qtdOrcada: number; qtdPendente: number; qtdAtendida: number;
  foraOrcamento: boolean;   // comprado/apropriado sem item de orçamento que contenha este insumo
}

export interface CustoObra extends TotaisCusto {
  obraId: string; obra: string;
  categorias: CustoCategoria[];
  servicos: CustoServico[];
  insumos: CustoInsumo[];
  atualizado: string | null;   // quando os insumos desta obra vieram do Sienge
  orcamentoDaPlanilha: boolean; // orçado veio dos itens da planilha, porque o insumo não trouxe item de orçamento
  foraOrcamento: number;        // insumos apropriados que não estão na planilha
}

/** Item da planilha de orçamento (bulk-data building-cost-estimation-items), versão atual. */
export interface ItemPlanilha {
  edt: string;             // wbsCode
  servico: string;         // description
  unidade: string;         // buildingUnitName
  un: string;              // unitOfMeasure
  qtd: number;             // quantity
  valor: number;           // totalPrice
  categorias: { categoria: string; valor: number }[]; // pricesByCategory
}

export interface CustosObraResponse {
  mock: boolean;
  aviso: string | null;
  obras: CustoObra[];
  aguardando: Obra[];          // obras do filtro ainda não sincronizadas (cota bulk-data do dia)
}

// ---------- módulo financeiro (contas a pagar, a receber, caixa e bancos) ----------
export type SituacaoParcela = 'aberta' | 'vencida' | 'quitada';

/** Rateio de um lançamento (plano financeiro, centro de custo ou obra), em % do valor. */
export interface Rateio { id: string; nome: string; pct: number }

/** Linha da "Apropriação de despesas por centro de custo" do Sienge: centro de custo + plano financeiro + %. */
export interface Apropriacao { centroCustoId: string; centroCusto: string; planoId: string; plano: string; pct: number }

interface ParcelaBase {
  empresaId: string; empresa: string;
  tituloId: string; parcelaId: string;
  documento: string;           // tipo + número, ex.: "TRCT ISADORA MARQUES"
  documentoTipo: string;       // ex.: "TRCT"
  documentoNome: string;       // ex.: "TERMO DE RESCISÃO DO CONTRATO DE TRABALHO"
  numeroDocumento: string;
  emissao: string;             // AAAA-MM-DD
  vencimento: string;
  competencia: string;
  dataBase: string;            // data base da parcela
  indexador: string;           // ex.: "REAL"
  valor: number;               // valor original da parcela, sem o que foi baixado sem dinheiro (substituição, cancelamento…)
  previsao?: boolean;          // documento de previsão financeira do Sienge (PPC, PCT, PVRH…): ainda não é conta
  desconto: number;
  impostos: number;            // impostos retidos
  saldo: number;               // em aberto
  situacao: SituacaoParcela;
  apropriacoes: Apropriacao[];
  planos: Rateio[];            // plano financeiro (categoria)
  centrosCusto: Rateio[];
  obras: Rateio[];             // apropriação por obra (filtro e análise por obra)
}

/** Dados do título que só o REST /bills traz (o bulk de parcelas não tem). */
export interface TituloInfo {
  id: string;
  observacao: string;
  valorTotal: number;          // valor bruto do título (soma impostos e desconto)
  desconto: number;
  parcelas: number;
  pedidoCompra: string;
  contrato: string;
  origem: string;              // ex.: "Contas a Pagar", "Folha de Pagamento"
}

/** Título (a pagar ou a receber) como no cadastro de títulos do Sienge: parcelas agrupadas + dados do título. */
export interface Titulo {
  tipo: 'pagar' | 'receber';
  tituloId: string;
  documentoTipo: string; documentoNome: string; numeroDocumento: string;
  empresa: string; parceiroId: string; parceiro: string;   // credor (pagar) ou cliente (receber)
  emissao: string; competencia: string;
  valorTotal: number; desconto: number; impostos: number;
  parcelas: number; parcelasQuitadas: number;
  quitado: number; saldo: number;                         // pago/recebido e em aberto
  proximoVencimento: string | null;
  situacao: SituacaoParcela;   // quitada = todas baixadas; vencida = alguma parcela atrasada
  autorizado: boolean;         // a pagar: todas as parcelas autorizadas (a receber: sempre true)
  apropriacoes: Apropriacao[];
  obras: Rateio[];
  observacao: string; origem: string;
  pedidoCompra: string; contrato: string;                 // a pagar
  unidade: string; condicao: string;                      // a receber: unidade principal e condição de pagamento
}

export interface ContaPagar extends ParcelaBase {
  credorId: string; credor: string;
  pago: number;                // soma líquida dos pagamentos
  ultimoPagamento: string | null;
  autorizada: boolean;
}

export interface ContaReceber extends ParcelaBase {
  clienteId: string; cliente: string;
  recebido: number;            // soma líquida dos recebimentos
  ultimoRecebimento: string | null;
  inadimplencia: string;       // situação de inadimplência como vem do Sienge (valores não documentados)
  unidade: string;             // unidade principal (imóvel)
  origem: string;              // módulo de origem, ex.: "Medições"
  condicao: string;            // condição de pagamento (TC), ex.: "PM"
  parcelaNumero: string;       // "1", ou "1/2" conforme parâmetro 651 do Sienge
}

export interface MovimentoBancario {
  id: string;
  data: string;
  empresaId: string; empresa: string;
  conta: string;               // número da conta corrente
  valor: number;               // positivo = entrada, negativo = saída
  operacao: string;            // nome da operação
  historico: string;
  conciliado: boolean;
  tituloId: string | null;     // título vinculado (a pagar ou a receber)
  parceiro: string;            // credor ou cliente
  planos: Rateio[];
  obras: Rateio[];
}

export interface ContaCorrente {
  conta: string; nome: string;
  banco: string; agencia: string; tipo: string;
  empresaId: string; empresa: string;
  ativa: boolean;
}

export interface SaldoConta {
  conta: string; empresaId: string;
  data: string;
  saldo: number;
  conciliado: number;          // saldo conciliado
}

export interface DadosFinanceiros {
  pagar: ContaPagar[];
  receber: ContaReceber[];
  movimentos: MovimentoBancario[];
  contas: ContaCorrente[];
  saldos: SaldoConta[];
  titulos: TituloInfo[];          // a pagar (/bills)
  titulosReceber: TituloInfo[];   // a receber (/accounts-receivable/receivable-bills, por cliente)
  obras: Obra[];
}

export type Agrupamento = 'mes' | 'semana';

export interface FiltrosFinanceiro extends Filtros { agrupar: Agrupamento }

/** Um ponto da série mensal/semanal. `periodo` = AAAA-MM (mês) ou AAAA-MM-DD da segunda-feira (semana). */
export interface PontoFinanceiro {
  periodo: string;
  aPagar: number; pago: number;          // parcelas a pagar com vencimento no período
  aReceber: number; recebido: number;    // parcelas a receber com vencimento no período
  entradas: number; saidas: number;      // movimentos de caixa e bancos no período
  saldoAcumulado: number;                // entradas − saídas acumulado desde o início do filtro
}

export interface ResumoFinanceiro {
  aPagar: number; pago: number; pagarAberto: number; pagarVencido: number; parcelasPagar: number;
  pagarPrevisto: number; receberPrevisto: number; // previsões em aberto do período, fora dos totais acima
  aReceber: number; recebido: number; receberAberto: number; receberVencido: number; parcelasReceber: number;
  entradas: number; saidas: number; resultadoCaixa: number;
  saldoBancos: number | null;            // null com filtro de obra (saldo de conta não é por obra)
}

export interface FinanceiroObra {
  obraId: string; obra: string;
  aPagar: number; pagarAberto: number; pagarVencido: number; pago: number;
  aReceber: number; receberAberto: number; receberVencido: number; recebido: number;
  entradas: number; saidas: number; resultado: number;   // entradas − saídas
  pagarPrevisto: number; receberPrevisto: number;        // previsões em aberto, fora de aPagar/aReceber
}

/** Despesas (contas a pagar) de uma obra abertas pelo plano financeiro: material, mão de obra, serviços… */
export interface DespesaObra {
  obraId: string; obra: string; total: number;
  planos: { plano: string; valor: number }[];             // maior primeiro
}

export interface TotalParceiro { nome: string; total: number; aberto: number; vencido: number; parcelas: number }
export interface TotalPlano { plano: string; entradas: number; saidas: number }

export interface ParcelaResumo {
  tipo: 'pagar' | 'receber';
  parceiro: string; documento: string; obra: string;
  vencimento: string; valor: number; saldo: number; situacao: SituacaoParcela;
}

export interface SaldoContaDetalhe extends SaldoConta { nome: string; banco: string; empresa: string }

export interface FinanceiroData {
  resumo: ResumoFinanceiro;
  serie: PontoFinanceiro[];
  porObra: FinanceiroObra[];
  despesasObra: DespesaObra[];
  credores: TotalParceiro[];
  clientes: TotalParceiro[];
  planos: TotalPlano[];
  vencidas: ParcelaResumo[];             // maiores parcelas vencidas (pagar e receber)
  proximos: ParcelaResumo[];             // vencimentos dos próximos 30 dias
  saldos: SaldoContaDetalhe[];
  movimentos: MovimentoBancario[];       // últimos movimentos do período
  titulosPagar: Titulo[];                // títulos com parcela vencendo no período (mais recentes primeiro)
  titulosReceber: Titulo[];
}

export interface FinanceiroResponse extends FinanceiroData {
  mock: boolean;
  aviso: string | null;
  atualizado: string | null;             // última sincronização financeira
  agrupar: Agrupamento;
  de: string; ate: string;
}

// ---------- configuração do Sienge e cota diária da API ----------
export interface PlanoSienge {
  id: string;
  nome: string;
  rest: number;            // requisições REST por dia
  bulk: number;            // requisições bulk-data por dia
}

export interface ConfigPublica {
  usarMock: boolean;       // preferência salva
  mockEfetivo: boolean;    // true se estiver mostrando dados de demonstração agora
  subdominio: string;
  usuario: string;
  senhaDefinida: boolean;  // a senha nunca volta para o navegador
  endpointConsumo: string;
  plano: string;           // id do plano contratado ('' = não informado)
  planos: PlanoSienge[];   // opções disponíveis
  sincronizacao: ConfigSync | null; // o que puxar do Sienge (null = ainda não escolhido)
}

export interface ConfigEntrada {
  usarMock?: boolean;
  subdominio?: string;
  usuario?: string;
  senha?: string;          // vazio/ausente = mantém a senha salva
  endpointConsumo?: string;
  plano?: string;
}

/** Plano escolhido no painel × limite que o Sienge informa nos cabeçalhos. */
export interface VerificacaoPlano {
  escolhido: PlanoSienge | null;
  limiteApi: number | null;           // x-ratelimit-limit-day da última resposta (null = ainda não visto)
  planoApi: PlanoSienge | null;       // plano que corresponde a esse limite
  confere: boolean | null;            // null = não dá para conferir ainda
  mensagem: string;
}

export interface QuotaInfo {
  conectado: boolean;        // há usuário de API configurado (sem ele, não há cota a mostrar)
  dia: string;
  usadas: number;
  erros: number;
  limite: number;            // 0 = sem limite definido
  restante: number | null;   // null quando não há limite
  pct: number;               // 0–100 (0 sem limite)
  bulkUsadas: number;        // requisições bulk-data hoje (cota separada)
  bulkLimite: number;        // 0 = sem plano definido
  headers: Record<string, string> | null; // cabeçalhos de rate limit devolvidos pela API, se houver
  plano: VerificacaoPlano;
  serie: { dia: string; requisicoes: number; erros: number }[];
}

export interface TesteConexao { ok: boolean; mensagem: string }

// ---------- importação de relatórios (PDF do Sienge) ----------
export interface ItemApropriacao {
  insumoId: string; insumo: string; un: string;
  qtd: number; precoMedio: number; total: number; participacao: number; acumulado: number;
}

export interface RelatorioApropriacoes {
  tipo: 'curva-abc-apropriacoes';
  de: string;              // AAAA-MM-DD
  ate: string;
  itens: ItemApropriacao[];
  totalGeral: number | null; // "Total geral" impresso no relatório
  somaItens: number;
  confere: boolean;          // soma dos itens bate com o total geral
  avisos: string[];
}

export interface ImportPreview {
  token: string;
  arquivo: string;
  tipo: RelatorioApropriacoes['tipo'];
  tituloTipo: string;
  de: string; ate: string;
  linhas: number;
  totalGeral: number | null;
  somaItens: number;
  confere: boolean;
  avisos: string[];
  amostra: ItemApropriacao[];
}

export interface Importacao {
  id: number; criado: string; tipo: string; arquivo: string;
  obraId: string; obra: string; de: string; ate: string;
  linhas: number; total: number; distribuido: boolean;
}

export interface ImportConfirmacao {
  token: string;
  obraId?: string;     // obra existente
  obraNova?: string;   // ou nome de uma obra nova
  distribuir: boolean; // distribui o consumo pelos meses do período (proporcional aos dias)
}

export interface ImportResultado {
  importacao: Importacao;
  substituiu: Importacao | null;   // importação anterior da mesma obra e período, que foi trocada
  demoDesativado: boolean;         // o modo demonstração foi desligado para mostrar os dados importados
}

export interface ImportListagem { importacoes: Importacao[]; obras: Obra[] }

// ---------- análise da obra: quanto gastou, com quem, e por que uma obra gastou mais que outra ----------
export interface ObraResumo {
  obraId: string; obra: string;
  comprado: number;              // pedidos de compra no período
  participacao: number;          // % do comprado de todas as obras
  pedidos: number; ticketMedio: number; fornecedores: number; materiais: number;
  maiorFornecedor: string;       // '' sem compras
  despesas: number | null;       // contas a pagar com vencimento no período (null = financeiro não sincronizado)
  medido: number | null;         // medições faturadas ao cliente, pela competência
  custo: number | null;          // contas a pagar pela competência
}

export interface FornecedorDaObra {
  id: string; nome: string; valor: number; participacao: number; pedidos: number; atrasados: number;
  principais: string[];          // materiais em que mais se gastou com ele nesta obra
  ids: string[];                 // códigos de credor das compras dele nesta obra
}

export interface MaterialDaObra {
  insumoId: string; insumo: string; un: string; qtd: number; valor: number; participacao: number;
  preco: number | null;          // preço médio nesta obra (valor ÷ quantidade)
  precoOutras: number | null;    // preço médio nas outras obras (null = nenhuma outra comprou)
  acimaDasOutras: number | null; // (preço − preço das outras) × quantidade; negativo = pagou menos
}

export interface OrcamentoDaObra { orcado: number; atendido: number; pendente: number; saldo: number; atualizado: string | null }

export interface FinanceiroDaObra {
  despesas: number; pago: number; aberto: number; vencido: number; receitas: number; recebido: number;
  previsto: number; // previsões de pagamento em aberto (ainda sem nota ou medição)
  planos: { plano: string; valor: number }[]; // despesas por plano financeiro
}

/** Nota ao cliente com origem "Medições" no contas a receber. */
export interface Medicao {
  documento: string; cliente: string; competencia: string; vencimento: string;
  valor: number; impostos: number;   // impostos retidos na nota
  recebido: number; saldo: number; situacao: SituacaoParcela;
}

/** Medição faturada ao cliente × custo lançado, os dois pela competência (quando o serviço foi feito). */
export interface MedidoCusto {
  medido: number; custo: number; impostos: number; recebido: number; vencido: number;
  meses: { periodo: string; medido: number; custo: number }[]; // AAAA-MM, em ordem
  medicoes: Medicao[];
}

export interface DetalheObra extends ObraResumo {
  medicao: MedidoCusto | null;          // null = financeiro não sincronizado
  mensal: PontoMensal[];
  rankingFornecedores: FornecedorDaObra[];
  rankingMateriais: MaterialDaObra[];
  orcamento: OrcamentoDaObra | null;    // acumulado da obra (null = Insumos da Obra ainda não buscados)
  financeiro: FinanceiroDaObra | null;
}

/** A diferença de um material entre a obra A e a B. Comprado pelas duas: efeitoPreco + efeitoQtd = diferenca. */
export interface MaterialDiferenca {
  insumoId: string; insumo: string; un: string;
  qtdA: number; qtdB: number; precoA: number | null; precoB: number | null;
  valorA: number; valorB: number; diferenca: number;
  efeitoPreco: number;           // (preço A − preço B) × quantidade A
  efeitoQtd: number;             // (quantidade A − quantidade B) × preço B
}

/** Por que A comprou mais (ou menos) que B: preco + quantidade + soA + soB = total. */
export interface DiferencaObras {
  total: number;                 // comprado A − comprado B
  preco: number; quantidade: number;
  soA: number;                   // materiais que só A comprou (positivo)
  soB: number;                   // materiais que só B comprou (negativo)
  materiais: MaterialDiferenca[];
  fornecedores: { id: string; nome: string; valorA: number; valorB: number; diferenca: number }[];
  planos: { plano: string; valorA: number; valorB: number; diferenca: number }[];
}

export interface AnaliseObraResponse {
  mock: boolean;
  aviso: string | null;
  de: string; ate: string;
  obras: ObraResumo[];           // todas as obras do escopo, maior gasto primeiro
  semObra: number;               // comprado em pedidos sem obra (não entra em nenhuma)
  obra: DetalheObra | null;
  comparada: DetalheObra | null;
  diferenca: DiferencaObras | null;
}

// ---------- Webhooks do Sienge e atualização ao vivo ----------

/** Parte do painel que o evento do Sienge afeta. */
export type ModuloAfetado = 'compras' | 'solicitacoes' | 'financeiro' | 'fornecedores' | 'orcamento' | 'contratos';

/** Aviso enviado ao navegador pelo canal ao vivo (SSE `/api/eventos`). */
export interface AvisoAoVivo {
  tipo: 'dados';
  modulos: ModuloAfetado[];
  eventos: number;   // quantos webhooks foram juntados neste aviso
  em: string;        // ISO
}

export interface WebhookStatus {
  /** Caminho que o Sienge deve chamar (a URL pública = endereço do painel + este caminho). */
  caminho: string;
  cadastrado: boolean;
  hookId: string;
  url: string;
  eventos: string[];
  eventosDisponiveis: string[];
  resumo: { pendentes: number; erros: number; ultimas24h: number; ultimo: string | null };
  recentes: { id: string; recebido: string; evento: string; status: string; erro: string | null }[];
  navegadoresConectados: number;
}

// ---------- Contratos e medições do Suprimentos (supply-contracts) ----------

/** CONTRACTOR = a empresa contrata (custo: subempreiteiros, serviços); CONTRACTED = a empresa é contratada (receita, do cliente). */
export type LadoContrato = 'fornecedor' | 'cliente';

export interface ContratoObra {
  chave: string;                // "documento/número" — identifica o contrato no Sienge
  documento: string; numero: string;
  lado: LadoContrato;
  parteId: string; parte: string;   // fornecedor (custo) ou cliente (receita)
  objeto: string;
  situacao: 'pendente' | 'em medição' | 'totalmente medido' | 'concluído' | 'rescindido';
  autorizado: boolean;
  data: string; inicio: string; fim: string;
  valor: number;                // mão de obra + material do contrato (soma de TODAS as obras dele)
  obrasDoContrato: number;      // em quantas obras o contrato vale; >1 = o valor não é só desta obra
  medido: number;               // medições desta obra: "total a liberar" (valor bruto, o da nota)
  liquido: number;              // medições desta obra: total líquido (depois de retenções)
  medicoes: number;
  ultimaMedicao: string | null;
  pct: number | null;           // medido ÷ valor, em %; só quando o contrato é só desta obra
  aMedir: number | null;        // valor − medido; só quando o contrato é só desta obra
}

export interface MedicaoContrato {
  contrato: string;             // chave do contrato
  numero: number;
  data: string; vencimento: string;
  maoDeObra: number; material: number;
  bruto: number;                // total a liberar
  liquido: number;
  autorizada: boolean; liberada: boolean; finalizada: boolean;
  observacao: string; responsavel: string;
  /** Medição ao cliente: "emitida" se há nota a receber do mesmo valor nesta obra, "sem nota" se não (conferido pelo valor). */
  nota: 'emitida' | 'sem nota' | null;
}

export interface ResumoContratos {
  contratos: number;
  valor: number;                // só dos contratos que são só desta obra
  medido: number;               // todas as medições desta obra
  aMedir: number;               // só dos contratos que são só desta obra
  contratosMultiObra: number;
}

export interface ContratosObraResponse {
  disponivel: boolean;          // false = demonstração ou sem obra escolhida
  aviso: string | null;
  obraId: string; obra: string;
  atualizado: string | null;
  fornecedores: ResumoContratos;
  clientes: ResumoContratos & { semNota: number; semNotaValor: number };
  contratos: ContratoObra[];
  medicoes: MedicaoContrato[];
}

// ---------- Tela "Medições": todas as obras juntas ----------

export interface MedicaoLinha extends MedicaoContrato {
  obraId: string; obra: string;
  lado: LadoContrato;
  parte: string;                // fornecedor (custo) ou cliente (receita)
  contratoNumero: string;
  objeto: string;
}

export interface MedicoesResponse {
  disponivel: boolean;          // false = demonstração
  aviso: string | null;
  obras: { obraId: string; obra: string; atualizado: string | null }[];
  cliente: { medicoes: number; bruto: number; liquido: number; semNota: number; semNotaValor: number };
  fornecedor: { medicoes: number; bruto: number; liquido: number };
  mensal: { periodo: string; cliente: number; fornecedor: number }[];   // AAAA-MM, total a liberar
  medicoes: MedicaoLinha[];
}

// ---------- Gasto × Retorno (visão da diretoria) ----------

/** Grupos de custo pelo plano financeiro do Sienge. */
export type CategoriaCusto =
  | 'Mão de obra própria' | 'Equipamentos e veículos' | 'Materiais' | 'Serviços e subempreiteiros'
  | 'Impostos sobre a receita' | 'Adiantamentos a fornecedores' | 'Outros';

export interface GastoRetornoObra {
  obraId: string; obra: string;
  gasto: number;                // contas a pagar da obra (sem previsões), pela competência
  pago: number; aPagar: number;
  receita: number;              // contas a receber da obra (sem previsões), pela competência
  medido: number;               // parte da receita que veio de medições
  recebido: number; aReceber: number; vencido: number;
  resultado: number;            // receita − gasto
  margem: number | null;        // resultado ÷ receita, em %
  caixa: number;                // recebido − pago
  categorias: { categoria: CategoriaCusto; valor: number; pct: number }[];
}

export interface ConferenciaItem {
  id: string;
  titulo: string;               // o que tem que bater com o quê
  rotuloA: string; a: number;
  rotuloB: string; b: number;
  diferenca: number;            // a − b
  ok: boolean;
  explicacao: string;
}

export interface GastoRetornoDetalhe extends GastoRetornoObra {
  contrato: { valor: number; medido: number; aMedir: number; pct: number | null } | null; // contrato com o cliente
  mensal: { periodo: string; gasto: number; receita: number; acumulado: number }[];
  maioresDespesas: { credor: string; valor: number; categoria: CategoriaCusto }[];
  conferencia: ConferenciaItem[];
}

export interface GastoRetornoResponse {
  mock: boolean;
  aviso: string | null;
  de: string; ate: string;
  total: Pick<GastoRetornoObra, 'gasto' | 'pago' | 'receita' | 'recebido' | 'resultado' | 'margem'>;
  obras: GastoRetornoObra[];
  obra: GastoRetornoDetalhe | null;   // com obra escolhida
}
