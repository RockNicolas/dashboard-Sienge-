import { Chart } from 'chart.js';
import { COR, PALETA } from './format';

export type Tema = 'auto' | 'light' | 'dark';

// Paleta de categorias (ordem fixa, passos próprios para claro/escuro): vermelho do Sienge, sem as cores de status
const CLARO = ['#c50038', '#92002b', '#e15a78', '#7a1028', '#f08aa0', '#a31840', '#ffd0da', '#5c1020'];
const ESCURO = ['#ff8aa3', '#e15a78', '#ffc2d0', '#c50038', '#f08aa0', '#92002b', '#ffd6df', '#d24a68'];
// cores com significado nos gráficos (mesmas dos selos dos cards)
const COR_CLARO = { principal: '#c50038', secundaria: '#92002b', terciaria: '#e15a78', referencia: '#f8d5dc', neutro: '#6b6b6b', neutroMedio: '#9a9a9a', neutroClaro: '#e4e4e4', bom: '#16a34a', melhorar: '#eab308', atencao: '#ea580c', ruim: '#c84545' };
const COR_ESCURO = { principal: '#ff8aa3', secundaria: '#e15a78', terciaria: '#ffc2d0', referencia: '#3a1820', neutro: '#a7adbe', neutroMedio: '#6e768c', neutroClaro: '#3a4158', bom: '#3ecf9a', melhorar: '#facc15', atencao: '#fb923c', ruim: '#ff7b76' };

export function lerTema(): Tema {
  try {
    const t = localStorage.getItem('tema');
    if (t === 'light' || t === 'dark') return t;
  } catch { /* sem storage */ }
  return 'auto';
}

export const escuro = (t: Tema) => t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);

/** Aplica o tema no DOM, na paleta e nos defaults do Chart.js. */
export function aplicarTema(t: Tema): void {
  const root = document.documentElement;
  if (t === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t);
  try { localStorage.setItem('tema', t); } catch { /* sem storage */ }

  const dark = escuro(t);
  PALETA.splice(0, PALETA.length, ...(dark ? ESCURO : CLARO));
  Object.assign(COR, dark ? COR_ESCURO : COR_CLARO);

  const css = getComputedStyle(root);
  const txt = css.getPropertyValue('--muted').trim();
  const grade = css.getPropertyValue('--line').trim();
  const d = Chart.defaults;
  d.font.family = 'Inter, system-ui, Segoe UI, sans-serif';
  ajustarFonte();
  d.color = txt;
  d.borderColor = grade;
  d.elements.bar.borderRadius = 4;
  d.elements.bar.borderSkipped = false;
  d.elements.line.borderWidth = 2;
  d.elements.point.radius = 0;
  d.elements.point.hoverRadius = 4;
  d.elements.arc.borderColor = css.getPropertyValue('--surface').trim();
  d.elements.arc.borderWidth = 2;
  d.plugins.legend.position = 'top';
  d.plugins.legend.align = 'end';
  d.plugins.legend.labels.usePointStyle = true;
  d.plugins.legend.labels.boxWidth = 8;
  d.plugins.tooltip.padding = 10;
  d.plugins.tooltip.cornerRadius = 8;
  d.interaction.mode = 'index';
  d.interaction.intersect = false;
}

/** Fonte dos gráficos acompanha o tamanho-base fluido da página. */
export function ajustarFonte(): void {
  Chart.defaults.font.size = Math.round(parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.78);
}
