import { useEffect, useState } from 'react';
import type { Compra, OrigemPedidoItem, SolicitacaoOrigem } from '@server/types';
import { api } from '../api/client';

const chave = (c: { pedido: string; item: number }) => `${c.pedido}/${c.item}`;

/**
 * SCs das linhas que estão na tela, buscadas de uma vez. O que já foi buscado vem guardado do painel; espera um
 * instante antes de pedir, para não gastar cota com linhas que só passam enquanto se digita na busca.
 */
export function useOrigens(linhas: Compra[]) {
  const [origens, setOrigens] = useState(() => new Map<string, OrigemPedidoItem>());
  const [buscando, setBuscando] = useState(false);
  const [semCota, setSemCota] = useState(false);
  const itens = [...new Map(linhas.filter(c => c.item > 0).map(c => [chave(c), { pedido: c.pedido, item: c.item }])).values()].slice(0, 500);
  const assinatura = itens.map(chave).join(',');

  useEffect(() => {
    const faltam = itens.filter(i => !origens.has(chave(i)));
    if (!faltam.length) return;
    let atual = true;
    const espera = setTimeout(() => {
      setBuscando(true);
      api.origemPedidos(faltam)
        .then(r => {
          if (!atual) return;
          setSemCota(r.semCota);
          setOrigens(m => new Map([...m, ...r.itens.map(o => [chave(o), o] as const)]));
        })
        .catch(() => { /* fica o link "ver SC de origem" em cada linha, que mostra o erro */ })
        .finally(() => { if (atual) setBuscando(false); });
    }, 400);
    return () => { atual = false; clearTimeout(espera); setBuscando(false); };
  }, [assinatura]);

  return { de: (c: Compra) => origens.get(chave(c)), buscando, semCota };
}

/**
 * Solicitação de compra (SC) que originou o item do pedido. Normalmente já vem pronta de `useOrigens`; o link só
 * aparece quando a busca automática não trouxe (cota do dia no limite ou erro).
 */
export function OrigemPedido({ pedido, item, pronta, aguardando, aoAbrir }: {
  pedido: string; item: number; pronta?: OrigemPedidoItem; aguardando?: boolean; aoAbrir: (s: SolicitacaoOrigem) => void;
}) {
  const [pedida, setPedida] = useState<OrigemPedidoItem | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const origem = pronta ?? (pedida && pedida.pedido === pedido && pedida.item === item ? pedida : null);

  if (origem) {
    if (!origem.solicitacoes.length) return <small className="muted bloco">sem SC (pedido direto)</small>;
    return (
      <>
        {origem.solicitacoes.map(s => (
          <button type="button" key={`${s.solicitacao}/${s.item}`} className="link-origem sc" onClick={() => aoAbrir(s)}
            title="Ver quem solicitou, a data e os insumos desta solicitação de compra">
            SC {s.solicitacao}{s.item ? ` · item ${s.item}` : ''}
          </button>
        ))}
      </>
    );
  }
  if (aguardando) return <small className="muted bloco">buscando SC…</small>;
  const buscar = async () => {
    setCarregando(true); setErro('');
    try { setPedida(await api.origemPedidoItem(pedido, item)); }
    catch (e) { setErro((e as Error).message); }
    finally { setCarregando(false); }
  };
  return (
    <>
      <button type="button" className="link-origem" onClick={buscar} disabled={carregando}
        title="Busca no Sienge a solicitação de compra (SC) de origem deste item (1 requisição; depois fica guardada)">
        {carregando ? 'buscando…' : erro ? 'tentar de novo' : 'ver SC de origem'}
      </button>
      {erro && <small className="neg bloco">{erro}</small>}
    </>
  );
}
