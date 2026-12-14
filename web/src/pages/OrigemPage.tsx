import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { FontesDados } from '@server/types';
import { api } from '../api/client';
import { Card } from '../components/ui';
import { dataBR, dataHora } from '../lib/format';

type IdFonte = 'compras' | 'sc' | 'fornecedores' | 'obras' | 'custos' | 'pagar' | 'receber' | 'caixa';

interface Fonte { id: IdFonte; nome: string; sienge: string; consulta: string; atualiza: string; campos: string }

/** Cada informação que o painel traz do Sienge: onde fica lá, por qual consulta (só leitura) e quando atualiza. */
const FONTES: Fonte[] = [
  {
    id: 'compras', nome: 'Pedidos de compra', sienge: 'Suprimentos › Pedido de compra',
    consulta: 'GET /purchase-orders e /purchase-orders/{pedido}/items',
    atualiza: 'Ao abrir o painel, se a última busca tiver mais de 15 min (o botão ↻ Sienge força)',
    campos: 'número do pedido e do item, data, fornecedor, obra, insumo (número e código), quantidade, preço unitário e líquido, situação, autorização, atraso de entrega, comprador, condição de pagamento',
  },
  {
    id: 'sc', nome: 'Solicitação de compra (SC)', sienge: 'Suprimentos › Solicitação de compra',
    consulta: 'GET /purchase-orders/{pedido}/items/{item}/purchase-requests',
    atualiza: 'Sozinha, para os itens que aparecem na tela (1 requisição por item, uma vez só; para antes dos últimos 30% da cota do dia)',
    campos: 'número da SC e do item que originaram o item do pedido, quantidade atendida; ao clicar na SC: solicitante, data, departamento, situação, insumos, anexos e, por item, apropriação e entregas (GET /purchase-requests/{id}, /all/items, /attachments, /buildings-appropriations e /delivery-requirements)',
  },
  {
    id: 'fornecedores', nome: 'Credores (fornecedores)', sienge: 'Cadastro de credores',
    consulta: 'GET /creditors', atualiza: 'Junto com os pedidos, para os fornecedores que ainda não estavam no painel',
    campos: 'razão social, nome fantasia, CNPJ/CPF, cidade, telefone, e-mail, ativo ou inativo',
  },
  {
    id: 'obras', nome: 'Obras', sienge: 'Cadastro de empreendimentos / obras',
    consulta: 'GET /enterprises', atualiza: 'Junto com os pedidos', campos: 'código e nome da obra',
  },
  {
    id: 'custos', nome: 'Insumos da obra', sienge: 'Engenharia › Insumos da obra (mesma regra do Relatório de Apropriações de Insumos)',
    consulta: 'bulk-data GET /building/resources', atualiza: 'No máximo a cada 12 h por obra',
    campos: 'orçado (itens do orçamento), pendente (saldos de pedidos e contratos), atendido (notas fiscais e medições), por tipo de insumo, serviço e insumo',
  },
  {
    id: 'pagar', nome: 'Contas a pagar', sienge: 'Financeiro › Contas a pagar › Títulos e parcelas',
    consulta: 'bulk-data GET /outcome · GET /bills (dados do título)',
    atualiza: 'No máximo a cada ~14 h (cota bulk-data do plano Free; o botão ↻ Sienge força)',
    campos: 'título, documento, credor, emissão, vencimento, valor, saldo, pagamentos (baixas), autorização, apropriação por obra, centro de custo e plano financeiro, observação',
  },
  {
    id: 'receber', nome: 'Contas a receber', sienge: 'Financeiro › Contas a receber › Títulos e parcelas',
    consulta: 'bulk-data GET /income', atualiza: 'No máximo a cada ~14 h (junto com o contas a pagar)',
    campos: 'título, documento, cliente, vencimento, valor, saldo, recebimentos, inadimplência, origem (Medições, Comercial, Contas a receber), unidade, centro de custo e plano financeiro',
  },
  {
    id: 'caixa', nome: 'Caixa e bancos', sienge: 'Financeiro › Caixa e bancos',
    consulta: 'bulk-data GET /bank-movement · GET /checking-accounts · GET /accounts-balances',
    atualiza: 'No máximo a cada ~14 h (junto com o contas a pagar)',
    campos: 'movimentos de entrada (E) e saída (S), estornos, conciliação, contas correntes e saldo de cada conta',
  },
];

