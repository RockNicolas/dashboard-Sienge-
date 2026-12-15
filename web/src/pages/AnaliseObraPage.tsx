import { useEffect, useState } from 'react';
import { Bar } from 'react-chartjs-2';
import { Link, useSearchParams } from 'react-router-dom';
import type { AnaliseObraResponse, DetalheObra, DiferencaObras, MaterialDiferenca, MedidoCusto, ObraResumo } from '@server/types';
import { api, NaoAutenticado } from '../api/client';
import ContratosObra from '../components/ContratosObra';
import FornecedorDetalhe from '../components/FornecedorDetalhe';
import Modal from '../components/Modal';
import { Card, CodInsumo, Grafico, Kpi, Kpis, MostrarMais, NomeLink, Tabela } from '../components/ui';
import { useDashboard } from '../hooks/useDashboard';
import { useDetalheNaUrl } from '../hooks/useDetalheNaUrl';
import { brl, brlCurto, brlPreco, COR, dataBR, eixoBRL, meses, num, pct, porMes, rotuloEixo, rotuloPeriodo } from '../lib/format';

const PASSO = 15;
const N_GRAFICO = 10;
/** "+R$ 1.200" / "−R$ 300"; gastar mais sai em vermelho, menos em verde. */
const Dif = ({ v }: { v: number }) => (Math.abs(v) < 0.5 ? <>—</>
  : <span className={v > 0 ? 'neg' : 'pos'}>{v > 0 ? '+' : '−'}{brl(Math.abs(v))}</span>);

const barrasDeitadas = {
  indexAxis: 'y', responsive: true, maintainAspectRatio: false,
  scales: { x: { ticks: { callback: (v: string | number) => brlCurto(Number(v)), maxTicksLimit: 5 } }, y: { ticks: { callback: rotuloEixo } } },
} as const;

/** Medido − custo: sobra em verde, falta em vermelho. */
const Saldo = ({ v }: { v: number }) => <b className={v < 0 ? 'neg' : 'pos'}>{v < 0 ? '−' : '+'}{brl(Math.abs(v))}</b>;

const SITUACAO = { quitada: 'recebida', vencida: 'vencida', aberta: 'a vencer' };

/** A obra dá lucro? Medição faturada ao cliente × custo, os dois no mês em que o serviço foi feito. */
function MedidoECusto({ obra, m }: { obra: string; m: MedidoCusto }) {
  const [verNotas, setVerNotas] = useState(PASSO);
  let acumulado = 0;
  const linhas = m.meses.map(x => ({ ...x, acumulado: (acumulado += x.medido - x.custo) }));
  const semMedicao = [...m.meses].reverse();
  const depois = semMedicao.slice(0, semMedicao.findIndex(x => x.medido > 0)).reduce((s, x) => s + x.custo, 0);
  return (
    <Card titulo={`Medido × custo: ${obra}`}>
      <p className="muted">
        Medido são as notas ao cliente com origem "Medições"; custo é o contas a pagar. Os dois pela competência
        (mês do serviço), não pelo vencimento.
      </p>
      <Kpis>
        <Kpi titulo="Medido" valor={brl(m.medido)} sub={`${num(m.medicoes.length)} nota(s) ao cliente`} />
        <Kpi titulo="Custo" valor={brl(m.custo)} sub="material, mão de obra, serviços…" />
        <Kpi titulo="Medido − custo" valor={<Saldo v={m.medido - m.custo} />} sub={m.impostos ? `sem descontar ${brl(m.impostos)} de impostos retidos` : 'no período'} />
        <Kpi titulo="Recebido do cliente" valor={brl(m.recebido)} sub={`${brl(m.vencido)} vencido e não recebido`} />
      </Kpis>
      {depois > 0 && m.medido > 0 && (
        <p className="aviso-sync">Há {brl(depois)} de custo depois da última medição: serviço feito e ainda não medido aparece só como custo.</p>
      )}
      {linhas.length > 0 && (
        <>
          <Grafico>
            <Bar
              data={{
                labels: linhas.map(x => rotuloPeriodo(x.periodo)),
                datasets: [
                  { label: 'Medido', data: linhas.map(x => x.medido), backgroundColor: COR.principal },
                  { label: 'Custo', data: linhas.map(x => x.custo), backgroundColor: COR.terciaria },
                ],
              }}
              options={{ responsive: true, maintainAspectRatio: false, scales: { y: eixoBRL, x: { grid: { display: false } } } }}
            />
          </Grafico>
          <Tabela linhas={linhas} colunas={[
            { t: 'Mês', f: x => rotuloPeriodo(x.periodo) },
            { t: 'Medido', f: x => (x.medido ? brl(x.medido) : '—') },
            { t: 'Custo', f: x => brl(x.custo) },
            { t: 'No mês', f: x => <Saldo v={x.medido - x.custo} /> },
            { t: 'Acumulado', f: x => <Saldo v={x.acumulado} /> },
          ]} />
        </>
      )}
      <h3 className="sub-card">Medições faturadas</h3>
      {m.medicoes.length ? (
        <Tabela linhas={m.medicoes.slice(0, verNotas)} colunas={[
          { t: 'Nota', f: x => <>{x.documento}<small className="muted bloco">{x.cliente}</small></> },
          { t: 'Competência', f: x => dataBR(x.competencia) },
          { t: 'Vencimento', f: x => dataBR(x.vencimento) },
          { t: 'Valor', f: x => <b>{brl(x.valor)}</b> },
          { t: 'Impostos retidos', f: x => brl(x.impostos), sec: true },
          { t: 'Situação', f: x => <span className={x.situacao === 'vencida' ? 'neg' : x.situacao === 'quitada' ? 'pos' : ''}>{SITUACAO[x.situacao]}</span> },
        ]} />
      ) : <p className="muted">Nenhuma medição faturada no período.</p>}
      <MostrarMais visiveis={verNotas} total={m.medicoes.length} passo={PASSO} onMais={() => setVerNotas(n => n + PASSO)} />
    </Card>
  );
}

