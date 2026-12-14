import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizarItemSolicitacao, normalizarSolicitacaoCompra, normalizarSolicitacoes } from '../src/services/origem.service';

test('SC de origem do item do pedido (formato PurchaseRequestOrigemDto do Sienge)', () => {
  assert.deepEqual(normalizarSolicitacoes([
    { purchaseRequestId: 690, purchaseRequestItemId: 3, categoryId: null, attendedQuantity: 50 },
    { purchaseRequestId: 701, purchaseRequestItemId: 1, categoryId: 5, attendedQuantity: 2.5 },
  ]), [
    { solicitacao: '690', item: '3', quantidade: 50 },
    { solicitacao: '701', item: '1', quantidade: 2.5 },
  ]);
  // pedido feito direto, sem solicitação
  assert.deepEqual(normalizarSolicitacoes([]), []);
});

test('solicitação de compra: cabeçalho e só os itens dela (formato purchase-requests-v1)', () => {
  const s = normalizarSolicitacaoCompra(
    { id: 670, buildingId: 59, departamentId: 4, requesterUser: 'MARIA', requestDate: '2026-10-30', status: 'FULLY_ATTENDED' },
    [
      { purchaseRequestId: 670, itemNumber: 2, productId: 5930, productDescription: 'Madeirite', quantity: 5, unitySymbol: 'un' },
      { purchaseRequestId: 670, itemNumber: 1, productId: 5919, productDescription: 'Tábua de Pinus', quantity: 5, unitySymbol: 'm' },
      { purchaseRequestId: 671, itemNumber: 1, productId: 1, quantity: 1 },
    ],
    new Map([['59', 'CT REDE']]),
  );
  assert.equal(s.solicitante, 'MARIA');
  assert.equal(s.obra, 'CT REDE');
  assert.equal(s.departamentoId, '4');
  assert.deepEqual(s.itens.map(i => [i.item, i.insumoId, i.qtd, i.un]), [[1, '5919', 5, 'm'], [2, '5930', 5, 'un']]);
});

test('item da SC: apropriação com o nome do orçamento e entregas', () => {
  const d = normalizarItemSolicitacao(
    [{ buildingUnitId: 1, costEstimationItemReference: '01.001.015.007', percentage: 100 }],
    [{ requirementDate: '2026-11-04', requirementQuantity: 5, attendedQuantity: 0.09, openQuantity: true }],
    5,
    new Map([['01.001.015.007', { servico: 'MADERITE/BARROTE/TABUA/MADEIRA', unidades: new Set(['OBRA']) }]]),
  );
  assert.deepEqual(d.apropriacoes, [{ unidadeId: '1', unidade: 'OBRA', referencia: '01.001.015.007', servico: 'MADERITE/BARROTE/TABUA/MADEIRA', pct: 100, qtd: 5 }]);
  assert.deepEqual(d.entregas, [{ data: '2026-11-04', prevista: 5, entregue: 0.09, saldoCancelado: false }]);
});
