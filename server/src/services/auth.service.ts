// Sessões (cookie HttpOnly) guardadas no banco só pelo hash do id, e limite de tentativas de login por IP.
import crypto from 'node:crypto';
import { env } from '../config/env';
import { db } from '../models/db';

const hash = (sid: string) => crypto.createHash('sha256').update(sid).digest('hex');
const falhas = new Map<string, { n: number; ate: number }>();
const MAX_FALHAS = 5;
const BLOQUEIO_MS = 5 * 60 * 1000;

export const AuthService = {
  criarSessao(usuario: string): string {
    const sid = crypto.randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessoes WHERE exp < ?').run(Date.now()); // limpa as vencidas
    db.prepare('INSERT INTO sessoes (idHash, usuario, exp) VALUES (?,?,?)').run(hash(sid), usuario, Date.now() + env.sessaoMs);
    return sid;
  },

  sessao(sid?: string): { usuario: string } | null {
    if (!sid || typeof sid !== 'string') return null;
    const s = db.prepare('SELECT usuario, exp FROM sessoes WHERE idHash = ?').get(hash(sid)) as { usuario: string; exp: number } | undefined;
    return s && s.exp > Date.now() ? { usuario: s.usuario } : null;
  },

  encerrar(sid?: string): void {
    if (sid && typeof sid === 'string') db.prepare('DELETE FROM sessoes WHERE idHash = ?').run(hash(sid));
  },

  bloqueado(ip: string): boolean {
    const f = falhas.get(ip);
    return !!f && f.n >= MAX_FALHAS && f.ate > Date.now();
  },

  registrarFalha(ip: string): void {
    const f = falhas.get(ip);
    falhas.set(ip, { n: (f && f.ate > Date.now() ? f.n : 0) + 1, ate: Date.now() + BLOQUEIO_MS });
  },

  limparFalhas(ip: string): void {
    falhas.delete(ip);
  },
};