/** Sem obra escolhida: quanto foi gasto em cada uma; clicar abre a análise. */
function TodasAsObras({ obras, semObra, escolher }: { obras: ObraResumo[]; semObra: number; escolher: (id: string) => void }) {
  if (!obras.length) return <p className="muted">Nenhuma obra com gastos no período.</p>;
  const grafico = obras.slice(0, N_GRAFICO);
  const comFin = obras.some(o => o.despesas != null);
  const comMed = obras.some(o => o.medido);
  return (
    <>
      <p className="muted">Escolha uma obra (na tabela ou no filtro "Obra" acima) para ver fornecedores, materiais e comparar com outra.</p>
      <Card titulo={`Quanto foi gasto em cada obra${obras.length > N_GRAFICO ? ` (as ${N_GRAFICO} maiores de ${obras.length})` : ''}`}>
        <Grafico linhas={grafico.length} porLinha={comFin ? 3 : 2}>
          <Bar
            data={{
              labels: grafico.map(o => o.obra),
              datasets: [
                { label: 'Comprado (pedidos)', data: grafico.map(o => o.comprado), backgroundColor: COR.principal },
                ...(comFin ? [{ label: 'Despesas (contas a pagar)', data: grafico.map(o => o.despesas ?? 0), backgroundColor: COR.terciaria }] : []),
              ],
            }}
            options={barrasDeitadas}
          />
        </Grafico>
      </Card>
      <Card titulo="Obras">
        <Tabela linhas={obras} aoClicar={o => escolher(o.obraId)} tituloLinha={o => `Analisar ${o.obra}`} colunas={[
          { t: 'Obra', f: o => <span className="link">{o.obra}</span> },
          { t: 'Comprado', f: o => <b>{brl(o.comprado)}</b> },
          ...(comFin ? [{ t: 'Despesas', f: (o: ObraResumo) => brl(o.despesas) }] : []),
          ...(comMed ? [
            { t: 'Medido', f: (o: ObraResumo) => (o.medido ? brl(o.medido) : '—') },
            { t: 'Medido − custo', f: (o: ObraResumo) => (o.medido == null ? '—' : <Saldo v={o.medido - (o.custo ?? 0)} />) },
          ] : []),
          { t: 'Pedidos', f: o => o.pedidos },
          { t: 'Fornecedores', f: o => o.fornecedores, sec: true },
          { t: 'Materiais', f: o => o.materiais, sec: true },
          { t: 'Maior fornecedor', f: o => o.maiorFornecedor || '—' },
        ]} />
        {semObra > 0 && <p className="muted">Fora desta lista: {brl(semObra)} em pedidos sem obra informada no Sienge.</p>}
      </Card>
    </>
  );
}

