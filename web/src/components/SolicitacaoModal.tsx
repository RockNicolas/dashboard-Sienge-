import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AnexoSolicitacao, Compra, DetalheItemSC, ItemSolicitacao, SolicitacaoCompra } from '@server/types';
import { api } from '../api/client';
import { nomeDoArquivo, salvarArquivo } from '../lib/arquivo';
import { brlPreco, dataBR, num, pct, SITUACAO_PEDIDO } from '../lib/format';
import Modal from './Modal';
import { Barra, Card, CodInsumo } from './ui';

export interface SolicitacaoAberta { id: string; item: string; compra: Compra } // item = item da SC que virou a linha clicada

// situação da SC com o nome e a cor (as mesmas cores da situação do pedido)
const SITUACAO_SC: Record<string, [string, string]> = {
  PENDING: ['Pendente', 'PENDING'], PARTIALLY_ATTENDED: ['Parcialmente atendida', 'PARTIALLY_DELIVERED'],
  FULLY_ATTENDED: ['Totalmente atendida', 'FULLY_DELIVERED'], CANCELED: ['Cancelada', 'CANCELED'],
};

/** Apropriação (item do orçamento) e entregas de um item da SC. */
function DetalheDoItem({ id, item, un }: { id: string; item: number; un: string }) {
  const [d, setD] = useState<DetalheItemSC | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    let atual = true;
    api.itemSolicitacao(id, item)
      .then(x => { if (atual) setD(x); })
      .catch(e => { if (atual) setErro((e as Error).message); });
    return () => { atual = false; };
  }, [id, item]);

  if (erro) return <p className="neg">{erro}</p>;
  if (!d) return <p className="muted">Buscando apropriação e entregas…</p>;
  const prevista = d.entregas.reduce((s, e) => s + e.prevista, 0);
  const entregue = d.entregas.reduce((s, e) => s + e.entregue, 0);
  return (
    <>
      {prevista > 0 && (
        <div className="sc-andamento">
          <span>Entregue <b>{num(entregue)} {un}</b> de {num(prevista)} {un}</span>
          <Barra v={entregue} max={prevista} />
        </div>
      )}
      <h4 className="sub-card">Entregas</h4>
      {d.entregas.length ? (
        <table className="compacta">
          <thead><tr><th>Data da necessidade</th><th>Prevista</th><th>Entregue</th><th>Falta</th></tr></thead>
          <tbody>
            {d.entregas.map((e, i) => (
              <tr key={i}>
                <td>{e.data ? dataBR(e.data) : '—'}</td>
                <td>{num(e.prevista)} {un}</td>
                <td>{num(e.entregue)} {un}</td>
                <td>{e.saldoCancelado ? 'saldo cancelado' : e.entregue < e.prevista ? `${num(e.prevista - e.entregue)} ${un}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">Sem entregas previstas.</p>}
      <h4 className="sub-card">Apropriação no orçamento</h4>
      {d.apropriacoes.length ? (
        <table className="compacta">
          <thead><tr><th>Item do orçamento</th><th>Unidade construtiva</th><th>Quantidade</th><th>%</th></tr></thead>
          <tbody>
            {d.apropriacoes.map((a, i) => (
              <tr key={i}>
                <td>
                  {a.servico || <span className="muted">nome aparece depois de buscar os insumos desta obra em Custos por obra</span>}
                  <small className="muted bloco">ref. {a.referencia}</small>
                </td>
                <td>{[a.unidadeId, a.unidade].filter(Boolean).join(' - ') || '—'}</td>
                <td>{num(a.qtd)} {un}</td>
                <td>{pct(a.pct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">Sem apropriação.</p>}
    </>
  );
}

function Anexos({ id, anexos, aviso }: { id: string; anexos?: AnexoSolicitacao[]; aviso?: string }) {
  const [baixando, setBaixando] = useState(0);
  const [erro, setErro] = useState('');
  const baixar = async (a: AnexoSolicitacao) => {
    setBaixando(a.numero); setErro('');
    try {
      const r = await api.anexoSolicitacao(id, a.numero);
      salvarArquivo(r.blob, nomeDoArquivo(r.cabecalho, a.nome));
    } catch (e) { setErro((e as Error).message); }
    finally { setBaixando(0); }
  };
  return (
    <Card titulo="Anexos">
      {!anexos && <p className="muted">{aviso || 'Não foi possível consultar os anexos.'}</p>}
      {anexos?.length === 0 && <p className="muted">Esta solicitação não tem anexos.</p>}
      <ul className="sc-anexos">
        {anexos?.map(a => (
          <li key={a.numero}>
            <button type="button" className="sec" disabled={baixando === a.numero} onClick={() => baixar(a)}>
              {baixando === a.numero ? 'baixando…' : `⤓ ${a.nome}`}
            </button>
            {a.descricao && <small className="muted">{a.descricao}</small>}
          </li>
        ))}
      </ul>
      {erro && <p className="neg">{erro}</p>}
    </Card>
  );
}

function Item({ id, i, daCompra }: { id: string; i: ItemSolicitacao; daCompra: boolean }) {
  // o item da linha clicada já abre; os outros só quando pedidos (cada um gasta cota)
  const [aberto, setAberto] = useState(daCompra);
  return (
    <div className={daCompra ? 'card sc-da-linha' : 'card'}>
      <div className="sc-cab">
        <div>
          <b><CodInsumo id={i.insumoId} />{i.insumo}</b>
          {daCompra && <span className="sc-marca">item desta compra</span>}
          <small className="muted bloco">
            {[`item ${i.item}`, `pedido ${num(i.qtd)} ${i.un}`, i.precoEstimado ? `preço estimado ${brlPreco(i.precoEstimado)}` : '', i.detalhe, i.marca, i.observacao]
              .filter(Boolean).join(' · ')}
          </small>
        </div>
        <button type="button" className="sec mini" onClick={() => setAberto(a => !a)} aria-expanded={aberto}>
          {aberto ? 'Esconder' : 'Ver entregas e apropriação'}
        </button>
      </div>
      {aberto && <DetalheDoItem id={id} item={i.item} un={i.un} />}
    </div>
  );
}

function Conteudo({ id, item, compra: c }: SolicitacaoAberta) {
  const [sc, setSc] = useState<SolicitacaoCompra | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    let atual = true;
    api.solicitacao(id)
      .then(x => { if (atual) setSc(x); })
      .catch(e => { if (atual) setErro((e as Error).message); });
    return () => { atual = false; };
  }, [id]);

  if (erro) return <div className="erro">{erro}</div>;
  if (!sc) return <p className="muted">Buscando a solicitação no Sienge…</p>;
  const [situacao, cor] = SITUACAO_SC[sc.situacao] ?? [sc.situacao || '—', ''];
  const doPedido = sc.itens.find(i => String(i.item) === item);
  const unidadeDiferente = doPedido && doPedido.insumoId === c.insumoId && doPedido.un && c.un && doPedido.un !== c.un;
  const itens = [...sc.itens].sort((a, b) => Number(String(b.item) === item) - Number(String(a.item) === item) || a.item - b.item);
  return (
    <>
      <div className="cols">
        <Card titulo="1. O que foi pedido (solicitação)">
          <dl className="ficha">
            <div><dt>Solicitante</dt><dd>{sc.solicitante || '—'}</dd></div>
            <div><dt>Data da solicitação</dt><dd>{sc.data ? dataBR(sc.data) : '—'}</dd></div>
            <div><dt>Situação</dt><dd><span className={`tag st-${cor}`}>{situacao}</span></dd></div>
            <div><dt>Departamento (código)</dt><dd>{sc.departamentoId || '—'}</dd></div>
            <div><dt>Obra</dt><dd>{sc.obra || '—'}</dd></div>
            <div><dt>Observação</dt><dd>{sc.observacao || '—'}</dd></div>
          </dl>
        </Card>
        <Card titulo="2. O que foi comprado (pedido de compra)">
          <dl className="ficha">
            <div><dt>Pedido</dt><dd>{c.pedido} · item {c.item}</dd></div>
            <div><dt>Data do pedido</dt><dd>{dataBR(c.data)}</dd></div>
            <div><dt>Situação</dt><dd>{c.situacao ? <span className={`tag st-${c.situacao}`}>{SITUACAO_PEDIDO[c.situacao] ?? c.situacao}</span> : '—'}</dd></div>
            <div><dt>Fornecedor</dt><dd>{c.fornecedor}</dd></div>
            <div><dt>Comprador do pedido</dt><dd>{c.comprador || '—'}</dd></div>
            <div><dt>Condição de pagamento</dt><dd>{c.condicaoPagamento || '—'}</dd></div>
            <div><dt>Quantidade × preço</dt><dd>{num(c.qtd)} {c.un} × {brlPreco(c.preco)}</dd></div>
            <div><dt>Valor</dt><dd><b>{brlPreco(c.valor)}</b></dd></div>
          </dl>
        </Card>
      </div>
      {unidadeDiferente && (
        <div className="aviso-sync">
          A solicitação está em <b>{doPedido.un}</b> e o pedido foi feito em <b>{c.un}</b>. Confira no Sienge: a quantidade entregue pode
          não bater com a pedida por causa da unidade.
        </div>
      )}
      <Anexos id={sc.id} anexos={sc.anexos} aviso={sc.avisoAnexos} />
      <h3 className="secao-pagina">Insumos da solicitação ({sc.itens.length})</h3>
      {itens.map(i => <Item key={i.item} id={sc.id} i={i} daCompra={String(i.item) === item} />)}
      {!itens.length && <p className="muted">A solicitação não tem itens.</p>}
    </>
  );
}

/** Solicitação de compra em modal. Vai direto no body: pode ser aberta de dentro de outra modal (fornecedor, material). */
export default function SolicitacaoModal({ aberta, fechar }: { aberta: SolicitacaoAberta | null; fechar: () => void }) {
  if (!aberta) return null;
  return createPortal(
    <Modal aberto fechar={fechar} titulo={`Solicitação de compra ${aberta.id}`} subtitulo={aberta.compra.obra}>
      <Conteudo key={`${aberta.id}/${aberta.item}`} {...aberta} />
    </Modal>,
    document.body,
  );
}
