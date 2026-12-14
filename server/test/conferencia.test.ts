// O que o painel mostra precisa ser o que está no Sienge: previsões, baixas sem dinheiro e total dos pedidos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizarContaPagar, normalizarContaReceber, normalizarMovimento } from '../src/services/financeiro.service';
import { FinanceiroAnalytics, medidoCusto } from '../src/services/financeiro-analytics.service';
import { conferirTotais, normalizarItemCompra } from '../src/services/sienge.service';

const HOJE = '2026-12-14';
const obra = [{ buildingId: 59, buildingName: 'Obra', rate: 100 }];
const parcela = (billId: number, extra: object) => ({
  billId, installmentId: 1, originalAmount: 1000, balanceAmount: 0, dueDate: '2026-05-10', buildingsCosts: obra,
  forecastDocument: 'N', payments: [], ...extra,
});
const baixa = (operationTypeName: string, netAmount: number) => ({ operationTypeName, netAmount, paymentDate: '2026-05-10' });

const pagar = [
  parcela(1, { forecastDocument: 'S', payments: [baixa('Substituição', 1000)] }),        // previsão que virou nota
  parcela(2, { payments: [baixa('Pagamento', 1000)] }),                                  // a nota
  parcela(3, { payments: [baixa('Abatimento de Adiantamento', 400), baixa('Pagamento', 600)] }),
  parcela(4, { payments: [baixa('Cancelamento', 1000)] }),
  parcela(5, { forecastDocument: 'S', balanceAmount: 1000, dueDate: '2026-12-30' }),     // previsão em aberto
].map(r => normalizarContaPagar(r, HOJE));

test('substituição, cancelamento e abatimento não contam como despesa nem como pagamento', () => {
  assert.deepEqual(pagar.map(p => [p.valor, p.pago, !!p.previsao]),
    [[0, 0, true], [1000, 1000, false], [600, 600, false], [0, 0, false], [1000, 0, true]]);
});

test('previsão em aberto fica fora das despesas e aparece separada', () => {
  const transferencia = (operacao: string, tipo: string) => normalizarMovimento({
    bankMovementId: operacao + tipo, bankMovementDate: '2026-05-10', bankMovementAmount: 500,
    bankMovementOperationType: tipo, bankMovementOperationName: operacao, buldingCosts: [{ buildingId: 59, name: 'Obra', rate: 100 }],
  });
  const receber = [normalizarContaReceber({
    billId: 9, installmentId: 1, originalAmount: 800, balanceAmount: 0, dueDate: '2026-05-10', documentForecast: 'S',
    receipts: [baixa('Substituição', 800)],
  }, HOJE)];
  const d = FinanceiroAnalytics.dashboard({
    pagar, receber, titulos: [], titulosReceber: [], contas: [], saldos: [], obras: [],
    movimentos: [transferencia('Transferência', 'E'), transferencia('Transferência', 'S'), transferencia('Pagamento', 'S')],
  }, { from: '2026-01-01', to: '2026-12-31', agrupar: 'mes' }, HOJE);
  assert.equal(d.resumo.aPagar, 1600);
  assert.equal(d.resumo.pago, 1600);
  assert.equal(d.resumo.pagarPrevisto, 1000);
  assert.equal(d.resumo.aReceber, 0);
  assert.equal(d.resumo.entradas, 0);
  assert.equal(d.resumo.saidas, 500);
  assert.equal(d.porObra[0].pagarPrevisto, 1000);
});

test('avisa quando o total do pedido no Sienge não bate com os itens', () => {
  const pedido = (id: number, totalAmount: number) => ({ id, formattedPurchaseOrderId: String(id), date: '2026-05-10', totalAmount });
  const itens = (p: ReturnType<typeof pedido>) => normalizarItemCompra(p, { itemNumber: 1, resourceId: 1, quantity: 3, netPrice: 33.333333 });
  const pedidos = [pedido(1, 100), pedido(2, 130)];
  const aviso = conferirTotais(pedidos, pedidos.map(itens));
  assert.match(aviso!, /1 pedido\(s\).*2 \(painel R\$\s100,00, Sienge R\$\s130,00\)/);
  assert.equal(conferirTotais([pedidos[0]], [itens(pedidos[0])]), null);
});

test('medido × custo vai pela competência; guia de imposto retido não é receita nem entrada de caixa', () => {
  const nota = (billId: number, documentIdentificationId: string, originId: string, originalAmount: number, billDate: string, extra = {}) =>
    normalizarContaReceber({
      billId, installmentId: 1, documentIdentificationId, originId, originalAmount, balanceAmount: originalAmount, billDate,
      dueDate: '2026-11-10', receiptsCategories: [{ costCenterId: 59, costCenterName: 'Obra', financialCategoryRate: 100 }], ...extra,
    }, HOJE);
  const custo = normalizarContaPagar(parcela(20, { billDate: '2026-08-05', originalAmount: 700, balanceAmount: 700 }), HOJE);
  const receber = [
    nota(1, 'NFSE', 'ME', 1000, '2026-09-10', { taxAmount: 112 }),
    nota(2, 'GREC', 'CR', 44, '2026-09-10'),
    nota(3, 'NFSE', 'ME', 500, '2025-12-10'),   // fora da competência do período
  ];
  const dados = {
    pagar: [custo], receber, titulos: [], titulosReceber: [], saldos: [], obras: [],
    contas: [{ conta: 'CXRET', nome: 'CX RETENÇÃO | COMPENSAÇÃO', banco: '', agencia: '', tipo: 'CAIXA', empresaId: '1', empresa: '', ativa: true }],
    movimentos: [normalizarMovimento({ bankMovementId: 1, bankMovementDate: '2026-09-10', bankMovementAmount: 44, bankMovementOperationType: 'E', bankMovementOperationName: 'Recebimento', accountNumber: 'CXRET' })],
  };
  const m = medidoCusto(dados, '59', '2026-01-01', '2026-12-14', HOJE);
  assert.deepEqual([m.medido, m.custo, m.impostos, m.vencido], [1000, 700, 112, 1000]);
  assert.deepEqual(m.meses, [{ periodo: '2026-08', medido: 0, custo: 700 }, { periodo: '2026-09', medido: 1000, custo: 0 }]);
  const d = FinanceiroAnalytics.dashboard(dados, { from: '2026-01-01', to: '2026-12-31', agrupar: 'mes' }, HOJE);
  assert.equal(d.resumo.aReceber, 1500);
  assert.equal(d.resumo.entradas, 0);
});