/** Frases que explicam a diferença, do motivo que mais pesa para o que menos pesa. */
function motivos(d: DiferencaObras, a: string, b: string) {
  return [
    { v: d.quantidade, t: `${a} comprou ${d.quantidade > 0 ? 'mais' : 'menos'} quantidade dos materiais que as duas usam` },
    { v: d.preco, t: `${a} pagou ${d.preco > 0 ? 'mais caro' : 'mais barato'} nos materiais que as duas compraram` },
    { v: d.soA, t: `materiais que só ${a} comprou` },
    { v: d.soB, t: `materiais que só ${b} comprou` },
  ].filter(m => Math.abs(m.v) >= 0.5).sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
}

const explicacao = (m: MaterialDiferenca, a: string, b: string) => {
  if (!m.valorB) return `só ${a} comprou`;
  if (!m.valorA) return `só ${b} comprou`;
  return Math.abs(m.efeitoPreco) > Math.abs(m.efeitoQtd) ? 'principalmente preço' : 'principalmente quantidade';
};

/** O "gastei mais" das contas a pagar (mão de obra, serviços…), que pode apontar para o lado oposto das compras. */
function PorQueDespesas({ a, b, d }: { a: DetalheObra; b: DetalheObra; d: DiferencaObras }) {
  if (!a.financeiro || !b.financeiro) return null;
  const dif = a.financeiro.despesas - b.financeiro.despesas;
  if (Math.abs(dif) < 0.5) return null;
  const pesaram = d.planos.filter(p => Math.sign(p.diferenca) === Math.sign(dif) && Math.abs(p.diferenca) >= 0.5).slice(0, 3);
  return (
    <>
      <h3 className="sub-card">
        Nas despesas totais (contas a pagar), {a.obra} gastou {brl(Math.abs(dif))} a {dif > 0 ? 'mais' : 'menos'}
      </h3>
      {pesaram.length > 0 && (
        <>
          <p className="muted">O que mais pesou, por plano financeiro:</p>
          <ul>{pesaram.map(p => <li key={p.plano}><b><Dif v={p.diferenca} /></b> — {p.plano}</li>)}</ul>
        </>
      )}
    </>
  );
}

