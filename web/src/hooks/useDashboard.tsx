import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AvisoAoVivo, DashboardResponse } from '@server/types';
import { api, NaoAutenticado, type FiltrosUI } from '../api/client';

interface Estado {
  dados: DashboardResponse | null;
  carregando: boolean;
  erro: string | null;
  filtros: FiltrosUI;
  aplicar: (f: FiltrosUI) => void;
  atualizar: () => void;
  versao: number;          // muda a cada "↻ Sienge" (outras telas, como o financeiro, também forçam a busca)
  novidades: number;       // muda quando o Sienge avisa (webhook) que algo mudou: as telas releem sem forçar o Sienge
  aoVivo: boolean;         // canal de avisos do servidor conectado
  ultimoAviso: AvisoAoVivo | null;
}

const Ctx = createContext<Estado | null>(null);

// filtros ficam guardados na aba (sobrevivem ao F5; uma aba nova começa do padrão)
const CHAVE = 'painel.filtros';
function lerFiltros(): FiltrosUI {
  try {
    const j = JSON.parse(sessionStorage.getItem(CHAVE) ?? 'null') as Partial<FiltrosUI> | null;
    if (j && typeof j === 'object') return { from: String(j.from ?? ''), to: String(j.to ?? ''), obra: String(j.obra ?? '') };
  } catch { /* sem storage */ }
  return { from: '', to: '', obra: '' };
}

/** Controller do painel: guarda filtros, busca o dashboard e trata sessão expirada. */
export function DashboardProvider({ children }: { children: ReactNode }) {
  const nav = useNavigate();
  const [filtros, setFiltros] = useState<FiltrosUI>(lerFiltros);
  useEffect(() => {
    try { sessionStorage.setItem(CHAVE, JSON.stringify(filtros)); } catch { /* sem storage: só não lembra */ }
  }, [filtros]);
  const [dados, setDados] = useState<DashboardResponse | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);

  const carregar = useCallback(async (f: FiltrosUI, forcar = false, silencioso = false) => {
    if (!silencioso) setCarregando(true);
    setErro(null);
    try {
      setDados(await api.dashboard(f, forcar));
    } catch (e) {
      if (e instanceof NaoAutenticado) nav('/login', { replace: true });
      else setErro((e as Error).message);
    } finally {
      setCarregando(false);
    }
  }, [nav]);

  useEffect(() => { void carregar(filtros); }, [filtros, carregar]);

  // Avisos ao vivo: quando o Sienge manda um webhook, o servidor atualiza o banco local e avisa aqui.
  // As telas releem do servidor (que busca só o que mudou), sem tela de carregando e sem precisar do ↻ Sienge.
  const [novidades, setNovidades] = useState(0);
  const [aoVivo, setAoVivo] = useState(false);
  const [ultimoAviso, setUltimoAviso] = useState<AvisoAoVivo | null>(null);
  const filtrosAtuais = useRef(filtros);
  filtrosAtuais.current = filtros;
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/eventos');
    let espera: ReturnType<typeof setTimeout> | undefined;
    es.onopen = () => setAoVivo(true);
    es.onerror = () => setAoVivo(false); // reconecta sozinho; sessão expirada (401) encerra o canal
    es.addEventListener('dados', ev => {
      const aviso = JSON.parse((ev as MessageEvent<string>).data) as AvisoAoVivo;
      clearTimeout(espera); // junta avisos seguidos em uma releitura só
      espera = setTimeout(() => {
        setUltimoAviso(aviso);
        setNovidades(n => n + 1);
        void carregar(filtrosAtuais.current, false, true);
      }, 800);
    });
    return () => { clearTimeout(espera); es.close(); };
  }, [carregar]);

  return (
    <Ctx.Provider value={{
      dados, carregando, erro, filtros, versao, novidades, aoVivo, ultimoAviso, aplicar: setFiltros,
      atualizar: () => { setVersao(v => v + 1); void carregar(filtros, true); },
    }}>
      {children}
    </Ctx.Provider>
  );
}

export function useDashboard(): Estado {
  const c = useContext(Ctx);
  if (!c) throw new Error('useDashboard fora do DashboardProvider');
  return c;
}

/** Atalho para páginas: só renderiza quando há dados. */
export function useDados(): DashboardResponse | null {
  return useDashboard().dados;
}
