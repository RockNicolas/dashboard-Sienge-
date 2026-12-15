-- =====================================================================================================================
-- Painel Sienge — desenho do banco de produção (PostgreSQL 15+).
-- ESTE ARQUIVO É SÓ O DESENHO: nada no projeto se conecta a ele. Hoje o painel usa SQLite local (server/src/models/db.ts).
-- Leia docs/banco-de-dados.md para as decisões e o diagrama.
--
-- Convenções
--   • Tudo que vem do Sienge guarda o id original do Sienge (sienge_id) e é escopado por empresa_id (multiempresa).
--   • Dinheiro: numeric(15,2). Quantidades e preços unitários: numeric(15,4)/(15,6) (o Sienge trabalha com 4+ casas).
--   • Datas de negócio: date. Momentos: timestamptz (UTC).
--   • Segredos nunca em claro: senha de usuário = hash (argon2id/scrypt); senha do Sienge = AES-256-GCM (precisa ser
--     reversível porque o Sienge usa Basic Auth); token do webhook e id de sessão = só hash SHA-256.
-- =====================================================================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()

-- ---------------------------------------------------------------------------------------------------------------------
-- 1) EMPRESAS, USUÁRIOS E SEGURANÇA
-- ---------------------------------------------------------------------------------------------------------------------
CREATE TABLE empresas (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome               text        NOT NULL,
  sienge_subdominio  text        NOT NULL UNIQUE,        -- {subdominio}.sienge.com.br; também é o x-sienge-tenant do webhook
  criada_em          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE usuarios (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id         uuid        NOT NULL REFERENCES empresas(id),
  login              text        NOT NULL,
  senha_hash         text        NOT NULL,               -- argon2id (ou scrypt "salt:hash" como hoje); NUNCA a senha
  papel              text        NOT NULL DEFAULT 'leitor' CHECK (papel IN ('admin','editor','leitor')),
  ativo              boolean     NOT NULL DEFAULT true,
  tentativas_falhas  integer     NOT NULL DEFAULT 0,
  bloqueado_ate      timestamptz,                        -- trava depois de N falhas (hoje: 5 por IP, 5 min, em memória)
  ultimo_login_em    timestamptz,
  criado_em          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, login)
);

-- Sessões no banco (hoje ficam na memória e somem ao reiniciar). Guarda só o hash do id que vai no cookie.
CREATE TABLE sessoes (
  id_hash       bytea       PRIMARY KEY,                 -- SHA-256 do sid de 32 bytes aleatórios
  usuario_id    uuid        NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  criada_em     timestamptz NOT NULL DEFAULT now(),
  expira_em     timestamptz NOT NULL,                    -- hoje: 12 h
  ip            inet,
  user_agent    text
);
CREATE INDEX ON sessoes (usuario_id);
CREATE INDEX ON sessoes (expira_em);

-- Credencial de API do Sienge. A senha é CIFRADA (reversível), não "hasheada": o Sienge exige Basic Auth.
-- A chave de cifra NÃO fica no banco: vem de variável de ambiente/cofre (KMS); chave_id permite girar a chave.
CREATE TABLE credenciais_sienge (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id        uuid        NOT NULL UNIQUE REFERENCES empresas(id),
  usuario_api       text        NOT NULL,
  senha_cifrada     bytea       NOT NULL,                -- AES-256-GCM: texto cifrado
  senha_iv          bytea       NOT NULL,                -- 12 bytes aleatórios, novo a cada gravação
  senha_tag         bytea       NOT NULL,                -- tag de autenticação do GCM (16 bytes)
  chave_id          text        NOT NULL,                -- qual chave mestra cifrou (rotação sem perder o que já existe)
  plano             text        CHECK (plano IN ('free','start','special','essencial','enterprise','business','ultimate','infinity')),
  atualizada_em     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auditoria (
  id           bigserial PRIMARY KEY,
  empresa_id   uuid        REFERENCES empresas(id),
  usuario_id   uuid        REFERENCES usuarios(id),
  acao         text        NOT NULL,                     -- 'login','login_falhou','config_alterada','webhook_cadastrado',...
  detalhe      jsonb       NOT NULL DEFAULT '{}',        -- nunca segredos
  ip           inet,
  em           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON auditoria (empresa_id, em DESC);

-- ---------------------------------------------------------------------------------------------------------------------
-- 2) WEBHOOKS E CONTROLE DE SINCRONIZAÇÃO
-- ---------------------------------------------------------------------------------------------------------------------
CREATE TABLE webhooks (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id       uuid        NOT NULL REFERENCES empresas(id),
  sienge_hook_id   text        NOT NULL,                 -- uuid do hook no Sienge (GET /hooks)
  url              text        NOT NULL,                 -- https://<painel>/api/webhooks/sienge
  eventos          text[]      NOT NULL,
  token_hash       bytea       NOT NULL,                 -- SHA-256 do Bearer enviado ao Sienge; o token em claro não é guardado
  ativo            boolean     NOT NULL DEFAULT true,
  criado_em        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, sienge_hook_id)
);

