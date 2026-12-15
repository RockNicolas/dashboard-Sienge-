import { useEffect, useRef, useState } from 'react';
import type { ContratoObra, ContratosObraResponse, MedicaoContrato } from '@server/types';
import { api, NaoAutenticado } from '../api/client';
import { useDashboard } from '../hooks/useDashboard';
import { brl, dataBR, num, pct } from '../lib/format';
import Modal from './Modal';
import { Card, Kpi, Kpis, MostrarMais, NomeLink, Tabela } from './ui';

const PASSO = 15;
const ORDEM_SITUACAO: Record<ContratoObra['situacao'], number> = {
  'em medição': 0, pendente: 1, 'totalmente medido': 2, concluído: 3, rescindido: 4,
};

/** Contratos e medições da obra, direto do Suprimentos do Sienge. */
export default function ContratosObra({ obraId, obra }: { obraId: string; obra: string }) {
  const { versao, novidades } = useDashboard();
  const [d, setD] = useState<ContratosObraResponse | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [ver, setVer] = useState(PASSO);
  const versaoVista = useRef(versao);

  useEffect(() => {
    const forcar = versao !== versaoVista.current; // "↻ Sienge" clicado
    versaoVista.current = versao;
    let vivo = true;
    setErro(null);
    api.contratosObra(obraId, forcar)
      .then(x => { if (vivo) setD(x); })
      .catch(e => { if (vivo) setErro(e instanceof NaoAutenticado ? 'Sessão expirada: entre novamente.' : (e as Error).message); });
    return () => { vivo = false; };
  }, [obraId, versao, novidades]);

  if (erro) return <Card titulo={`Contratos e medições: ${obra}`}><p className="erro">{erro}</p></Card>;
  if (!d) return <Card titulo={`Contratos e medições: ${obra}`}><p className="muted">Carregando contratos…</p></Card>;
  if (!d.disponivel) return null; // demonstração: não há contratos de exemplo

  const fornecedores = d.contratos.filter(c => c.lado === 'fornecedor')
    .sort((a, b) => ORDEM_SITUACAO[a.situacao] - ORDEM_SITUACAO[b.situacao] || b.medido - a.medido);
  const clientes = d.contratos.filter(c => c.lado === 'cliente');
  const contrato = aberto ? d.contratos.find(c => c.chave === aberto) : undefined;
  const f = d.fornecedores;
  const c = d.clientes;

  return (
    <>
      <Card titulo={`Contratos e medições: ${obra}`}>
        <p className="muted">
          Do Suprimentos do Sienge. <b>Medido</b> é o "total a liberar" das medições desta obra (o valor da nota);
          o líquido é o que sobra depois das retenções.
          {d.atualizado && <> Atualizado em {new Date(d.atualizado).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.</>}
        </p>
        {d.aviso && <p className="aviso-sync">{d.aviso}</p>}

        {c.contratos > 0 && (
          <>
            <h3 className="sub-card">Contrato com o cliente</h3>
            <Kpis>
              <Kpi titulo="Contratado" valor={brl(c.valor)} sub={`${num(c.contratos)} contrato(s)`} />
              <Kpi titulo="Medido" valor={brl(c.medido)} sub={c.valor ? `${pct((c.medido / c.valor) * 100)} do contrato` : '—'} />
              <Kpi titulo="A medir" valor={brl(c.aMedir)} sub="saldo do contrato" />
              <Kpi titulo="Medido sem nota" valor={<span className={c.semNota ? 'neg' : 'pos'}>{brl(c.semNotaValor)}</span>}
                sub={c.semNota ? `${num(c.semNota)} medição(ões) sem nota a receber` : 'toda medição já virou nota'} />
            </Kpis>
            <Tabela linhas={clientes} aoClicar={x => setAberto(x.chave)} tituloLinha={x => `Ver medições de ${x.numero}`} colunas={[
              { t: 'Contrato', f: x => <><NomeLink>{x.numero}</NomeLink><small className="muted bloco">{x.parte} · {x.objeto}</small></> },
              { t: 'Situação', f: x => x.situacao },
              { t: 'Contratado', f: x => brl(x.valor) },
              { t: 'Medido', f: x => <b>{brl(x.medido)}</b> },
              { t: '% medido', f: x => (x.pct == null ? '—' : pct(x.pct)), sec: true },
              { t: 'Medições', f: x => x.medicoes, sec: true },
            ]} />
          </>
        )}

        <h3 className="sub-card">Contratos com fornecedores e subempreiteiros</h3>
        {fornecedores.length ? (
          <>
            <Kpis>
              <Kpi titulo="Contratos" valor={num(f.contratos)} sub={f.contratosMultiObra ? `${num(f.contratosMultiObra)} valem para várias obras` : 'só desta obra'} />
              <Kpi titulo="Medido nesta obra" valor={brl(f.medido)} sub="total a liberar das medições" />
              <Kpi titulo="Contratado" valor={brl(f.valor)} sub="só contratos desta obra" />
              <Kpi titulo="A medir" valor={brl(f.aMedir)} sub="só contratos desta obra" />
            </Kpis>
            {f.contratosMultiObra > 0 && (
              <p className="muted">
                O Sienge informa o valor do contrato inteiro, somando todas as obras dele; por isso, nos contratos que valem para
                mais de uma obra, só o <b>medido nesta obra</b> é mostrado (sem % nem saldo).
              </p>
            )}
            <Tabela linhas={fornecedores.slice(0, ver)} aoClicar={x => setAberto(x.chave)} tituloLinha={x => `Ver medições de ${x.numero}`} colunas={[
              { t: 'Fornecedor', f: x => <><NomeLink>{x.parte}</NomeLink><small className="muted bloco">{x.numero} · {x.objeto}</small></> },
              { t: 'Situação', f: x => x.situacao },
              { t: 'Contrato', f: x => (x.obrasDoContrato > 1 ? <span className="muted" title={`Valor do contrato inteiro, em ${x.obrasDoContrato} obras`}>{x.obrasDoContrato} obras</span> : brl(x.valor)) },
              { t: 'Medido aqui', f: x => <b>{brl(x.medido)}</b> },
              { t: '% medido', f: x => (x.pct == null ? '—' : pct(x.pct)), sec: true },
              { t: 'A medir', f: x => (x.aMedir == null ? '—' : brl(x.aMedir)), sec: true },
              { t: 'Medições', f: x => x.medicoes, sec: true },
            ]} />
            <MostrarMais visiveis={ver} total={fornecedores.length} passo={PASSO} onMais={() => setVer(n => n + PASSO)} />
          </>
        ) : <p className="muted">Nenhum contrato com fornecedores nesta obra.</p>}
      </Card>

      <Modal aberto={!!contrato} fechar={() => setAberto(null)} titulo={contrato ? `${contrato.parte} · ${contrato.numero}` : ''}
        subtitulo={contrato && `${contrato.objeto} · ${contrato.situacao}`}>
        {contrato && <MedicoesDoContrato c={contrato} medicoes={d.medicoes.filter(m => m.contrato === contrato.chave)} />}
      </Modal>
    </>
  );
}

function MedicoesDoContrato({ c, medicoes }: { c: ContratoObra; medicoes: MedicaoContrato[] }) {
  const total = (k: 'bruto' | 'liquido') => medicoes.reduce((s, m) => s + m[k], 0);
  return (
    <>
      <Kpis>
        <Kpi titulo="Medido" valor={brl(c.medido)} sub={`${num(c.medicoes)} medição(ões)`} />
        <Kpi titulo="Líquido" valor={brl(total('liquido'))} sub="depois das retenções" />
        <Kpi titulo="Contrato" valor={c.obrasDoContrato > 1 ? `${c.obrasDoContrato} obras` : brl(c.valor)} sub={c.obrasDoContrato > 1 ? `valor total: ${brl(c.valor)}` : c.aMedir != null ? `${brl(c.aMedir)} a medir` : ''} />
        <Kpi titulo="Vigência" valor={`${dataBR(c.inicio)}`} sub={`até ${dataBR(c.fim)}`} />
      </Kpis>
      {medicoes.length ? (
        <Tabela linhas={medicoes} colunas={[
          { t: 'Nº', f: m => <b>{m.numero}</b> },
          { t: 'Data', f: m => dataBR(m.data) },
          { t: 'Vencimento', f: m => dataBR(m.vencimento), sec: true },
          { t: 'Mão de obra', f: m => (m.maoDeObra ? brl(m.maoDeObra) : '—'), sec: true },
          { t: 'Material', f: m => (m.material ? brl(m.material) : '—'), sec: true },
          { t: 'Total a liberar', f: m => <b>{brl(m.bruto)}</b> },
          { t: 'Líquido', f: m => brl(m.liquido), sec: true },
          { t: 'Situação', f: m => (m.finalizada ? 'finalizada' : m.autorizada ? 'autorizada' : 'aguardando') },
          ...(c.lado === 'cliente' ? [{ t: 'Nota a receber', f: (m: MedicaoContrato) => (m.nota === 'sem nota' ? <span className="neg">sem nota</span> : m.nota === 'emitida' ? <span className="pos">emitida</span> : '—') }] : []),
          { t: 'Observação', f: m => m.observacao || '—', sec: true },
        ]} />
      ) : <p className="muted">Nenhuma medição desta obra neste contrato.</p>}
    </>
  );
}
