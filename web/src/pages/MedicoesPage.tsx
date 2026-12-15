import { useEffect, useMemo, useRef, useState } from 'react';
import { Bar } from 'react-chartjs-2';
import type { MedicaoLinha, MedicoesResponse } from '@server/types';
import { api, NaoAutenticado } from '../api/client';
import { Card, Grafico, Kpi, Kpis, MostrarMais, Tabela } from '../components/ui';
import { useDashboard } from '../hooks/useDashboard';
import { brl, COR, dataBR, eixoBRL, num, rotuloPeriodo } from '../lib/format';

const PASSO = 20;
type Filtro = 'todas' | 'cliente' | 'fornecedor' | 'sem-nota';
const FILTROS: { id: Filtro; nome: string }[] = [
  { id: 'todas', nome: 'Todas' }, { id: 'cliente', nome: 'Ao cliente' },
  { id: 'fornecedor', nome: 'De fornecedores' }, { id: 'sem-nota', nome: 'Sem nota a receber' },
];
const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Medições de contratos do Suprimentos: o que a empresa mediu ao cliente (receita) e o que fornecedores mediram (custo). */
export default function MedicoesPage() {
  const { filtros, versao, novidades } = useDashboard();
  const [d, setD] = useState<MedicoesResponse | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [busca, setBusca] = useState('');
  const [ver, setVer] = useState(PASSO);
  const versaoVista = useRef(versao);

  useEffect(() => {
    const forcar = versao !== versaoVista.current; // "↻ Sienge" clicado
    versaoVista.current = versao;
    let vivo = true;
    setErro(null);
    api.medicoes(filtros.obra, forcar)
      .then(x => { if (vivo) setD(x); })
      .catch(e => { if (vivo) setErro(e instanceof NaoAutenticado ? 'Sessão expirada: entre novamente.' : (e as Error).message); });
    return () => { vivo = false; };
  }, [filtros.obra, versao, novidades]);

  const linhas = useMemo(() => {
    if (!d) return [];
    const q = semAcento(busca.trim());
    return d.medicoes.filter(m =>
      (filtro === 'todas' || (filtro === 'sem-nota' ? m.nota === 'sem nota' : m.lado === filtro))
      && (!q || semAcento(`${m.parte} ${m.obra} ${m.contratoNumero} ${m.objeto}`).includes(q)));
  }, [d, filtro, busca]);
  useEffect(() => setVer(PASSO), [filtro, busca, filtros.obra]);

  if (erro) return <div className="erro">Erro: {erro}</div>;
  if (!d) return <p className="muted">Carregando medições…</p>;
  if (!d.disponivel) return <p className="muted">Medições não estão disponíveis na demonstração: conecte o painel ao Sienge em Configurações.</p>;

  const { cliente: c, fornecedor: f } = d;
  const maisDeUmaObra = d.obras.length > 1;
  const atualizado = d.obras.map(o => o.atualizado).filter((x): x is string => !!x).sort().at(0);

  return (
    <>
      <p className="muted">
        Medições de contratos do Suprimentos do Sienge, de {maisDeUmaObra ? `${d.obras.length} obras` : d.obras[0]?.obra}.
        O valor é o "total a liberar" (o da nota); o líquido é depois das retenções.
        {atualizado && <> Atualizado em {new Date(atualizado).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.</>}
      </p>
      {d.aviso && <p className="aviso-sync">{d.aviso}</p>}

      <Kpis>
        <Kpi titulo="Medido ao cliente" valor={brl(c.bruto)} sub={`${num(c.medicoes)} medição(ões) · líquido ${brl(c.liquido)}`} />
        <Kpi titulo="Medido sem nota" valor={<span className={c.semNota ? 'neg' : 'pos'}>{brl(c.semNotaValor)}</span>}
          sub={c.semNota ? `${num(c.semNota)} medição(ões) sem nota a receber` : 'toda medição já virou nota'} />
        <Kpi titulo="Medido por fornecedores" valor={brl(f.bruto)} sub={`${num(f.medicoes)} medição(ões) · líquido ${brl(f.liquido)}`} />
        <Kpi titulo="Obras" valor={num(d.obras.length)} sub={maisDeUmaObra ? 'as escolhidas em Configurações' : 'filtro de obra'} />
      </Kpis>

      {d.mensal.length > 0 && (
        <Card titulo="Medido por mês">
          <Grafico>
            <Bar
              data={{
                labels: d.mensal.map(x => rotuloPeriodo(x.periodo)),
                datasets: [
                  { label: 'Ao cliente (receita)', data: d.mensal.map(x => x.cliente), backgroundColor: COR.principal },
                  { label: 'De fornecedores (custo)', data: d.mensal.map(x => x.fornecedor), backgroundColor: COR.terciaria },
                ],
              }}
              options={{ responsive: true, maintainAspectRatio: false, scales: { y: eixoBRL, x: { grid: { display: false } } } }}
            />
          </Grafico>
        </Card>
      )}

      <Card titulo="Medições">
        <div className="barra-fin">
          <div className="seg" role="group" aria-label="Mostrar">
            {FILTROS.map(x => <button key={x.id} className={filtro === x.id ? '' : 'sec'} onClick={() => setFiltro(x.id)}>{x.nome}</button>)}
          </div>
        </div>
        <div className="busca">
          <input type="search" value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar fornecedor, obra ou contrato…" aria-label="Buscar medição" />
        </div>
        {linhas.length ? (
          <>
            <Tabela linhas={linhas.slice(0, ver)} colunas={[
              { t: 'Data', f: m => dataBR(m.data) },
              { t: 'Contrato', f: (m: MedicaoLinha) => <>{m.parte}<small className="muted bloco">{m.contratoNumero} · nº {m.numero}{maisDeUmaObra ? ` · ${m.obra}` : ''}</small></> },
              { t: 'Tipo', f: m => (m.lado === 'cliente' ? 'ao cliente' : 'fornecedor') },
              { t: 'Vencimento', f: m => dataBR(m.vencimento), sec: true },
              { t: 'Total a liberar', f: m => <b>{brl(m.bruto)}</b> },
              { t: 'Líquido', f: m => brl(m.liquido), sec: true },
              { t: 'Situação', f: m => (m.finalizada ? 'finalizada' : m.autorizada ? 'autorizada' : 'aguardando') },
              { t: 'Nota a receber', f: m => (m.nota === 'sem nota' ? <span className="neg">sem nota</span> : m.nota === 'emitida' ? <span className="pos">emitida</span> : '—') },
            ]} />
            <MostrarMais visiveis={ver} total={linhas.length} passo={PASSO} onMais={() => setVer(n => n + PASSO)} />
          </>
        ) : <p className="muted">Nenhuma medição com esse filtro.</p>}
      </Card>
    </>
  );
}