-- Caixa de entrada: grava e responde 200 em <2,5 s; o processamento é assíncrono. id = cabeçalho x-sienge-id (idempotência).
CREATE TABLE webhook_eventos (
  id             text PRIMARY KEY,
  empresa_id     uuid        NOT NULL REFERENCES empresas(id),
  webhook_id     uuid        REFERENCES webhooks(id) ON DELETE SET NULL,
  evento         text        NOT NULL,                   -- cabeçalho x-sienge-event (o corpo não traz o nome)
  payload        jsonb       NOT NULL,                   -- só ids: {"purchaseOrderId": 123}
  status         text        NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','processado','ignorado','erro')),
  tentativas     integer     NOT NULL DEFAULT 0,
  erro           text,
  recebido_em    timestamptz NOT NULL DEFAULT now(),
  processado_em  timestamptz
);
CREATE INDEX ON webhook_eventos (status, recebido_em);
CREATE INDEX ON webhook_eventos (empresa_id, evento, recebido_em DESC);

CREATE TABLE sincronizacoes (
  id           bigserial PRIMARY KEY,
  empresa_id   uuid        NOT NULL REFERENCES empresas(id),
  modulo       text        NOT NULL CHECK (modulo IN ('compras','solicitacoes','financeiro','insumos','fornecedores')),
  origem       text        NOT NULL CHECK (origem IN ('manual','intervalo','webhook')),
  periodo_de   date,
  periodo_ate  date,
  registros    integer,
  erro         text,
  iniciada_em  timestamptz NOT NULL DEFAULT now(),
  concluida_em timestamptz
);
CREATE INDEX ON sincronizacoes (empresa_id, modulo, iniciada_em DESC);

-- Cota diária da API (REST e bulk-data têm limites separados).
CREATE TABLE api_uso (
  empresa_id   uuid    NOT NULL REFERENCES empresas(id),
  dia          date    NOT NULL,
  requisicoes  integer NOT NULL DEFAULT 0,
  bulk         integer NOT NULL DEFAULT 0,
  erros        integer NOT NULL DEFAULT 0,
  cabecalhos   jsonb,                                    -- rate-limit informado pelo Sienge
  PRIMARY KEY (empresa_id, dia)
);

-- "O que puxar do Sienge" (Configurações)
CREATE TABLE config_sync (
  empresa_id    uuid PRIMARY KEY REFERENCES empresas(id),
  periodo       jsonb       NOT NULL,                    -- atalho ou datas
  obras         text[],                                  -- null = todas
  fornecedores  boolean     NOT NULL DEFAULT true,
  financeiro    boolean     NOT NULL DEFAULT true,
  atualizada_em timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------------------------------------------------
-- 3) ESPELHO DO SIENGE — COMPRAS
-- ---------------------------------------------------------------------------------------------------------------------
CREATE TABLE obras (
  empresa_id   uuid NOT NULL REFERENCES empresas(id),
  sienge_id    text NOT NULL,                            -- /enterprises
  nome         text NOT NULL,
  ativa        boolean NOT NULL DEFAULT true,
  PRIMARY KEY (empresa_id, sienge_id)
);

CREATE TABLE fornecedores (
  empresa_id   uuid NOT NULL REFERENCES empresas(id),
  sienge_id    text NOT NULL,                            -- /creditors
  nome         text NOT NULL,
  fantasia     text,
  cnpj_cpf     text,
  cidade       text,
  telefone     text,
  email        text,
  ativo        boolean,
  buscado_em   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, sienge_id)
);

