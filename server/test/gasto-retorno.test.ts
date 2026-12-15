import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categoriaDoPlano } from '../src/services/categorias-custo';
import { gastoRetorno } from '../src/services/gasto-retorno.service';
import type { Compra, ContaPagar, ContaReceber, DadosFinanceiros, MovimentoBancario } from '../src/types';

// dados fictícios no formato normalizado do painel
const obra = (id: string, pct = 100) => [{ id, nome: `Obra ${id}`, pct }];
const pagar = (x: Partial<ContaPagar>): ContaPagar => ({
  empresaId: '1', empresa: 'Empresa', tituloId: String(Math.random()), parcelaId: '1', documento: 'NFSE 1', documentoTipo: 'NFSE',
  documentoNome: '', numeroDocumento: '1', emissao: '2026-03-01', vencimento: '2026-03-10', competencia: '2026-03-01', dataBase: '',
  indexador: 'REAL', valor: 0, desconto: 0, impostos: 0, saldo: 0, situacao: 'quitada', apropriacoes: [], planos: [], centrosCusto: [],
  obras: obra('1'), credorId: '10', credor: 'Fornecedor', pago: 0, ultimoPagamento: null, autorizada: true, ...x,
});
const receber = (x: Partial<ContaReceber>): ContaReceber => ({
  empresaId: '1', empresa: 'Empresa', tituloId: String(Math.random()), parcelaId: '1', documento: 'NFSE 9', documentoTipo: 'NFSE',
  documentoNome: '', numeroDocumento: '9', emissao: '2026-03-01', vencimento: '2026-04-10', competencia: '2026-03-01', dataBase: '',
  indexador: 'REAL', valor: 0, desconto: 0, impostos: 0, saldo: 0, situacao: 'quitada', apropriacoes: [], planos: [], centrosCusto: [],
  obras: obra('1'), clienteId: '7', cliente: 'Cliente', recebido: 0, ultimoRecebimento: null, inadimplencia: '', unidade: '',
  origem: 'Medições', condicao: '', parcelaNumero: '1', ...x,
});
const mov = (x: Partial<MovimentoBancario>): MovimentoBancario => ({
  id: String(Math.random()), data: '2026-03-15', empresaId: '1', empresa: 'Empresa', conta: 'BANCO', valor: 0, operacao: 'Pagamento',
  historico: '', conciliado: true, tituloId: null, parceiro: '', planos: [], obras: obra('1'), ...x,
} as MovimentoBancario);
const fin = (p: ContaPagar[], r: ContaReceber[], m: MovimentoBancario[] = []) => ({
  pagar: p, receber: r, movimentos: m, contas: [{ conta: 'RET', nome: 'CX RETENÇÃO | COMPENSAÇÃO' }], saldos: [], titulos: [], titulosReceber: [], obras: [],
} as unknown as DadosFinanceiros);
const plano = (nome: string) => [{ id: nome, nome, pct: 100 }];

test('categoria pelo plano financeiro do Sienge', () => {
  assert.equal(categoriaDoPlano('Salários'), 'Mão de obra própria');
  assert.equal(categoriaDoPlano('FGTS Rescisório'), 'Mão de obra própria');
  assert.equal(categoriaDoPlano('Locação de Máquinas e Equipamentos'), 'Equipamentos e veículos');
  assert.equal(categoriaDoPlano('Combustível'), 'Equipamentos e veículos');
  assert.equal(categoriaDoPlano('Materiais Aplicados à Obra'), 'Materiais');
  assert.equal(categoriaDoPlano('Serviço de Concreto Usinado'), 'Materiais');
  assert.equal(categoriaDoPlano('Serviços Prestados Pessoa Juridica'), 'Serviços e subempreiteiros');
  assert.equal(categoriaDoPlano('COFINS'), 'Impostos sobre a receita');
  assert.equal(categoriaDoPlano('Adiantamento aos Fornecedores'), 'Adiantamentos a fornecedores');
  assert.equal(categoriaDoPlano('Aluguéis'), 'Outros');
});

