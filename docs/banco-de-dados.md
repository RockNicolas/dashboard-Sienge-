# Banco de dados — desenho de produção

> **Só desenho.** Nada no projeto se conecta a este banco. Hoje o painel grava em SQLite local
> (`server/src/models/db.ts`, arquivo `data/painel.db`). O DDL completo está em [`schema.sql`](schema.sql) (PostgreSQL 15+).

## Por que sair do SQLite

| Hoje (SQLite local) | Produção (PostgreSQL) |
|---|---|
| Um arquivo no disco do PC, dentro do OneDrive | Servidor gerenciado, backup automático, point-in-time recovery |
| Sessões na memória (caem a cada reinício) | Sessões em tabela, com expiração e revogação |
| Registros financeiros como JSON (`fin_registros.json`) | Tabelas tipadas e indexadas (parcelas, baixas, rateios) |
| Uma empresa só | `empresa_id` em tudo: várias empresas/tenants |
| Chave de cifra do Sienge ao lado do banco | Chave fora do banco (variável de ambiente / cofre) |

## Diagrama

```mermaid
erDiagram
  empresas ||--o{ usuarios : tem
  empresas ||--o| credenciais_sienge : "1 credencial de API"
  empresas ||--o{ webhooks : cadastra
  empresas ||--o{ obras : tem
  usuarios ||--o{ sessoes : abre
  webhooks ||--o{ webhook_eventos : recebe

  obras ||--o{ pedidos_compra : "compras da obra"
  fornecedores ||--o{ pedidos_compra : vende
  pedidos_compra ||--|{ pedido_itens : contem
  pedido_itens ||--o{ pedido_item_origem : "atende"
  solicitacoes_compra ||--|{ solicitacao_itens : contem
  solicitacoes_compra ||--o{ solicitacao_anexos : anexa
  solicitacao_itens ||--o{ pedido_item_origem : "origem"

  parcelas ||--o{ baixas : "pagas/recebidas por"
  parcelas ||--o{ parcela_rateios : "rateada em"
  contas_correntes ||--o{ saldos : "saldo diario"
  contas_correntes ||--o{ movimentos_bancarios : movimenta
  obras ||--o{ obra_insumos : "orcamento"

  empresas {
    uuid id PK
    text sienge_subdominio UK
  }
  usuarios {
    uuid id PK
    text login
    text senha_hash
    text papel
  }
  credenciais_sienge {
    uuid empresa_id FK
    text usuario_api
    bytea senha_cifrada
    bytea senha_iv
    bytea senha_tag
    text chave_id
  }
  webhooks {
    text sienge_hook_id
    text url
    bytea token_hash
  }
  webhook_eventos {
    text id PK "x-sienge-id"
    text evento
    jsonb payload
    text status
  }
  pedidos_compra {
    text sienge_id
    date data
    numeric total_itens
    numeric frete
  }
  pedido_itens {
    int item
    numeric quantidade
    numeric preco_liquido
    numeric valor
  }
  parcelas {
    text tipo
    date vencimento
    bool previsao
    text situacao
  }
  baixas {
    date data
    numeric valor
    bool com_dinheiro
  }
```

## Grupos de tabelas

1. **Empresas, usuários e segurança** — `empresas`, `usuarios`, `sessoes`, `credenciais_sienge`, `auditoria`.
2. **Webhooks e sincronização** — `webhooks`, `webhook_eventos` (caixa de entrada), `sincronizacoes`, `api_uso` (cota REST/bulk por dia), `config_sync` ("O que puxar do Sienge").
3. **Compras (espelho do Sienge)** — `obras`, `fornecedores`, `pedidos_compra`, `pedido_itens`, `solicitacoes_compra` (+ itens e anexos), `pedido_item_origem`.
4. **Financeiro (espelho do Sienge)** — `parcelas` (pagar e receber), `baixas`, `parcela_rateios` (obra / plano / centro de custo), `movimentos_bancarios`, `contas_correntes`, `saldos`.
5. **Orçamento da obra** — `obra_insumos` (orçado × pendente × atendido).
6. **Contratos e medições** — `contratos`, `contrato_obras` (N:N), `medicoes_contrato` (sempre de uma obra: o valor por obra é exato; o valor do contrato é do contrato todo).

## Decisões que valem registrar

- **O banco é espelho, o Sienge é a fonte.** Toda tabela do espelho guarda o id original (`sienge_id`) e pode ser reconstruída
  a partir do Sienge. O que o painel *cria* (usuários, config, auditoria) é o único dado sem outra cópia — esse precisa de backup.
- **Regras de conferência viram colunas, não código solto.** `parcelas.previsao` e `baixas.com_dinheiro` guardam as regras
  que tiramos da conferência com o Sienge (previsão PPC/PCT/PVRH/PRCL fora do "pago"; substituição, cancelamento, abatimento
  de adiantamento, devolução e distrato não movem dinheiro; GREC não é despesa; contas de retenção e transferências internas
  fora do caixa). Com isso a consulta SQL de "pago" e "caixa" é simples e auditável.
- **Preço líquido é o que vale.** `pedido_itens.preco_liquido` (netPrice) e `valor = quantidade × preço líquido`; o bruto
  fica em `preco_unitario` só para mostrar o desconto.
- **Idempotência do webhook** pelo `x-sienge-id` (chave primária de `webhook_eventos`): reenvio do Sienge não duplica.
- **Pedido alterado ⇒ itens baixados de novo.** `pedidos_compra.modificado_em` > `itens_baixados_em` marca o pedido para rebaixar
  (hoje já é assim com `modifiedAt`; o webhook só antecipa o aviso).
- **Multiempresa desde o início.** `empresa_id` entra na chave primária das tabelas do espelho. Se algum dia houver só uma
  empresa, custa uma coluna; se houver mais, evita refazer o banco.
- **Dinheiro em `numeric(15,2)`**, nunca `float`. Preços unitários em `numeric(15,6)`.

## Segredos: o que é hash, o que é cifra

| Dado | Como é guardado | Por quê |
|---|---|---|
| Senha de usuário do painel | **Hash** (scrypt hoje; argon2id no banco novo), com salt por usuário | Só precisamos *conferir* a senha, nunca recuperá-la |
| Senha do usuário de API do Sienge | **Cifrada** (AES-256-GCM, IV novo a cada gravação, tag de autenticação) | O Sienge usa Basic Auth: precisamos enviar a senha de volta, então tem de ser reversível. Um hash não serve |
| Token do webhook | **Só o hash SHA-256**; o token em claro vai uma vez ao Sienge e é descartado | Conferimos o `Authorization: Bearer` que chega; nunca precisamos relê-lo |
| Id da sessão (cookie) | **Só o hash SHA-256** em `sessoes.id_hash` | Vazar o banco não vaza sessões ativas |

A chave que cifra a senha do Sienge **não pode ficar no banco** (nem ao lado dele). No desenho: vem de variável de ambiente ou cofre,
e `credenciais_sienge.chave_id` diz qual chave cifrou cada linha, para girar a chave sem perder o que já existe.

## Como migrar quando for a hora (sem fazer agora)

1. Subir o PostgreSQL e aplicar `schema.sql`.
2. Trocar a camada `server/src/models/*` (já isolada em MVC) por uma versão PostgreSQL — os services não mudam.
3. Importar do SQLite: usuários e config (únicos dados sem cópia no Sienge); o resto pode ser sincronizado de novo.
4. Mover a chave de cifra para variável de ambiente/cofre e **recifrar** a senha do Sienge (ou apenas digitá-la de novo em Configurações).
