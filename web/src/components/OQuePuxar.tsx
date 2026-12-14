import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ConfigSync } from '@server/types';
import { api } from '../api/client';
import { useDashboard } from '../hooks/useDashboard';
import { dataBR, dataHora } from '../lib/format';
import { nomePeriodoSync } from '../lib/periodo';

const MAX_OBRAS = 8;

/** Resumo do que o painel busca no Sienge: período, obras e cada informação com a última atualização. */
export default function OQuePuxar({ escolha, alterar, ocupado }: { escolha: ConfigSync | null; alterar: () => void; ocupado: boolean }) {
  const { dados, filtros, aplicar, versao } = useDashboard();
  const nav = useNavigate();
  const [fornecedoresEm, setFornecedoresEm] = useState<string | null>(null);
  const [todasAsObras, setTodasAsObras] = useState(false);

  // a data do cadastro de fornecedores só vem na consulta de origem (leitura local, não gasta cota)
  useEffect(() => {
    let atual = true;
    api.origem().then(o => { if (atual) setFornecedoresEm(o.fornecedores); }).catch(() => { /* fica sem a data */ });
    return () => { atual = false; };
  }, [versao, dados?.atualizado]);

  if (!dados) return null;
  const botao = (
    <button type="button" className="sec" disabled={ocupado} onClick={alterar}>
      {escolha ? 'Alterar obras, período e informações' : 'Escolher obras, período e informações'}
    </button>
  );

  const ids = escolha?.obras ?? null;
  const obras = (ids ?? []).map(id => ({ id, nome: dados.obrasDisponiveis.find(o => o.id === id)?.nome ?? `Obra ${id}` }));
  const datas = !escolha ? null
    : escolha.periodo === 'personalizado' ? `${dataBR(escolha.de)} a ${escolha.ate ? dataBR(escolha.ate) : 'hoje'}`
    : dados.janela ? `${dataBR(dados.janela.de)} a ${dataBR(dados.janela.ate)}` : null;

  const { compras, insumos, financeiro } = dados.sincronias;
  const informacoes = !escolha ? [] : [
    { nome: 'Compras', telas: 'Visão geral, Histórico de compras e Fornecedores', ligado: true, em: compras.em, velho: compras.velho },
    { nome: 'Cadastro dos fornecedores', telas: 'Nome, CNPJ e contato de cada um', ligado: escolha.fornecedores, em: fornecedoresEm, velho: false },
    { nome: 'Insumos da Obra', telas: 'Custos por obra e Análise da obra', ligado: escolha.insumosObra, em: insumos.em, velho: insumos.velho },
    { nome: 'Financeiro', telas: 'Resultado da obra e Análise da obra', ligado: escolha.financeiro, em: financeiro.em, velho: financeiro.velho },
  ];

  const analisar = (obra: string) => { aplicar({ ...filtros, obra }); nav('/analise-obra'); };

  return (
    <div className="card">
      <div className="puxar-topo"><h2>O que puxar do Sienge</h2>{botao}</div>
      {!escolha ? (
        <p className="muted">
          Ainda não escolhido: o painel busca no Sienge o período do filtro de cada tela, em todas as obras.
          Escolha as obras e o período para controlar quanto da cota diária isso gasta.
        </p>
      ) : (
        <>
          <h3 className="sub-card">Período</h3>
          <p className="puxar-periodo"><b>{nomePeriodoSync(escolha.periodo)}</b>{datas && <span className="muted">{datas}</span>}</p>

          <h3 className="sub-card">{ids ? `Obras (${obras.length})` : 'Obras'}</h3>
          {ids ? (
            <ul className="puxar-obras">
              {(todasAsObras ? obras : obras.slice(0, MAX_OBRAS)).map(o => (
                <li key={o.id}>
                  <span>{o.nome}</span>
                  <button type="button" className="sec mini" onClick={() => analisar(o.id)}>Ver análise</button>
                </li>
              ))}
            </ul>
          ) : <p className="muted">Todas as obras que o usuário de API enxerga.</p>}
          {obras.length > MAX_OBRAS && (
            <button type="button" className="sec mini" onClick={() => setTodasAsObras(v => !v)}>
              {todasAsObras ? 'Mostrar menos' : `Mostrar as ${obras.length} obras`}
            </button>
          )}

          <h3 className="sub-card">Informações</h3>
          <ul className="puxar-itens">
            {informacoes.map(i => (
              <li key={i.nome} className={i.ligado ? undefined : 'desligado'}>
                <i aria-hidden="true">{i.ligado ? '✓' : '–'}</i>
                <div>
                  <b>{i.nome}</b>
                  <small className="muted bloco">{i.telas}</small>
                  <small className={i.ligado && i.velho ? 'bloco velho' : 'muted bloco'}>
                    {!i.ligado ? 'desligado' : dados.mock ? 'dados de demonstração' : i.em ? `atualizado ${dataHora(i.em)}` : 'ainda não buscado'}
                    {i.ligado && i.velho && !dados.mock && ' · use ↻ Sienge'}
                  </small>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {dados.mock && <p className="hint">Em demonstração dá para simular; vale quando o usuário de API for cadastrado.</p>}
    </div>
  );
}