test('quanto gastei, quanto recebi e o resultado da obra (previsões e outras obras fora)', () => {
  const d = fin([
    pagar({ valor: 600, pago: 600, planos: plano('Salários') }),
    pagar({ valor: 300, saldo: 300, situacao: 'aberta', planos: plano('Materiais Aplicados à Obra') }),
    pagar({ valor: 1000, previsao: true, saldo: 1000, planos: plano('Salários') }),                 // previsão: fora
    pagar({ valor: 500, obras: obra('2'), planos: plano('Salários') }),                              // outra obra
    pagar({ valor: 200, obras: [...obra('1', 50), { id: '2', nome: 'Obra 2', pct: 50 }], planos: plano('Combustível') }), // metade
    pagar({ valor: 100, competencia: '2025-06-01', planos: plano('Salários') }),                     // fora do período
  ], [
    receber({ valor: 1500, recebido: 1000, saldo: 500, vencimento: '2026-01-10' }),
  ]);
  const r = gastoRetorno({ fin: d, compras: [], obras: [], de: '2026-01-01', ate: '2026-12-31', obraId: '1', hoje: '2026-06-01' });
  const o = r.obra!;
  assert.equal(o.gasto, 1000);          // 600 + 300 + 100 (metade de 200)
  assert.equal(o.pago, 600);
  assert.equal(o.receita, 1500);
  assert.equal(o.medido, 1500);
  assert.equal(o.recebido, 1000);
  assert.equal(o.vencido, 500);
  assert.equal(o.resultado, 500);
  assert.equal(o.margem, 33.33);
  assert.deepEqual(o.categorias.map(c => [c.categoria, c.valor]), [['Mão de obra própria', 600], ['Materiais', 300], ['Equipamentos e veículos', 100]]);
  assert.equal(o.categorias.reduce((s, c) => s + c.valor, 0), o.gasto, 'as categorias somam o gasto');
  // lista de obras: a 1 e a 2 (500 + metade de 200)
  assert.deepEqual(r.obras.map(x => [x.obraId, x.gasto]), [['1', 1000], ['2', 600]]);
  assert.equal(r.total.gasto, 1600);
});

test('conferência: pedido × título, material sem pedido e pago × banco com compensação', () => {
  const compra = { obraId: '1', fornecedorId: '10', valor: 300 } as Compra;
  const d = fin([
    pagar({ valor: 300, pago: 300, credorId: '10', planos: plano('Materiais Aplicados à Obra') }),
    pagar({ valor: 700, pago: 700, credorId: '11', planos: plano('Materiais Aplicados à Obra') }),  // material sem pedido
  ], [], [
    mov({ valor: -900 }),
    mov({ valor: -100, conta: 'RET' }),               // compensado na conta de retenção
    mov({ valor: -50, operacao: 'Transf. entre contas' }), // transferência não é pagamento
  ]);
  const c = gastoRetorno({ fin: d, compras: [compra], obras: [], de: '2026-01-01', ate: '2026-12-31', obraId: '1' }).obra!.conferencia;
  const por = new Map(c.map(x => [x.id, x]));
  assert.equal(por.get('pedido-titulo')!.ok, true);
  assert.equal(por.get('material-pedido')!.ok, false);       // só 30% do material com pedido
  assert.match(por.get('material-pedido')!.explicacao, /30%/);
  const caixa = por.get('pago-caixa')!;
  assert.equal(caixa.a, 1000);
  assert.equal(caixa.b, 1000);                                // 900 do banco + 100 compensados
  assert.equal(caixa.ok, true);
  assert.match(caixa.explicacao, /compensad/);
});

test('conferência: medição do contrato com o cliente sem nota aparece como diferença', () => {
  const d = fin([], [receber({ valor: 1000 })]);
  const contratos = () => ({
    contratos: [{ chave: 'C/1', lado: 'cliente' } as never],
    medicoes: [{ contrato: 'C/1', bruto: 1000, data: '2026-03-01' }, { contrato: 'C/1', bruto: 400, data: '2026-04-01' }] as never,
  });
  const c = gastoRetorno({ fin: d, compras: [], obras: [], de: '2026-01-01', ate: '2026-12-31', obraId: '1', contratos }).obra!.conferencia;
  const m = c.find(x => x.id === 'medicao-nota')!;
  assert.equal(m.ok, false);
  assert.equal(m.diferenca, 400);
});
