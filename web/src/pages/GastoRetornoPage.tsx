import { useEffect, useState } from 'react';
import { Bar } from 'react-chartjs-2';
import type { ConferenciaItem, GastoRetornoDetalhe, GastoRetornoObra, GastoRetornoResponse } from '@server/types';
import { api, NaoAutenticado } from '../api/client';
import { Card, Grafico, Kpi, Kpis, MostrarMais, NomeLink, Tabela } from '../components/ui';
import { useDashboard } from '../hooks/useDashboard';
import { brl, brlCurto, COR, eixoBRL, num, rotuloEixo, rotuloPeriodo } from '../lib/format';

const PASSO = 15;
/** Valor com sinal: sobra em verde, falta em vermelho. */
const Sinal = ({ v }: { v: number }) => <span className={v < 0 ? 'neg' : 'pos'}>{v < 0 ? '−' : '+'}{brl(Math.abs(v))}</span>;
const pct1 = (n: number | null) => (n == null ? '—' : `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
const veredito = (o: Pick<GastoRetornoObra, 'receita' | 'resultado'>) =>
  !o.receita ? 'sem receita lançada' : o.resultado >= 0 ? 'deu lucro' : 'deu prejuízo';

/** Gasto × Retorno: quanto a obra custou, quanto trouxe e se valeu a pena — a visão da diretoria. */
export default function GastoRetornoPage() {
  const { filtros, aplicar, novidades, dados } = useDashboard();
  const [d, setD] = useState<GastoRetornoResponse | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ver, setVer] = useState(PASSO);

  useEffect(() => {
    let vivo = true;
    setErro(null);
    api.gastoRetorno(filtros)
      .then(x => { if (vivo) setD(x); })
      .catch(e => { if (vivo) setErro(e instanceof NaoAutenticado ? 'Sessão expirada: entre novamente.' : (e as Error).message); });
    return () => { vivo = false; };
  }, [filtros, novidades, dados?.atualizado]);

  if (erro) return <div className="erro">Erro: {erro}</div>;
  if (!d) return <p className="muted">Carregando gasto e retorno das obras…</p>;
  const escolher = (obra: string) => aplicar({ ...filtros, obra });

  return (
    <>
      {d.aviso && <p className="aviso-sync">{d.aviso}</p>}
      {d.obra ? <UmaObra o={d.obra} voltar={() => escolher('')} /> : <TodasAsObras d={d} escolher={escolher} ver={ver} setVer={setVer} />}
    </>
  );
}

function TodasAsObras({ d, escolher, ver, setVer }: { d: GastoRetornoResponse; escolher: (id: string) => void; ver: number; setVer: (n: number) => void }) {
  const t = d.total;
  const grafico = d.obras.slice(0, 12);
  // obra sem nenhuma receita lançada ainda não pode ser julgada: fica fora do resultado
  const comReceita = d.obras.filter(o => o.receita > 0);
  const semReceita = d.obras.filter(o => !o.receita);
  const gastoSemReceita = semReceita.reduce((s, o) => s + o.gasto, 0);
  const resultado = comReceita.reduce((s, o) => s + o.resultado, 0);
  const receitaCom = comReceita.reduce((s, o) => s + o.receita, 0);
  const margem = receitaCom ? (resultado / receitaCom) * 100 : null;
  return (
    <>
      <p className="muted">
        Quanto cada obra custou (contas a pagar) e quanto trouxe (medições e demais contas a receber), pelo mês do serviço.
        Clique numa obra para ver para onde foi o dinheiro.
      </p>
      <Kpis>
        <Kpi titulo="Gastei" valor={brl(t.gasto)} sub={`${brl(t.pago)} já pago`} />
        <Kpi titulo="Recebi / medi" valor={brl(t.receita)} sub={`${brl(t.recebido)} já recebido`} />
        <Kpi titulo="Resultado" valor={comReceita.length ? <Sinal v={resultado} /> : '—'}
          sub={semReceita.length ? `das ${num(comReceita.length)} obras com receita · margem ${pct1(margem)}` : `margem ${pct1(margem)}`} />
        <Kpi titulo="Obras" valor={num(d.obras.length)}
          sub={`${num(comReceita.filter(o => o.resultado < 0).length)} com prejuízo${semReceita.length ? ` · ${num(semReceita.length)} sem receita` : ''}`} />
      </Kpis>
      {semReceita.length > 0 && (
        <p className="aviso-filtro">
          {semReceita.length === 1 ? '1 obra ainda não tem' : `${num(semReceita.length)} obras ainda não têm`} receita lançada no Sienge no período
          ({brl(gastoSemReceita)} gastos). Sem nota ou medição a receber no centro de custo dela, não dá para dizer se valeu a pena:
          {semReceita.length === 1 ? ' ela fica' : ' elas ficam'} fora do resultado até a primeira medição.
        </p>
      )}
      {grafico.length > 0 && (
        <Card titulo="Gastei × recebi por obra">
          <Grafico linhas={grafico.length} porLinha={2.6}>
            <Bar
              data={{
                labels: grafico.map(o => o.obra),
                datasets: [
                  { label: 'Gastei', data: grafico.map(o => o.gasto), backgroundColor: COR.terciaria },
                  { label: 'Recebi / medi', data: grafico.map(o => o.receita), backgroundColor: COR.bom },
                ],
              }}
              options={{
                indexAxis: 'y', responsive: true, maintainAspectRatio: false,
                scales: { x: { ticks: { callback: (v: string | number) => brlCurto(Number(v)), maxTicksLimit: window.innerWidth < 640 ? 3 : 5 } }, y: { ticks: { callback: rotuloEixo } } },
                onClick: (_, els) => { if (els[0]) escolher(grafico[els[0].index].obraId); },
                onHover: (e, els) => { (e.native!.target as HTMLElement).style.cursor = els.length ? 'pointer' : 'default'; },
              }}
            />
          </Grafico>
        </Card>
      )}
      <Card titulo="Valeu a pena? Obra por obra">
        {d.obras.length ? (
          <>
            <Tabela linhas={d.obras.slice(0, ver)} aoClicar={o => escolher(o.obraId)} tituloLinha={o => `Ver ${o.obra}`} colunas={[
              { t: 'Obra', f: o => <NomeLink>{o.obra}</NomeLink> },
              { t: 'Gastei', f: o => brl(o.gasto) },
              { t: 'Recebi / medi', f: o => brl(o.receita) },
              { t: 'Resultado', f: o => (o.receita ? <b><Sinal v={o.resultado} /></b> : <span className="muted">—</span>) },
              { t: 'Margem', f: o => pct1(o.margem) },
              { t: 'Veredito', f: o => <span className={!o.receita ? 'muted' : o.resultado >= 0 ? 'pos' : 'neg'}>{veredito(o)}</span> },
            ]} />
            <MostrarMais visiveis={ver} total={d.obras.length} passo={PASSO} onMais={() => setVer(ver + PASSO)} />
          </>
        ) : <p className="muted">Nenhuma obra com gasto ou receita no período.</p>}
      </Card>
    </>
  );
}

function UmaObra({ o, voltar }: { o: GastoRetornoDetalhe; voltar: () => void }) {
  let acumulado = 0;
  const meses = o.mensal.map(m => ({ ...m, acum: (acumulado += m.receita - m.gasto) }));
  return (
    <>
      <div className="barra-fin"><button className="sec" onClick={voltar}>← Todas as obras</button></div>

      <Card titulo={`Valeu a pena? ${o.obra}`}>
        <p className={`gr-veredito ${!o.receita ? 'muted' : o.resultado >= 0 ? 'pos' : 'neg'}`}>
          {!o.receita ? <>Ainda não há receita lançada no Sienge para esta obra no período (nenhuma nota ou medição a receber
            no centro de custo dela), então não dá para dizer se valeu a pena. Até agora ela <b>gastou {brl(o.gasto)}</b>.</>
            : o.resultado >= 0
              ? <>A obra <b>deu lucro de {brl(o.resultado)}</b>: recebeu {brl(o.receita)} e gastou {brl(o.gasto)} (margem de {pct1(o.margem)}).</>
              : <>A obra <b>gastou {brl(-o.resultado)} a mais do que trouxe</b>: gastou {brl(o.gasto)} e recebeu {brl(o.receita)} (margem de {pct1(o.margem)}).</>}
        </p>
        <Kpis>
          <Kpi titulo="Gastei" valor={brl(o.gasto)} sub={`${brl(o.pago)} pago · ${brl(o.aPagar)} a pagar`} />
          <Kpi titulo="Recebi / medi" valor={brl(o.receita)} sub={`${brl(o.recebido)} recebido · ${brl(o.aReceber)} a receber${o.vencido ? ` (${brl(o.vencido)} vencido)` : ''}`} />
          <Kpi titulo="Resultado" valor={o.receita ? <Sinal v={o.resultado} /> : '—'} sub={o.receita ? `margem ${pct1(o.margem)}` : 'sem receita para comparar'} />
          {o.contrato
            ? <Kpi titulo="Contrato com o cliente" valor={brl(o.contrato.valor)} sub={`${pct1(o.contrato.pct)} medido · ${brl(o.contrato.aMedir)} a medir`} />
            : <Kpi titulo="No caixa" valor={<Sinal v={o.caixa} />} sub="recebido − pago" />}
        </Kpis>
      </Card>

      <div className="cols">
        <Card titulo="Para onde foi o dinheiro">
          <Grafico linhas={o.categorias.length} porLinha={2.4}>
            <Bar
              data={{ labels: o.categorias.map(c => c.categoria), datasets: [{ label: 'Gasto', data: o.categorias.map(c => c.valor), backgroundColor: COR.principal }] }}
              options={{
                indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
                scales: { x: { ticks: { callback: (v: string | number) => brlCurto(Number(v)), maxTicksLimit: window.innerWidth < 640 ? 3 : 5 } }, y: { ticks: { callback: rotuloEixo } } },
              }}
            />
          </Grafico>
          <Tabela cartoes={false} linhas={o.categorias} colunas={[
            { t: 'Grupo', f: c => c.categoria },
            { t: 'Gasto', f: c => <b>{brl(c.valor)}</b> },
            { t: '% do gasto', f: c => pct1(c.pct) },
          ]} />
          <p className="muted">Agrupado pelo plano financeiro dos títulos no Sienge.</p>
        </Card>
        <Card titulo="Maiores despesas">
          <Tabela cartoes={false} linhas={o.maioresDespesas} colunas={[
            { t: 'Para quem', f: x => <>{x.credor}<small className="muted bloco">{x.categoria}</small></> },
            { t: 'Gasto', f: x => <b>{brl(x.valor)}</b> },
          ]} />
        </Card>
      </div>

      {meses.length > 0 && (
        <Card titulo="Mês a mês">
          <Grafico>
            <Bar
              data={{
                labels: meses.map(m => rotuloPeriodo(m.periodo)),
                datasets: [
                  { label: 'Gastei', data: meses.map(m => m.gasto), backgroundColor: COR.terciaria },
                  { label: 'Recebi / medi', data: meses.map(m => m.receita), backgroundColor: COR.bom },
                ],
              }}
              options={{ responsive: true, maintainAspectRatio: false, scales: { y: eixoBRL, x: { grid: { display: false } } } }}
            />
          </Grafico>
          <Tabela linhas={meses} colunas={[
            { t: 'Mês', f: m => rotuloPeriodo(m.periodo) },
            { t: 'Gastei', f: m => brl(m.gasto) },
            { t: 'Recebi / medi', f: m => (m.receita ? brl(m.receita) : '—') },
            { t: 'No mês', f: m => <Sinal v={m.receita - m.gasto} /> },
            { t: 'Acumulado', f: m => <b><Sinal v={m.acum} /></b> },
          ]} />
        </Card>
      )}

      <Conferencia itens={o.conferencia} />
    </>
  );
}

function Conferencia({ itens }: { itens: ConferenciaItem[] }) {
  if (!itens.length) return null;
  const ok = itens.filter(i => i.ok).length;
  return (
    <Card titulo={`Os números batem? ${ok} de ${itens.length} conferências ok`}>
      <p className="muted">Cada número é comparado com outra fonte do Sienge. ⚠️ não é erro do painel: mostra onde a obra precisa de atenção.</p>
      <ul className="gr-conf">
        {itens.map(i => (
          <li key={i.id} className={i.ok ? 'ok' : 'atencao'}>
            <span className="gr-conf-ico" aria-label={i.ok ? 'bate' : 'atenção'}>{i.ok ? '✅' : '⚠️'}</span>
            <div>
              <b>{i.titulo}</b>
              <div className="gr-conf-num">
                {i.rotuloA}: <b>{brl(i.a)}</b> · {i.rotuloB}: <b>{brl(i.b)}</b>
                {Math.abs(i.diferenca) >= 1 && <> · diferença {brl(Math.abs(i.diferenca))}</>}
              </div>
              <small className="muted">{i.explicacao}</small>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
