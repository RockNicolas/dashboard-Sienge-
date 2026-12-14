import assert from 'node:assert/strict';
import test from 'node:test';
import { AnaliseObraService } from '../src/services/analise-obra.service';
import type { Compra, Dados } from '../src/types';

let n = 0;
const compra = (obraId: string, insumoId: string, qtd: number, preco: number, fornecedorId = '1'): Compra => ({
  data: '2026-05-10', pedido: String(++n), fornecedorId, fornecedor: `Loja ${fornecedorId}`, insumoId, insumo: `Insumo ${insumoId}`,
  un: 'un', qtd, preco, valor: qtd * preco, prazoEntrega: null, obraId, obra: obraId ? `Obra ${obraId}` : '', item: 1, codigo: '',
  detalhe: '', marca: '', precoUnitario: preco, situacao: '', autorizado: true, atrasado: false, comprador: '', condicaoPagamento: '',
});

const dados: Dados = {
  obras: [{ id: 'A', nome: 'Obra A' }, { id: 'B', nome: 'Obra B' }], consumos: [],
  compras: [
    compra('A', 'cimento', 100, 40), compra('A', 'aco', 10, 8, '2'), compra('A', 'vidro', 1, 500, '2'),
    compra('B', 'cimento', 60, 35), compra('B', 'aco', 10, 9), compra('B', 'tinta', 2, 100),
    compra('', 'cimento', 1, 30),
  ],
};
const F = { from: '2026-01-01', to: '2026-12-31', financeiro: null, custos: [] };

test('a diferença entre duas obras fecha em preço + quantidade + materiais exclusivos', () => {
  const r = AnaliseObraService.analisar(dados, { ...F, obraId: 'A', compararId: 'B' });
  const d = r.diferenca!;
  assert.equal(d.total, 4580 - 2390);
  assert.equal(d.preco, 500 - 10);      // cimento +5 × 100; aço −1 × 10
  assert.equal(d.quantidade, 1400);     // cimento 40 sacos a mais × R$ 35
  assert.equal(d.soA, 500);
  assert.equal(d.soB, -200);
  assert.equal(d.preco + d.quantidade + d.soA + d.soB, d.total);
});

test('fornecedores e preço comparado com as outras obras', () => {
  const r = AnaliseObraService.analisar(dados, { ...F, obraId: 'A' });
  assert.equal(r.semObra, 30);
  assert.deepEqual(r.obras.map(o => o.obraId), ['A', 'B']);
  assert.deepEqual(r.obra!.rankingFornecedores.map(x => [x.id, x.valor]), [['1', 4000], ['2', 580]]);
  const cimento = r.obra!.rankingMateriais[0];
  assert.equal(cimento.precoOutras, 35);
  assert.equal(cimento.acimaDasOutras, 500);
  assert.equal(r.obra!.rankingMateriais.find(m => m.insumoId === 'vidro')!.precoOutras, null);
  assert.equal(r.comparada, null);
});

test('obras fora do escopo não aparecem nem entram no preço das outras', () => {
  const r = AnaliseObraService.analisar(dados, { ...F, obraId: 'A', obrasIds: ['A'] });
  assert.deepEqual(r.obras.map(o => o.obraId), ['A']);
  assert.equal(r.obra!.rankingMateriais[0].precoOutras, null);
});