CREATE TABLE pedidos_compra (
  empresa_id         uuid NOT NULL REFERENCES empresas(id),
  sienge_id          text NOT NULL,                      -- número do pedido
  obra_id            text,
  fornecedor_id      text,
  data               date NOT NULL,
  situacao           text,                               -- pendente / aprovado / cancelado...
  autorizado         boolean NOT NULL DEFAULT true,
  atrasado           boolean NOT NULL DEFAULT false,
  comprador          text,
  condicao_pagamento text,
  total_itens        numeric(15,2),                      -- totalAmount (já conferido com a soma dos itens)
  desconto           numeric(15,2) NOT NULL DEFAULT 0,
  acrescimo          numeric(15,2) NOT NULL DEFAULT 0,
  frete              numeric(15,2) NOT NULL DEFAULT 0,
  modificado_em      timestamptz,                        -- modifiedAt: pedido alterado depois disso => rebaixar itens
  itens_baixados_em  timestamptz,
  PRIMARY KEY (empresa_id, sienge_id),
  FOREIGN KEY (empresa_id, obra_id)       REFERENCES obras (empresa_id, sienge_id),
  FOREIGN KEY (empresa_id, fornecedor_id) REFERENCES fornecedores (empresa_id, sienge_id)
);
CREATE INDEX ON pedidos_compra (empresa_id, data);
CREATE INDEX ON pedidos_compra (empresa_id, obra_id, data);

CREATE TABLE pedido_itens (
  empresa_id         uuid NOT NULL,
  pedido_id          text NOT NULL,
  item               integer NOT NULL,
  insumo_id          text,
  codigo             text,
  insumo             text,
  detalhe            text,
  marca              text,
  unidade            text,
  quantidade         numeric(15,4) NOT NULL,
  preco_unitario     numeric(15,6) NOT NULL,             -- bruto
  preco_liquido      numeric(15,6) NOT NULL,             -- netPrice: o que vale (descontos já aplicados)
  valor              numeric(15,2) NOT NULL,             -- quantidade × preço líquido
  prazo_entrega      integer,
  PRIMARY KEY (empresa_id, pedido_id, item),
  FOREIGN KEY (empresa_id, pedido_id) REFERENCES pedidos_compra (empresa_id, sienge_id) ON DELETE CASCADE
);
CREATE INDEX ON pedido_itens (empresa_id, insumo_id);

CREATE TABLE solicitacoes_compra (
  empresa_id    uuid NOT NULL REFERENCES empresas(id),
  sienge_id     text NOT NULL,
  obra_id       text,
  solicitante   text,
  data          date,
  situacao      text,
  buscado_em    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, sienge_id)
);

CREATE TABLE solicitacao_itens (
  empresa_id    uuid NOT NULL,
  solicitacao_id text NOT NULL,
  item          integer NOT NULL,
  insumo_id     text,
  descricao     text,
  unidade       text,
  quantidade    numeric(15,4),
  atendida      numeric(15,4),
  apropriacao   jsonb,                                   -- item do orçamento / entregas (detalhe do item da SC)
  PRIMARY KEY (empresa_id, solicitacao_id, item),
  FOREIGN KEY (empresa_id, solicitacao_id) REFERENCES solicitacoes_compra (empresa_id, sienge_id) ON DELETE CASCADE
);

CREATE TABLE solicitacao_anexos (                         -- só os metadados: o arquivo é baixado do Sienge sob demanda
  empresa_id     uuid NOT NULL,
  solicitacao_id text NOT NULL,
  numero         integer NOT NULL,
  nome           text,
  PRIMARY KEY (empresa_id, solicitacao_id, numero),
  FOREIGN KEY (empresa_id, solicitacao_id) REFERENCES solicitacoes_compra (empresa_id, sienge_id) ON DELETE CASCADE
);

-- Item do pedido ← item(ns) da SC que ele atendeu ("ver SC de origem")
CREATE TABLE pedido_item_origem (
  empresa_id     uuid NOT NULL,
  pedido_id      text NOT NULL,
  item           integer NOT NULL,
  solicitacao_id text NOT NULL,
  solicitacao_item integer NOT NULL,
  quantidade     numeric(15,4),
  PRIMARY KEY (empresa_id, pedido_id, item, solicitacao_id, solicitacao_item),
  FOREIGN KEY (empresa_id, pedido_id, item) REFERENCES pedido_itens (empresa_id, pedido_id, item) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------------------------------------------------
-- 4) ESPELHO DO SIENGE — FINANCEIRO
-- ---------------------------------------------------------------------------------------------------------------------
CREATE TABLE contas_correntes (
  empresa_id   uuid NOT NULL REFERENCES empresas(id),
  sienge_id    text NOT NULL,
  nome         text,
  banco        text,
  tipo         text,                                     -- inclui contas de retenção (fora do caixa)
  ativa        boolean,
  PRIMARY KEY (empresa_id, sienge_id)
);

