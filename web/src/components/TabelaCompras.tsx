import { useState } from 'react';
import type { Compra } from '@server/types';
import { brlPreco, dataBR, num, SITUACAO_PEDIDO, pct } from '../lib/format';
import { OrigemPedido, useOrigens } from './OrigemPedido';
import SolicitacaoModal, { type SolicitacaoAberta } from './SolicitacaoModal';
import { CodInsumo } from './ui';

/** Quanto o preço líquido (o pago) ficou acima ou abaixo do unitário do pedido; '' quando são iguais. */
const ajuste = (c: { preco: number; precoUnitario: number }) => {
  const d = c.precoUnitario ? Math.round((c.preco / c.precoUnitario - 1) * 1000) / 10 : 0;
  return d ? `${pct(Math.abs(d))} ${d > 0 ? 'acima' : 'abaixo'} do unitário` : '';
};

/** Situação do pedido (status do Sienge) + avisos de autorização e atraso. */
export function SituacaoPedido({ c }: { c: Compra }) {
  return (
    <>
      {c.situacao ? <span className={`tag st-${c.situacao}`}>{SITUACAO_PEDIDO[c.situacao] ?? c.situacao}</span> : '—'}
      {!c.autorizado && <small className="muted bloco">não autorizado</small>}
      {c.atrasado && <small className="neg bloco">entrega em atraso</small>}
    </>
  );
}

/**
 * Itens de pedido de compra com os campos do Sienge. Em espaço estreito cada item vira um cartão.
 * `semMaterial` / `semFornecedor`: na modal do material (ou do fornecedor) a coluna seria igual em todas as linhas.
 */
export function TabelaItens({ linhas, limite, semMaterial, semFornecedor }: {
  linhas: Compra[]; limite: number; semMaterial?: boolean; semFornecedor?: boolean;
}) {
  const visiveis = linhas.slice(0, limite);
  const origens = useOrigens(visiveis);
  const [sc, setSc] = useState<SolicitacaoAberta | null>(null);
  if (!linhas.length) return <p className="muted">Nenhuma compra.</p>;
  return (
    <div className="tabela-rolagem">
      {origens.semCota && (
        <p className="muted">A cota do dia do Sienge está perto do fim: as SCs que faltam não foram buscadas sozinhas.</p>
      )}
      <table className="titulos resp resp-largo">
        <thead>
          <tr>
            {!semMaterial && <th>Material</th>}
            <th>Data</th><th>Pedido</th><th>Situação</th><th>Obra</th>{!semFornecedor && <th>Fornecedor</th>}
            <th>Quantidade</th><th className="col-sec">Preço unitário</th><th>Preço líquido</th><th>Valor</th><th className="col-sec">Comprador do pedido</th>
          </tr>
        </thead>
        <tbody>
          {visiveis.map((c, i) => (
            <tr key={`${c.pedido}-${c.item}-${i}`}>
              {!semMaterial && (
                <td data-label="Material">
                  <CodInsumo id={c.insumoId} />{c.insumo}
                  {(c.codigo || c.detalhe || c.marca) && (
                    <small className="muted bloco">{[c.codigo && `cód. aux. ${c.codigo}`, c.detalhe, c.marca].filter(Boolean).join(' · ')}</small>
                  )}
                </td>
              )}
              <td data-label="Data">{dataBR(c.data)}</td>
              <td data-label="Pedido">
                <b title={`Sienge: Suprimentos › Pedido de compra ${c.pedido}${c.item > 0 ? `, item ${c.item}` : ''}`}>{c.pedido}</b>
                {c.item > 0 && <small className="muted bloco">item {c.item}</small>}
                {c.item > 0 && <OrigemPedido pedido={c.pedido} item={c.item} pronta={origens.de(c)} aguardando={origens.buscando}
                  aoAbrir={s => setSc({ id: s.solicitacao, item: s.item, compra: c })} />}
              </td>
              <td data-label="Situação"><SituacaoPedido c={c} /></td>
              <td data-label="Obra" className="txt">{c.obra || <span className="muted">Sem obra</span>}</td>
              {!semFornecedor && <td data-label="Fornecedor" className="txt">{c.fornecedor}</td>}
              <td data-label="Quantidade">{num(c.qtd)} {c.un}</td>
              <td data-label="Preço unitário" className="col-sec">{brlPreco(c.precoUnitario)}</td>
              <td data-label="Preço líquido">
                {brlPreco(c.preco)}{c.un && <small className="muted bloco">por {c.un}</small>}
                {ajuste(c) && <small className="muted bloco" title="O Sienge informa o preço unitário e o líquido; o valor pago é quantidade × preço líquido.">{ajuste(c)}</small>}
              </td>
              <td data-label="Valor"><b>{brlPreco(c.valor)}</b></td>
              <td data-label="Comprador do pedido" className="col-sec txt">{c.comprador || '—'}{c.condicaoPagamento && <small className="muted bloco">{c.condicaoPagamento}</small>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <SolicitacaoModal aberta={sc} fechar={() => setSc(null)} />
    </div>
  );
}