function PorQue({ a, b, d }: { a: DetalheObra; b: DetalheObra; d: DiferencaObras }) {
  const [visiveis, setVisiveis] = useState(PASSO);
  const igual = Math.abs(d.total) < 0.5;
  return (
    <>
      <Card titulo={igual ? `${a.obra} e ${b.obra} compraram o mesmo valor`
        : `Por que ${a.obra} comprou ${brl(Math.abs(d.total))} a ${d.total > 0 ? 'mais' : 'menos'} que ${b.obra}`}>
        <ul>{motivos(d, a.obra, b.obra).map(m => <li key={m.t}><b><Dif v={m.v} /></b> — {m.t}</li>)}</ul>
        <p className="muted">
          Os valores acima somam a diferença. Vale lembrar que obras de tamanho ou fase diferentes compram volumes diferentes:
          o painel não tem a área nem o estágio de cada uma.
        </p>
        <PorQueDespesas a={a} b={b} d={d} />
        <Tabela cartoes={false} linhas={[
          { t: 'Comprado (pedidos)', a: a.comprado, b: b.comprado },
          ...(a.financeiro && b.financeiro ? [
            { t: 'Despesas (contas a pagar)', a: a.financeiro.despesas, b: b.financeiro.despesas },
            { t: 'Já pago', a: a.financeiro.pago, b: b.financeiro.pago },
            { t: 'Previsto, ainda sem nota', a: a.financeiro.previsto, b: b.financeiro.previsto },
          ] : []),
          ...(a.medicao && b.medicao ? [
            { t: 'Medido (competência)', a: a.medicao.medido, b: b.medicao.medido },
            { t: 'Custo (competência)', a: a.medicao.custo, b: b.medicao.custo },
            { t: 'Medido − custo', a: a.medicao.medido - a.medicao.custo, b: b.medicao.medido - b.medicao.custo },
          ] : []),
          { t: 'Ticket médio por pedido', a: a.ticketMedio, b: b.ticketMedio },
        ]} colunas={[
          { t: 'Indicador', f: x => x.t },
          { t: a.obra, f: x => <b>{brl(x.a)}</b> },
          { t: b.obra, f: x => brl(x.b) },
          { t: 'Diferença', f: x => <Dif v={x.a - x.b} /> },
        ]} />
      </Card>

      <Card titulo="Materiais que mais explicam a diferença">
        <Tabela linhas={d.materiais.slice(0, visiveis)} colunas={[
          { t: 'Material', f: m => <><CodInsumo id={m.insumoId} />{m.insumo}<small className="muted bloco">{explicacao(m, a.obra, b.obra)}</small></> },
          { t: a.obra, f: m => (m.valorA ? <>{brl(m.valorA)}<small className="muted bloco">{num(m.qtdA)} {m.un} × {brlPreco(m.precoA)}</small></> : '—') },
          { t: b.obra, f: m => (m.valorB ? <>{brl(m.valorB)}<small className="muted bloco">{num(m.qtdB)} {m.un} × {brlPreco(m.precoB)}</small></> : '—') },
          { t: 'Diferença', f: m => <b><Dif v={m.diferenca} /></b> },
          { t: 'Pelo preço', f: m => <Dif v={m.efeitoPreco} />, sec: true },
          { t: 'Pela quantidade', f: m => <Dif v={m.efeitoQtd} />, sec: true },
        ]} />
        <MostrarMais visiveis={visiveis} total={d.materiais.length} passo={PASSO} onMais={() => setVisiveis(n => n + PASSO)} />
      </Card>

      <div className="cols">
        <Card titulo="Fornecedores: onde está a diferença">
          <Tabela linhas={d.fornecedores.slice(0, N_GRAFICO)} colunas={[
            { t: 'Fornecedor', f: f => f.nome },
            { t: a.obra, f: f => brl(f.valorA) },
            { t: b.obra, f: f => brl(f.valorB) },
            { t: 'Diferença', f: f => <b><Dif v={f.diferenca} /></b> },
          ]} />
        </Card>
        {d.planos.length > 0 && (
          <Card titulo="Todas as despesas, por plano financeiro">
            <Tabela linhas={d.planos.slice(0, N_GRAFICO)} colunas={[
              { t: 'Plano financeiro', f: p => p.plano },
              { t: a.obra, f: p => brl(p.valorA) },
              { t: b.obra, f: p => brl(p.valorB) },
              { t: 'Diferença', f: p => <b><Dif v={p.diferenca} /></b> },
            ]} />
          </Card>
        )}
      </div>
    </>
  );
}

/** Tudo que a obra comprou de um fornecedor. O painel já está filtrado nesta obra, então é o mesmo detalhe da tela Fornecedores. */
function ComprasDoFornecedor({ a, ids }: { a: DetalheObra; ids: string[] }) {
  const { dados, carregando } = useDashboard();
  const f = dados?.fornecedores.find(x => x.ids.some(id => ids.includes(id)));
  if (!dados || !f || carregando) return <p className="muted">Carregando compras…</p>;
  return (
    <FornecedorDetalhe key={f.fornecedorId} f={f} historico={dados.historico} cortado={dados.comprasTotal > dados.compras.length}
      compras={dados.compras.filter(c => c.obraId === a.obraId && ids.includes(c.fornecedorId))} />
  );
}

