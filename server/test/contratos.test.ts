import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// banco temporário: o teste nunca toca em data/painel.db
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-contratos-'));
const { conferirNotas, montarResposta, normalizarContrato, normalizarMedicao } = await import('../src/services/contratos-obra.service');

// formato de contracts-v1 (ContractDTO) e measurement-v1 (Measurements); nomes e valores fictícios
const contrato = (extra: Record<string, unknown> = {}) => ({
  documentId: 'CPS', contractNumber: 'A-01', supplierId: 10, supplierName: 'Empreiteira Exemplo Ltda', customerId: null,
  status: 'PARTIALLY_MEASURED', isAuthorized: true, contractDate: '2026-01-05', startDate: '2026-01-05', endDate: '2026-12-31',
  object: 'Execução de alvenaria', contractType: 'CONTRACTOR', totalLaborValue: 80000, totalMaterialValue: 20000,
  buildings: [{ buildingId: 1, name: 'Obra Um' }], ...extra,
});
const medicao = (n: number, bruto: number, liquido: number, extra: Record<string, unknown> = {}) => ({
  documentId: 'CPS', contractNumber: 'A-01', buildingId: 1, measurementNumber: n, measurementDate: `2026-0${n}-10`, dueDate: `2026-0${n}-20`,
  totalLaborValue: bruto, totalMaterialValue: 0, netValue: liquido, valueToRelease: bruto,
  authorized: true, released: true, finalized: true, notes: null, responsibleName: 'Fulana', ...extra,
});

test('medição: o valor da medição é o "total a liberar" (bruto) e o líquido vem depois das retenções', () => {
  const m = normalizarMedicao(medicao(2, 10000, 8800));
  assert.equal(m.bruto, 10000);
  assert.equal(m.liquido, 8800);
  assert.equal(m.contrato, 'CPS/A-01');
  assert.equal(m.nota, null);
  assert.equal(m.observacao, '');
});

test('contrato só desta obra: contratado, medido, % e saldo a medir', () => {
  const meds = [medicao(1, 30000, 27000), medicao(2, 10000, 9000)].map(normalizarMedicao);
  const c = normalizarContrato(contrato(), meds);
  assert.equal(c.lado, 'fornecedor');
  assert.equal(c.situacao, 'em medição');
  assert.equal(c.valor, 100000);
  assert.equal(c.medido, 40000);
  assert.equal(c.liquido, 36000);
  assert.equal(c.medicoes, 2);
  assert.equal(c.pct, 40);
  assert.equal(c.aMedir, 60000);
  assert.equal(c.ultimaMedicao, '2026-02-10');
});

test('contrato de várias obras: o valor é do contrato todo, então não calcula % nem saldo desta obra', () => {
  const c = normalizarContrato(contrato({ buildings: [{ buildingId: 1 }, { buildingId: 2 }, { buildingId: 3 }] }), [normalizarMedicao(medicao(1, 5000, 4500))]);
  assert.equal(c.obrasDoContrato, 3);
  assert.equal(c.medido, 5000);
  assert.equal(c.pct, null);
  assert.equal(c.aMedir, null);
});

test('só conta as medições do próprio contrato; contrato do cliente (CONTRACTED) é receita', () => {
  const meds = [medicao(1, 1000, 900), medicao(1, 7000, 6000, { documentId: 'OUTRO', contractNumber: 'B' })].map(normalizarMedicao);
  assert.equal(normalizarContrato(contrato(), meds).medido, 1000);
  const cli = normalizarContrato(contrato({ contractType: 'CONTRACTED', supplierId: null, supplierName: null, customerId: 7 }), []);
  assert.equal(cli.lado, 'cliente');
  assert.equal(cli.parteId, '7');
  assert.equal(cli.parte, 'Cliente 7');
});

test('medição ao cliente sem nota a receber do mesmo valor fica marcada; cada nota casa uma vez só', () => {
  const cli = normalizarContrato(contrato({ contractType: 'CONTRACTED', supplierId: null, supplierName: null, customerId: 7 }), []);
  const forn = normalizarContrato(contrato({ documentId: 'F', contractNumber: '1' }), []);
  const meds = [
    normalizarMedicao(medicao(1, 394996.5, 350000)), normalizarMedicao(medicao(2, 394996.5, 350000)), // duas medições de mesmo valor
    normalizarMedicao(medicao(3, 332005.5, 295000)),
    normalizarMedicao(medicao(1, 999, 900, { documentId: 'F', contractNumber: '1' })),                  // do fornecedor: não confere nota
  ];
  const notas = [
    { valor: 394996.5, documentoTipo: 'NFSE', origem: 'Medições' },
    { valor: 394996.5, documentoTipo: 'NFSE', origem: 'Medições' },
    { valor: 332005.5, documentoTipo: 'BOLETO', origem: 'Vendas' },  // outro tipo de título: não é nota de medição
  ];
  const r = conferirNotas([cli, forn], meds, notas);
  assert.deepEqual(r.map(m => m.nota), ['emitida', 'emitida', 'sem nota', null]);
  // só uma nota para duas medições iguais: a segunda fica sem nota
  const so1 = conferirNotas([cli], meds.slice(0, 2), notas.slice(0, 1));
  assert.deepEqual(so1.map(m => m.nota), ['emitida', 'sem nota']);
});

test('resumo da obra: soma só o que é só desta obra e conta os contratos de várias obras', () => {
  const medicoes = [medicao(1, 30000, 27000)].map(normalizarMedicao);
  const unico = normalizarContrato(contrato(), medicoes);
  const multi = normalizarContrato(contrato({ documentId: 'M', contractNumber: '9', buildings: [{ buildingId: 1 }, { buildingId: 2 }], totalLaborValue: 1e6 }), []);
  const cli = normalizarContrato(contrato({ contractType: 'CONTRACTED', documentId: 'C', contractNumber: '1', supplierId: null, customerId: 7 }), []);
  const r = montarResposta('1', 'Obra Um', [unico, multi, cli], conferirNotas([cli], medicoes, []), '2026-12-15T10:00:00Z', null);
  assert.equal(r.fornecedores.contratos, 2);
  assert.equal(r.fornecedores.valor, 100000);        // o contrato de 1 milhão (várias obras) não entra
  assert.equal(r.fornecedores.contratosMultiObra, 1);
  assert.equal(r.fornecedores.medido, 30000);
  assert.equal(r.fornecedores.aMedir, 70000);
  assert.equal(r.clientes.contratos, 1);
});

test('tela Medições: obra do filtro > obras escolhidas > obras já buscadas > as primeiras (poucas)', async () => {
  const { obrasDasMedicoes, MAX_OBRAS_INICIAL } = await import('../src/services/medicoes.service');
  assert.deepEqual(obrasDasMedicoes('5', ['1', '2'], ['3'], ['9']), ['5']);
  assert.deepEqual(obrasDasMedicoes(undefined, ['1', '2'], ['3'], ['9']), ['1', '2']);
  assert.deepEqual(obrasDasMedicoes(undefined, null, ['3', '4'], ['9']), ['3', '4']);
  const muitas = Array.from({ length: 30 }, (_, i) => String(i));
  assert.equal(obrasDasMedicoes(undefined, null, [], muitas).length, MAX_OBRAS_INICIAL);
});
