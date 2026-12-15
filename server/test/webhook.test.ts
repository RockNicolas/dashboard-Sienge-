import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';

// banco temporário: o teste nunca toca em data/painel.db
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-webhook-'));
process.env.DATA_DIR = dir;

const { app } = await import('../src/app');
const { WebhookModel } = await import('../src/models/WebhookModel');
const { ConfigModel } = await import('../src/models/ConfigModel');
const { PedidoItensModel } = await import('../src/models/PedidoItensModel');
const { OrigemModel } = await import('../src/models/OrigemModel');
const { WebhookService, efeitosDe, EVENTOS_SIENGE } = await import('../src/services/webhook.service');
const { urlDoHook } = await import('../src/services/sienge-hooks.service');
const { db } = await import('../src/models/db');

const TOKEN = 'token-de-teste-do-hook';
let server: Server;
let base = '';

const enviar = (evento: string, corpo: object, extra: Record<string, string> = {}) =>
  fetch(`${base}/api/webhooks/sienge`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}`, 'x-sienge-tenant': 'empresa-teste',
      'x-sienge-event': evento, 'x-sienge-hook-id': 'hook-1', 'x-sienge-id': crypto.randomUUID(), 'user-agent': 'sienge-hooks', ...extra,
    },
    body: JSON.stringify(corpo),
  });

before(async () => {
  ConfigModel.definir('subdominio', 'empresa-teste');
  server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('sem hook cadastrado o receptor recusa tudo (nada entra sem token)', async () => {
  const r = await enviar('PURCHASE_ORDER_ITEM_MODIFIED', { purchaseOrderId: 1 });
  assert.equal(r.status, 503);
  assert.equal(WebhookModel.resumo().ultimas24h, 0);
});

test('token errado ou ausente = 401; empresa diferente = 403; evento sem nome = 400', async () => {
  WebhookModel.salvarConfig({
    hookId: 'hook-1', url: 'https://painel.exemplo.com.br/api/webhooks/sienge', eventos: Object.keys(EVENTOS_SIENGE),
    tokenHash: crypto.createHash('sha256').update(TOKEN).digest('hex'),
  });
  assert.equal((await enviar('PURCHASE_ORDER_ITEM_MODIFIED', {}, { Authorization: 'Bearer outro' })).status, 401);
  assert.equal((await enviar('PURCHASE_ORDER_ITEM_MODIFIED', {}, { Authorization: '' })).status, 401);
  assert.equal((await enviar('PURCHASE_ORDER_ITEM_MODIFIED', {}, { 'x-sienge-tenant': 'outra-empresa' })).status, 403);
  assert.equal((await enviar('', {})).status, 400);
  assert.equal((await enviar('evento com espaço', {})).status, 400);
  assert.equal(WebhookModel.resumo().ultimas24h, 0);
});

test('evento válido é gravado e respondido na hora; o reenvio do mesmo x-sienge-id não duplica', async () => {
  const id = 'evento-unico-1';
  const a = await enviar('PURCHASE_ORDER_ITEM_MODIFIED', { purchaseOrderId: 777 }, { 'x-sienge-id': id });
  assert.equal(a.status, 200);
  const b = await enviar('PURCHASE_ORDER_ITEM_MODIFIED', { purchaseOrderId: 777 }, { 'x-sienge-id': id });
  assert.equal(b.status, 200);
  assert.deepEqual(await b.json(), { ok: true, duplicado: true });
  assert.equal(WebhookModel.recentes().filter(e => e.id === id).length, 1);
});

test('processar: pedido alterado esquece só os itens dele; evento desconhecido é ignorado', async () => {
  PedidoItensModel.salvar('777', [{ itemNumber: 1 }]);
  PedidoItensModel.salvar('888', [{ itemNumber: 1 }]);
  await enviar('EVENTO_QUE_O_PAINEL_NAO_USA', { x: 1 }, { 'x-sienge-id': 'desconhecido-1' });

  await WebhookService.processar();

  assert.equal(PedidoItensModel.obter(['777']).size, 0, 'itens do pedido avisado foram esquecidos');
  assert.equal(PedidoItensModel.obter(['888']).size, 1, 'outros pedidos ficam intactos');
  const por = new Map(WebhookModel.recentes(50).map(e => [e.id, e.status]));
  assert.equal(por.get('evento-unico-1'), 'processado');
  assert.equal(por.get('desconhecido-1'), 'ignorado');
  assert.equal(WebhookModel.resumo().pendentes, 0);
});

test('efeitosDe: cada evento mexe só no que precisa', () => {
  const e = efeitosDe([
    { evento: 'PURCHASE_ORDER_AUTHORIZATION_CHANGED', payload: { purchaseOrderId: 10 } },
    { evento: 'PURCHASE_REQUEST_UPDATED', payload: { purchaseRequestId: 55 } },
    { evento: 'PURCHASE_REQUEST_DELETED', payload: {} },
    { evento: 'PAYMENT_INSTALLMENT_UPDATE', payload: { billId: 1 } },
    { evento: 'CREDITORS_UPDATED', payload: { creditorId: 9 } },
    { evento: 'CONTRACT_QUALQUER', payload: {} },
  ]);
  assert.deepEqual([...e.modulos].sort(), ['compras', 'financeiro', 'fornecedores', 'solicitacoes']);
  assert.deepEqual([...e.pedidos], ['10']);
  assert.deepEqual([...e.solicitacoes].sort(), ['*', '55']);
  assert.deepEqual([...e.credores], ['9']);
});

test('SC alterada esquece o cabeçalho e os itens dela, sem tocar nas outras', () => {
  const sc = (id: string) => ({ id, buscadoEm: 'x' }) as never;
  OrigemModel.salvarSolicitacao(sc('55'));
  OrigemModel.salvarSolicitacao(sc('555'));
  OrigemModel.salvarItemSolicitacao('55', 1, { buscadoEm: 'x' } as never);
  OrigemModel.esquecerSolicitacao('55');
  assert.equal(OrigemModel.obterSolicitacao('55'), null);
  assert.equal(OrigemModel.obterItemSolicitacao('55', 1), null);
  assert.notEqual(OrigemModel.obterSolicitacao('555'), null, '"555" não é "55"');
});

test('só guarda o hash do token e só aceita endereço público HTTPS ao cadastrar', () => {
  assert.equal(JSON.stringify(WebhookModel.config()).includes(TOKEN), false);
  assert.equal(urlDoHook('https://painel.exemplo.com.br'), 'https://painel.exemplo.com.br/api/webhooks/sienge');
  assert.throws(() => urlDoHook('http://painel.exemplo.com.br'), /HTTPS/);
  assert.throws(() => urlDoHook('https://localhost:3000'), /local/i);
  assert.throws(() => urlDoHook('https://192.168.0.10'), /local/i);
  assert.throws(() => urlDoHook('painel'), /endereço público/);
});

test('o canal ao vivo (SSE) exige login', async () => {
  assert.equal((await fetch(`${base}/api/eventos`)).status, 401);
  assert.equal((await fetch(`${base}/api/webhooks`)).status, 401);
});
