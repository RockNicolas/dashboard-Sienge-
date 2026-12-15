// Cadastro do webhook no Sienge (API /hooks). Não há "atualizar": mudar URL ou eventos é apagar e criar de novo.
// Só roda quando o usuário pede no painel: cadastrar um hook é uma ação que muda o Sienge.
import crypto from 'node:crypto';
import { WebhookModel, type HookConfig } from '../models/WebhookModel';
import { ConfigService, type SiengeCfg } from './config.service';
import { QuotaService } from './quota.service';
import { EVENTOS_SIENGE, WEBHOOK_CAMINHO } from './webhook.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

const erro = (msg: string, status = 400) => Object.assign(new Error(msg), { status });

async function chamar(cfg: SiengeCfg, metodo: 'GET' | 'POST' | 'DELETE', caminho: string, corpo?: unknown): Promise<{ res: Response; json: Raw | null }> {
  QuotaService.garantir();
  const auth = 'Basic ' + Buffer.from(`${cfg.usuario}:${cfg.senha}`).toString('base64');
  const res = await fetch(cfg.baseUrl + caminho, {
    method: metodo,
    headers: { Authorization: auth, Accept: 'application/json', ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  }).catch(e => { QuotaService.registrar(null, true); throw e; });
  QuotaService.registrar(res, !res.ok);
  const texto = await res.text();
  let json: Raw | null = null;
  try { json = texto ? JSON.parse(texto) as Raw : null; } catch { /* resposta sem corpo JSON */ }
  if (!res.ok) throw erro(`Sienge ${res.status} em ${caminho}: ${texto.slice(0, 200)}`, 502);
  return { res, json };
}

/** URL que o Sienge vai chamar: o endereço público do painel (HTTPS) + o caminho do receptor. */
export function urlDoHook(urlPublica: string): string {
  let u: URL;
  try { u = new URL(urlPublica.trim()); } catch { throw erro('Informe o endereço público do painel, ex.: https://painel.suaempresa.com.br'); }
  if (u.protocol !== 'https:') throw erro('O Sienge só chama endereços HTTPS.');
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|::1)/i.test(u.hostname) || /^172\.(1[6-9]|2\d|3[01])\./.test(u.hostname))
    throw erro('Endereço local: o Sienge não consegue chamar. Use o endereço público do painel (ou um túnel HTTPS).');
  return new URL(WEBHOOK_CAMINHO, u.origin).toString();
}

const idDoHook = (j: Raw | null, res: Response): string =>
  String(j?.id ?? j?.hookId ?? j?.uuid ?? res.headers.get('location')?.split('/').pop() ?? '');

export const SiengeHooksService = {
  /** Cadastra o hook com um token novo (só o hash fica guardado aqui). Se já havia um, apaga o antigo antes. */
  async registrar(urlPublica: string, eventos?: string[]): Promise<HookConfig> {
    const cfg = ConfigService.efetiva();
    if (!ConfigService.completa(cfg) || ConfigService.mock()) throw erro('Conecte o painel ao Sienge antes (Configurações).');
    const url = urlDoHook(urlPublica);
    const lista = eventos?.length ? eventos : Object.keys(EVENTOS_SIENGE);
    const invalidos = lista.filter(e => !EVENTOS_SIENGE[e]);
    if (invalidos.length) throw erro(`Evento desconhecido: ${invalidos.join(', ')}`);

    const antigo = WebhookModel.config();
    if (antigo?.hookId) await this.remover().catch(() => { /* já não existe no Sienge */ });

    const token = crypto.randomBytes(32).toString('hex');
    const { res, json } = await chamar(cfg, 'POST', '/hooks', { url, token, events: lista });
    const novo: HookConfig = { hookId: idDoHook(json, res), url, eventos: lista, tokenHash: crypto.createHash('sha256').update(token).digest('hex') };
    WebhookModel.salvarConfig(novo);
    return novo;
  },

  /** Apaga o hook no Sienge e esquece o token: a partir daqui o receptor recusa tudo. */
  async remover(): Promise<void> {
    const atual = WebhookModel.config();
    if (!atual) return;
    if (atual.hookId) await chamar(ConfigService.efetiva(), 'DELETE', `/hooks/${encodeURIComponent(atual.hookId)}`);
    WebhookModel.limparConfig();
  },

  /** Hooks que o Sienge tem para este usuário de API (o token nunca é devolvido pelo Sienge). */
  async listar(): Promise<Raw[]> {
    const { json } = await chamar(ConfigService.efetiva(), 'GET', '/hooks');
    return (json?.results ?? (Array.isArray(json) ? json : [])) as Raw[];
  },
};