CREATE TABLE saldos (                                     -- foto do dia por conta
  empresa_id   uuid NOT NULL,
  conta_id     text NOT NULL,
  data         date NOT NULL,
  saldo        numeric(15,2) NOT NULL,
  PRIMARY KEY (empresa_id, conta_id, data),
  FOREIGN KEY (empresa_id, conta_id) REFERENCES contas_correntes (empresa_id, sienge_id)
);

-- Parcelas a pagar e a receber. previsao = lançamento previsto (PPC/PCT/PVRH/PRCL...): fica fora de "pago" e do caixa.
CREATE TABLE parcelas (
  empresa_id       uuid NOT NULL REFERENCES empresas(id),
  tipo             text NOT NULL CHECK (tipo IN ('pagar','receber')),
  titulo_id        text NOT NULL,
  parcela_id       text NOT NULL,
  credor_cliente_id text,
  documento_tipo   text,                                  -- ex.: NFSE; GREC (guia de crédito tributário) não é despesa
  documento_numero text,
  vencimento       date NOT NULL,
  valor_original   numeric(15,2) NOT NULL,
  valor_corrigido  numeric(15,2),
  previsao         boolean NOT NULL DEFAULT false,
  situacao         text    NOT NULL CHECK (situacao IN ('aberta','vencida','quitada')),
  pedido_id        text,                                  -- vínculo com o pedido de compra, quando existir
  modificado_em    timestamptz,
  PRIMARY KEY (empresa_id, tipo, titulo_id, parcela_id)
);
CREATE INDEX ON parcelas (empresa_id, tipo, vencimento);

-- Baixas (pagamentos/recebimentos). com_dinheiro = false para substituição de previsão, cancelamento, abatimento de
-- adiantamento, devolução e distrato: não movem dinheiro e contá-las dobraria a despesa.
CREATE TABLE baixas (
  empresa_id     uuid NOT NULL,
  tipo           text NOT NULL,
  titulo_id      text NOT NULL,
  parcela_id     text NOT NULL,
  baixa_id       text NOT NULL,
  data           date NOT NULL,
  valor          numeric(15,2) NOT NULL,                  -- netAmount
  tipo_operacao  text,
  com_dinheiro   boolean NOT NULL,
  conta_id       text,
  PRIMARY KEY (empresa_id, tipo, titulo_id, parcela_id, baixa_id),
  FOREIGN KEY (empresa_id, tipo, titulo_id, parcela_id) REFERENCES parcelas (empresa_id, tipo, titulo_id, parcela_id) ON DELETE CASCADE
);
CREATE INDEX ON baixas (empresa_id, data) WHERE com_dinheiro;

-- Rateio da parcela por obra / plano financeiro / centro de custo (percentual somando 100 por dimensão)
CREATE TABLE parcela_rateios (
  empresa_id   uuid NOT NULL,
  tipo         text NOT NULL,
  titulo_id    text NOT NULL,
  parcela_id   text NOT NULL,
  dimensao     text NOT NULL CHECK (dimensao IN ('obra','plano','centro_custo')),
  alvo_id      text NOT NULL,
  alvo_nome    text,
  percentual   numeric(7,4) NOT NULL,
  PRIMARY KEY (empresa_id, tipo, titulo_id, parcela_id, dimensao, alvo_id),
  FOREIGN KEY (empresa_id, tipo, titulo_id, parcela_id) REFERENCES parcelas (empresa_id, tipo, titulo_id, parcela_id) ON DELETE CASCADE
);
CREATE INDEX ON parcela_rateios (empresa_id, dimensao, alvo_id);