function Obra({ a, b, dif }: { a: DetalheObra; b: DetalheObra | null; dif: DiferencaObras | null }) {
  const [verForn, setVerForn] = useState(PASSO);
  const [verMat, setVerMat] = useState(PASSO);
  // fornecedor aberto na modal fica no endereço (?fornecedor=id), como na tela Fornecedores
  const { id: aberto, abrir, fechar } = useDetalheNaUrl('fornecedor');
  const fornecedor = aberto ? a.rankingFornecedores.find(x => x.id === aberto) : undefined;
  const f = a.financeiro;
  const top = a.rankingFornecedores.slice(0, N_GRAFICO);
  const ms = meses(a.mensal, b?.mensal ?? []);
  return (
    <>
      <Kpis>
        <Kpi titulo="Comprado" valor={brl(a.comprado)} sub={`pedidos de compra · ${pct(a.participacao)} de todas as obras`} />
        <Kpi titulo="Despesas" valor={f ? brl(f.despesas) : '—'} sub={!f ? 'financeiro não sincronizado' : f.previsto ? `contas a pagar · fora ${brl(f.previsto)} em previsões` : 'contas a pagar: material, serviços, mão de obra…'} />
        <Kpi titulo="Já pago" valor={f ? brl(f.pago) : '—'} sub={f ? `${brl(f.aberto)} em aberto · ${brl(f.vencido)} vencido` : '—'} />
        <Kpi titulo="Pedidos" valor={num(a.pedidos)} sub={`ticket médio ${brl(a.ticketMedio)}`} />
        <Kpi titulo="Maior fornecedor" valor={top[0] ? pct(top[0].participacao) : '—'} sub={top[0]?.nome ?? 'sem compras'} />
        <Kpi titulo="Materiais" valor={num(a.materiais)} sub={`de ${num(a.fornecedores)} fornecedores`} />
      </Kpis>

      {a.medicao && <MedidoECusto obra={a.obra} m={a.medicao} />}
      {b && b.medicao && <MedidoECusto obra={b.obra} m={b.medicao} />}

      <ContratosObra obraId={a.obraId} obra={a.obra} />
      {b && <ContratosObra obraId={b.obraId} obra={b.obra} />}

      {b && dif && <PorQue key={`${a.obraId}-${b.obraId}`} a={a} b={b} d={dif} />}

      <div className="cols">
        <Card titulo={`Top fornecedores de ${a.obra}`}>
          {top.length ? (
            <Grafico linhas={top.length}>
              <Bar
                data={{ labels: top.map(x => x.nome), datasets: [{ label: 'Comprado', data: top.map(x => x.valor), backgroundColor: COR.principal }] }}
                options={{
                  ...barrasDeitadas,
                  plugins: { legend: { display: false }, tooltip: { callbacks: { footer: () => 'Clique para ver as compras' } } },
                  onClick: (_, els) => { if (els[0]) abrir(top[els[0].index].id); },
                  onHover: (e, els) => { (e.native!.target as HTMLElement).style.cursor = els.length ? 'pointer' : 'default'; },
                }}
              />
            </Grafico>
          ) : <p className="muted">Sem compras no período.</p>}
        </Card>
        <Card titulo="Compras por mês">
          {ms.length ? (
            <Grafico>
              <Bar
                data={{
                  labels: ms.map(rotuloPeriodo),
                  datasets: [
                    { label: a.obra, data: porMes(a.mensal, ms), backgroundColor: COR.principal },
                    ...(b ? [{ label: b.obra, data: porMes(b.mensal, ms), backgroundColor: COR.terciaria }] : []),
                  ],
                }}
                options={{ responsive: true, maintainAspectRatio: false, scales: { y: eixoBRL, x: { grid: { display: false } } } }}
              />
            </Grafico>
          ) : <p className="muted">Sem compras no período.</p>}
        </Card>
      </div>

      {a.rankingFornecedores.length > 0 && (
        <Card titulo="Fornecedores desta obra">
          <p className="muted">Clique em um fornecedor para ver tudo que esta obra comprou dele.</p>
          <Tabela linhas={a.rankingFornecedores.slice(0, verForn)} aoClicar={x => abrir(x.id)} tituloLinha={x => `Ver compras de ${x.nome}`} colunas={[
            { t: 'Fornecedor', f: x => <><NomeLink>{x.nome}</NomeLink><small className="muted bloco">{x.principais.join(' · ')}</small></> },
            { t: 'Comprado', f: x => <b>{brl(x.valor)}</b> },
            { t: '% da obra', f: x => pct(x.participacao) },
            { t: 'Pedidos', f: x => x.pedidos },
            { t: 'Com atraso', f: x => x.atrasados || '—', sec: true },
          ]} />
          <MostrarMais visiveis={verForn} total={a.rankingFornecedores.length} passo={PASSO} onMais={() => setVerForn(n => n + PASSO)} />
        </Card>
      )}

      {a.rankingMateriais.length > 0 && (
        <Card titulo="Onde o dinheiro foi: materiais desta obra">
          <p className="muted">"Outras obras" é o preço médio do mesmo material nas demais obras no período.</p>
          <Tabela linhas={a.rankingMateriais.slice(0, verMat)} colunas={[
            { t: 'Material', f: m => <><CodInsumo id={m.insumoId} />{m.insumo}</> },
            { t: 'Quantidade', f: m => `${num(m.qtd)} ${m.un}`, sec: true },
            { t: 'Comprado', f: m => <b>{brl(m.valor)}</b> },
            { t: '% da obra', f: m => pct(m.participacao), sec: true },
            { t: 'Preço nesta obra', f: m => (m.preco == null ? '—' : brlPreco(m.preco)) },
            { t: 'Outras obras', f: m => (m.precoOutras == null ? '—' : brlPreco(m.precoOutras)) },
            { t: 'Pago a mais / a menos', f: m => (m.acimaDasOutras == null ? '—' : <Dif v={m.acimaDasOutras} />) },
          ]} />
          <MostrarMais visiveis={verMat} total={a.rankingMateriais.length} passo={PASSO} onMais={() => setVerMat(n => n + PASSO)} />
        </Card>
      )}

      <Card titulo="Orçamento da obra (acumulado desde o início)">
        {a.orcamento ? (
          <Tabela cartoes={false} linhas={[a.orcamento]} colunas={[
            { t: 'Orçado', f: o => (o.orcado ? brl(o.orcado) : 'sem orçamento') },
            { t: 'Realizado', f: o => brl(o.atendido) },
            { t: 'Comprometido', f: o => brl(o.pendente) },
            { t: 'Saldo', f: o => (o.orcado ? <span className={o.saldo < 0 ? 'neg' : 'pos'}>{brl(o.saldo)}</span> : '—') },
          ]} />
        ) : <p className="muted">Os Insumos da Obra ainda não foram buscados para esta obra.</p>}
        <p className="muted"><Link to="/custos-obra">Ver orçado × realizado por serviço e insumo em Custos por obra</Link></p>
      </Card>

      <Modal aberto={!!fornecedor} fechar={fechar} titulo={fornecedor?.nome ?? ''}
        subtitulo={fornecedor && `Compras da obra ${a.obra} no período · ${brl(fornecedor.valor)} · ${pct(fornecedor.participacao)} da obra`}>
        {fornecedor && <ComprasDoFornecedor a={a} ids={fornecedor.ids} />}
      </Modal>
    </>
  );
}

