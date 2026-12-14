import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

// banco próprio do teste (nunca o data/ do painel): definido antes de carregar qualquer módulo que abre o banco
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-teste-'));

test('SCs em lote: guarda o que buscou e não passa da reserva da cota', async () => {
  const { ConfigService } = await import('../src/services/config.service');
  const { OrigemService } = await import('../src/services/origem.service');
  ConfigService.salvar({ usarMock: false, subdominio: 'teste', usuario: 'u', senha: 's', plano: 'free' });

  let chamadas = 0;
  globalThis.fetch = async () => {
    chamadas++;
    return new Response(JSON.stringify({ results: [{ purchaseRequestId: 690, purchaseRequestItemId: 1 }] }));
  };
  const itens = Array.from({ length: 100 }, (_, i) => ({ pedido: String(1000 + i), item: 1 }));

  const r = await OrigemService.lote(itens);
  // plano Free: 100/dia, 5 de reserva geral e 30 que a busca automática não toca (até 3 a mais pelas simultâneas)
  assert.equal(r.semCota, true);
  assert.ok(chamadas >= 65 && chamadas <= 68, `gastou ${chamadas}`);
  assert.equal(r.itens.length, chamadas);
  assert.equal(r.itens[0].solicitacoes[0].solicitacao, '690');

  const gasto = chamadas;
  const de_novo = await OrigemService.lote(r.itens.map(i => ({ pedido: i.pedido, item: i.item })));
  assert.equal(de_novo.itens.length, gasto);
  assert.equal(chamadas, gasto); // o que está guardado não gasta cota
});
