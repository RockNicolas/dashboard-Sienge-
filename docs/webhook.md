# Webhook do Sienge → painel atualizando sozinho

```
 Sienge ──POST──▶ /api/webhooks/sienge ──▶ confere token + empresa ──▶ grava em webhook_eventos ──▶ responde 200 (ms)
                                                                              │
                                              junta a rajada (1,5 s) ◀────────┘
                                                      │
                                                      ▼
                          esquece só o cache do que mudou  +  marca o módulo "desatualizado"
                                                      │
                                                      ▼
                       SSE /api/eventos ──▶ navegador aberto relê (sem tela de carregando)
```

## O que o Sienge manda (fonte: documentação oficial de Hooks)

- `POST` na URL cadastrada, cabeçalhos `x-sienge-tenant`, `x-sienge-event` (nome do evento), `x-sienge-hook-id`,
  `x-sienge-id` (id único do envio) e `Authorization: Bearer <token>` (se o hook foi criado com token).
- O corpo traz **só ids** (ex.: `{"purchaseOrderId": 123}`). O nome do evento não vem no corpo.
- **Timeout de 2,5 s.** Sem 2xx, o Sienge tenta de novo depois de 10 min, 30 min, 1 h, 3 h e 5 h (6 envios no total, ~10 h).
- Não há garantia de ordem e **não há assinatura (HMAC)**: a única proteção é o token Bearer.
- Não existe "atualizar hook": para mudar URL ou eventos é apagar e criar de novo.

## Como o painel trata

| Etapa | Onde | O que faz |
|---|---|---|
| Receber | [`WebhookService.receber`](../server/src/services/webhook.service.ts) | Sem hook cadastrado → 503. Token errado → 401. Empresa (`x-sienge-tenant`) diferente da conectada → 403. Evento inválido → 400. Duplicado (`x-sienge-id`) → 200 sem reprocessar. Não chama o Sienge aqui (2,5 s). |
| Guardar | tabela `webhook_eventos` | Caixa de entrada com status `pendente → processado / ignorado / erro` (até 5 tentativas). Sobrevive a reinício: ao ligar, retoma o que ficou pendente. |
| Processar | `WebhookService.processar` | Junta a rajada e aplica só o que cada evento exige (tabela abaixo). Evento que o painel não usa fica `ignorado`. |
| Avisar a tela | [`EventosService`](../server/src/services/eventos.service.ts) (SSE) | O navegador relê dashboard, financeiro, custos e comparativos. |

### Evento → efeito

| Evento (prefixo) | Módulo | Efeito |
|---|---|---|
| `PURCHASE_ORDER_*` | compras | Esquece os **itens daquele pedido** e as listas de pedidos em memória; a próxima leitura baixa só o que mudou (1–2 requisições REST). |
| `PURCHASE_REQUEST_*` | solicitações | Esquece só a SC avisada (cabeçalho + itens); abrir o modal busca de novo. Sem id no corpo, esquece todas. |
| `PAYMENT_*`, `RECEIVABLE_*`, `RECEIPT_PROCESSED`, `BANK_MOVEMENT_*` | financeiro | Marca o financeiro como desatualizado. **No máximo uma busca por hora** (bulk-data tem só 10/dia no plano Free e os avisos chegam em rajada). |
| `MEASUREMENT_AUTHORIZED/UNAUTHORIZED` | contratos | Marca contratos e medições como velhos; a próxima abertura da análise busca de novo (2 requisições por obra). |
| `CREDITORS_*` | fornecedores | Esquece o cadastro daquele credor; é buscado na próxima sincronização. |
| `BUILDING_*` | orçamento | Só avisa a tela; os insumos usam a cota bulk-data e seguem o intervalo normal. |

A lista completa está em `EVENTOS_SIENGE`; para tratar mais um evento, é uma linha ali (e, se precisar, um caso em `efeitosDe`).

> Webhook **economiza cota**: em vez de reler tudo a cada 15 min "para ver se mudou", o Sienge avisa quando mudou.

## Cadastrar o hook (ainda não foi feito — é uma ação que muda o Sienge)

Pré-requisito: o painel precisa estar acessível por **HTTPS público** (o Sienge não chama `localhost`). Em produção, o
endereço do servidor; para testar antes, um túnel HTTPS (ex.: Cloudflare Tunnel) apontando para `http://127.0.0.1:3000`.

Com o painel aberto e logado, o cadastro é uma chamada autenticada do próprio painel:

```
POST /api/webhooks        {"urlPublica": "https://painel.suaempresa.com.br"}          → cadastra (todos os eventos acima)
POST /api/webhooks        {"urlPublica": "...", "eventos": ["PURCHASE_ORDER_ITEM_MODIFIED"]}   → só alguns
GET  /api/webhooks        → status: cadastrado?, eventos, recebidos nas últimas 24 h, pendentes, erros, últimos eventos
DELETE /api/webhooks      → apaga no Sienge e esquece o token
```

O painel gera um token aleatório de 32 bytes, envia ao Sienge no cadastro e **guarda só o hash SHA-256**. Recadastrar gera um
token novo (o hook antigo é apagado antes). Custa 1–2 requisições REST da cota.

## Testar sem o Sienge

Os testes em [`server/test/webhook.test.ts`](../server/test/webhook.test.ts) sobem o servidor com banco temporário e simulam
os cabeçalhos do Sienge (token, tenant, idempotência, evento desconhecido, SC "55" × "555", etc.).
Para ver o painel reagir de verdade: cadastre um hook de teste direto no banco local e dispare:

```
curl -X POST http://127.0.0.1:3000/api/webhooks/sienge \
  -H "Authorization: Bearer <token>" -H "x-sienge-event: PAYMENT_INSTALLMENT_UPDATE" \
  -H "x-sienge-id: teste-1" -H "x-sienge-tenant: <subdominio>" -H "Content-Type: application/json" -d '{"billId":1}'
```

## Limites e pontos de atenção

- **Sem assinatura HMAC**: quem descobrir o token pode forjar avisos. O estrago é pequeno (o aviso só faz o painel
  reler do Sienge, nunca grava dado vindo do webhook), mas use HTTPS e mantenha o token em segredo.
- **Painel desligado**: os avisos tentam por ~10 h e depois se perdem. Ao religar, ainda vale um "↻ Sienge" (ou o intervalo normal) para fechar a diferença.
- **Cota**: se a cota REST do dia acabou, o aviso é registrado e a tela atualiza com o que já está salvo; o restante vem quando a cota voltar.
- **Não documentado pelo Sienge**: máximo de hooks por empresa, se as chamadas de hooks contam na cota, quais códigos 2xx são aceitos (o painel responde 200).