/** Análise de uma obra: quanto gastou, com quem, em quê, e por que gastou mais ou menos que outra. */
export default function AnaliseObraPage() {
  const { filtros, aplicar, dados } = useDashboard();
  const [params, setParams] = useSearchParams();
  const comparar = params.get('comparar') ?? '';
  const [r, setR] = useState<AnaliseObraResponse | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  // refaz quando o filtro muda ou o painel traz dados novos do Sienge (↻)
  useEffect(() => {
    let atual = true;
    setErro(null);
    api.analiseObra(filtros, comparar)
      .then(x => { if (atual) setR(x); })
      .catch(e => { if (atual) setErro(e instanceof NaoAutenticado ? 'Sessão expirada: entre novamente.' : (e as Error).message); });
    return () => { atual = false; };
  }, [filtros, comparar, dados?.atualizado]);

  if (erro) return <div className="erro">Erro: {erro}</div>;
  if (!r) return <p className="muted">Carregando análise das obras…</p>;

  const escolher = (obra: string) => aplicar({ ...filtros, obra });
  const comparaCom = (id: string) => setParams(id ? { comparar: id } : {}, { replace: true });
  // enquanto a resposta do novo filtro não chega, não mostra a obra anterior
  const atualizado = (r.obra?.obraId ?? '') === filtros.obra;

  return (
    <>
      {r.aviso && !dados?.aviso && <div className="aviso-sync">{r.aviso}</div>}
      <p className="muted">Período: {dataBR(r.de)} a {dataBR(r.ate)}</p>
      {!atualizado ? <p className="muted">Carregando…</p> : r.obra ? (
        <>
          <div className="barra-fin">
            <button className="sec" onClick={() => escolher('')}>← Todas as obras</button>
            <label className="check">Comparar {r.obra.obra} com
              <select value={r.comparada?.obraId ?? ''} onChange={e => comparaCom(e.target.value)}>
                <option value="">— escolha outra obra —</option>
                {r.obras.filter(o => o.obraId !== r.obra!.obraId).map(o => <option key={o.obraId} value={o.obraId}>{o.obra} ({brl(o.comprado)})</option>)}
              </select>
            </label>
          </div>
          <Obra key={r.obra.obraId} a={r.obra} b={r.comparada} dif={r.diferenca} />
        </>
      ) : <TodasAsObras obras={r.obras} semObra={r.semObra} escolher={escolher} />}
    </>
  );
}