/** O que cada tela mostra e de quais fontes vem. `calculo`: o que é conta do painel (não existe pronto no Sienge). */
const TELAS: { tela: string; rota: string; itens: { o: string; de: IdFonte[]; calculo?: string }[] }[] = [
  {
    tela: 'Visão geral', rota: '/', itens: [
      { o: 'Total comprado, pedidos, ticket médio, materiais e obras', de: ['compras', 'obras'] },
      { o: 'Maior fornecedor e top 5 fornecedores', de: ['compras', 'fornecedores'] },
      { o: 'Compras por mês e a cor de cada mês', de: ['compras'], calculo: 'cada mês comparado com a média dos meses com compra' },
    ],
  },
  {
    tela: 'Comparativos', rota: '/comparativos', itens: [
      { o: 'Compras do período × anterior × ano anterior', de: ['compras'], calculo: 'soma por período e variação %' },
      { o: 'Receitas, despesas e resultado', de: ['receber', 'pagar'], calculo: 'pelas parcelas que vencem em cada período' },
    ],
  },
  {
    tela: 'Histórico de compras', rota: '/compras', itens: [
      { o: 'Itens dos pedidos de compra', de: ['compras', 'obras'] },
      { o: 'SC de origem de cada item', de: ['sc'] },
    ],
  },
  {
    tela: 'Fornecedores', rota: '/fornecedores', itens: [
      { o: 'Ranking, classes A/B/C e entregas em atraso', de: ['compras'], calculo: 'curva ABC pelo valor comprado' },
      { o: 'Cadastro (CNPJ, cidade, telefone)', de: ['fornecedores'] },
    ],
  },
  {
    tela: 'Custos por obra', rota: '/custos-obra', itens: [
      { o: 'Material comprado por obra', de: ['compras', 'obras'] },
      { o: 'Orçado × pendente × atendido e saldo do orçamento', de: ['custos'], calculo: 'saldo = orçado − atendido − pendente' },
    ],
  },
  {
    tela: 'Resultado da obra', rota: '/resultado-obra', itens: [
      { o: 'Receitas e recebido', de: ['receber'] },
      { o: 'Despesas e pago', de: ['pagar'] },
      { o: 'Evolução lucro × prejuízo "pelo caixa"', de: ['caixa'] },
      { o: 'Margem, tendência e cores', de: ['receber', 'pagar'], calculo: 'margem = resultado ÷ receitas' },
    ],
  },
];

const nomeFonte = (id: IdFonte) => FONTES.find(f => f.id === id)!.nome;

function ultima(id: IdFonte, f: FontesDados | null): string {
  if (!f) return '…';
  if (f.mock) return 'demonstração';
  const quando = (s: string | null | undefined) => (s ? dataHora(s) : 'ainda não sincronizado');
  switch (id) {
    case 'compras': case 'obras': return f.compras ? `${dataHora(f.compras.em)} (pedidos de ${dataBR(f.compras.de)} a ${dataBR(f.compras.ate)})` : quando(null);
    case 'sc': return 'conforme os itens aparecem na tela';
    case 'fornecedores': return quando(f.fornecedores);
    case 'custos': return quando(f.custos);
    default: return quando(f.financeiro);
  }
}

/** Origem dos dados: de onde, no Sienge, vem cada informação do painel. */
export default function OrigemPage() {
  const [f, setF] = useState<FontesDados | null>(null);
  useEffect(() => { void api.origem().then(setF).catch(() => setF(null)); }, []);

  return (
    <>
      <p className="muted">
        Tudo o que o painel mostra vem do Sienge, pela API oficial e <b>só para leitura</b>: o painel nunca altera nada no Sienge.
        Os dados ficam guardados no painel e são atualizados conforme a coluna "Atualização". Os cálculos (médias, margens,
        comparações e cores) são feitos pelo painel a partir desses dados.
        {f && !f.mock && f.obrasEscolhidas != null && ` Do Sienge vêm só as ${f.obrasEscolhidas} obra(s) escolhida(s) em Configurações.`}
        {f?.mock && ' Agora o painel está em modo de demonstração: os números são de exemplo.'}
      </p>
      <div className="barra-fin">
        <button className="sec" onClick={() => window.print()}>Imprimir / salvar em PDF</button>
      </div>

      <Card titulo="De onde vem cada informação no Sienge">
        {/* textos longos: tabela própria, alinhada à esquerda, que quebra linha e rola de lado se não couber */}
        <div className="tabela-rolagem">
          <table className="titulos resp origem-fontes">
            <thead>
              <tr><th>Informação</th><th>No Sienge</th><th>O que vem</th><th>Atualização</th><th>Última atualização</th></tr>
            </thead>
            <tbody>
              {FONTES.map(x => (
                <tr key={x.id}>
                  <td data-label="Informação" className="txt"><b>{x.nome}</b></td>
                  <td data-label="No Sienge" className="txt">{x.sienge}<code className="consulta bloco">{x.consulta}</code></td>
                  <td data-label="O que vem" className="txt"><small>{x.campos}</small></td>
                  <td data-label="Atualização" className="txt"><small>{x.atualiza}</small></td>
                  <td data-label="Última atualização" className="txt">{ultima(x.id, f)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card titulo="O que cada tela mostra">
        <div className="origem-telas">
          {TELAS.map(t => (
            <div key={t.tela}>
              <h3><Link to={t.rota}>{t.tela}</Link></h3>
              <ul>
                {t.itens.map(i => (
                  <li key={i.o}>
                    <b>{i.o}</b>
                    <span className="muted"> ← {i.de.map(nomeFonte).join(' + ')}</span>
                    {i.calculo && <small className="muted bloco">calculado pelo painel: {i.calculo}</small>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Card>

      <p className="muted">
        Para achar um item no Sienge: no Histórico de compras, cada linha mostra o número do pedido e do item, e
        a solicitação de compra (SC) que deu origem a ele aparece na própria linha. No contas a pagar e a receber, use o número do título.
        Despesas e receitas não somam duas vezes: previsões (PPC, PCT, PVRH, PRCL) ficam à parte, e baixa por substituição, cancelamento, devolução,
        distrato ou abatimento de adiantamento não conta como pagamento. Transferência entre contas não é entrada nem saída.
      </p>
    </>
  );
}