CREATE TABLE movimentos_bancarios (
  empresa_id   uuid NOT NULL REFERENCES empresas(id),
  sienge_id    text NOT NULL,
  conta_id     text NOT NULL,
  data         date NOT NULL,
  valor        numeric(15,2) NOT NULL,                    -- negativo = saída
  historico    text,
  transferencia_interna boolean NOT NULL DEFAULT false,   -- fora do caixa
  PRIMARY KEY (empresa_id, sienge_id)
);
CREATE INDEX ON movimentos_bancarios (empresa_id, data);

-- ---------------------------------------------------------------------------------------------------------------------
-- 5) ORÇAMENTO DA OBRA (insumos orçado × pendente × atendido)
-- ---------------------------------------------------------------------------------------------------------------------
CREATE TABLE obra_insumos (
  empresa_id    uuid NOT NULL,
  obra_id       text NOT NULL,
  insumo_id     text NOT NULL,
  item_orcamento text NOT NULL DEFAULT '',                -- '' = fora do orçamento (aparece na planilha)
  tipo          text,
  servico       text,
  orcado        numeric(15,2) NOT NULL DEFAULT 0,
  pendente      numeric(15,2) NOT NULL DEFAULT 0,
  atendido      numeric(15,2) NOT NULL DEFAULT 0,
  buscado_em    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, obra_id, insumo_id, item_orcamento),
  FOREIGN KEY (empresa_id, obra_id) REFERENCES obras (empresa_id, sienge_id)
);

-- ---------------------------------------------------------------------------------------------------------------------
-- 6) CONTRATOS DO SUPRIMENTOS E MEDIÇÕES (supply-contracts)
-- ---------------------------------------------------------------------------------------------------------------------
-- lado = 'fornecedor' (contractType CONTRACTOR: a empresa contrata, é custo) ou 'cliente' (CONTRACTED: a empresa é contratada,
-- é receita). valor_total é o do contrato inteiro (mão de obra + material de TODAS as obras dele); o Sienge não divide por obra.
CREATE TABLE contratos (
  empresa_id     uuid NOT NULL REFERENCES empresas(id),
  documento_id   text NOT NULL,
  numero         text NOT NULL,
  lado           text NOT NULL CHECK (lado IN ('fornecedor','cliente')),
  parte_id       text NOT NULL,                           -- supplierId ou customerId
  parte_nome     text,
  objeto         text,
  situacao       text NOT NULL,                           -- PENDING / PARTIALLY_MEASURED / FULLY_MEASURED / COMPLETED / RESCINDED
  autorizado     boolean NOT NULL,
  data           date, inicio date, fim date,
  valor_total    numeric(15,2) NOT NULL,
  PRIMARY KEY (empresa_id, documento_id, numero)
);

CREATE TABLE contrato_obras (                              -- em quais obras o contrato vale (N:N)
  empresa_id     uuid NOT NULL,
  documento_id   text NOT NULL,
  numero         text NOT NULL,
  obra_id        text NOT NULL,
  PRIMARY KEY (empresa_id, documento_id, numero, obra_id),
  FOREIGN KEY (empresa_id, documento_id, numero) REFERENCES contratos (empresa_id, documento_id, numero) ON DELETE CASCADE,
  FOREIGN KEY (empresa_id, obra_id) REFERENCES obras (empresa_id, sienge_id)
);

-- A medição é sempre de UMA obra (buildingId): aqui o valor por obra é exato.
CREATE TABLE medicoes_contrato (
  empresa_id     uuid NOT NULL,
  documento_id   text NOT NULL,
  numero         text NOT NULL,
  obra_id        text NOT NULL,
  medicao        integer NOT NULL,
  data           date NOT NULL,
  vencimento     date,
  mao_de_obra    numeric(15,2) NOT NULL DEFAULT 0,
  material       numeric(15,2) NOT NULL DEFAULT 0,
  total_liberar  numeric(15,2) NOT NULL,                  -- valueToRelease: valor bruto (o da nota)
  total_liquido  numeric(15,2) NOT NULL,                  -- netValue: depois das retenções
  autorizada     boolean NOT NULL,
  liberada       boolean NOT NULL,
  finalizada     boolean NOT NULL,
  observacao     text,
  PRIMARY KEY (empresa_id, documento_id, numero, obra_id, medicao),
  FOREIGN KEY (empresa_id, documento_id, numero) REFERENCES contratos (empresa_id, documento_id, numero) ON DELETE CASCADE
);
CREATE INDEX ON medicoes_contrato (empresa_id, obra_id, data);
