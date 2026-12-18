import crypto from 'node:crypto';
import { env } from '../config/env';
import { ehModulo, type ModuloId } from '../modulos';
import type { UsuarioPainel } from '../types';
import { db } from './db';

const hashSenha = (senha: string, salt = crypto.randomBytes(16).toString('hex')) =>
  `${salt}:${crypto.scryptSync(senha, salt, 64).toString('hex')}`;

interface Linha { usuario: string; criado: string; modulos: string; ativo: number }

const modulosDe = (json: string): ModuloId[] => {
  try { const l = JSON.parse(json); return Array.isArray(l) ? l.filter(ehModulo) : []; } catch { return []; }
};

const paraUsuario = (r: Linha): UsuarioPainel => ({
  usuario: r.usuario, criado: r.criado, ativo: r.ativo !== 0,
  principal: r.usuario === env.painelUsuario, modulos: modulosDe(r.modulos),
});

const COLUNAS = 'usuario, criado, modulos, ativo';

export const UsuarioModel = {
  criar(usuario: string, senha: string, modulos: ModuloId[] = []): void {
    db.prepare('INSERT INTO usuarios (usuario, hash, criado, modulos) VALUES (?,?,?,?)')
      .run(usuario, hashSenha(senha), new Date().toISOString(), JSON.stringify(modulos));
  },

  /** Só entra quem existe, está ativo e acertou a senha. */
  conferir(usuario: unknown, senha: unknown): boolean {
    const u = db.prepare('SELECT hash, ativo FROM usuarios WHERE usuario = ?').get(String(usuario)) as { hash: string; ativo: number } | undefined;
    const [salt, h] = (u?.hash ?? 'x:x').split(':');
    const calc = crypto.scryptSync(String(senha), salt, 64);
    const esperado = Buffer.from(h, 'hex');
    return !!u && u.ativo !== 0 && esperado.length === calc.length && crypto.timingSafeEqual(esperado, calc);
  },

  /** Nome já usado (sem diferenciar maiúsculas, para não ter "Maria" e "maria"). */
  existe(usuario: string): boolean {
    return !!db.prepare('SELECT 1 FROM usuarios WHERE lower(usuario) = lower(?)').get(usuario);
  },

  obter(usuario: string): UsuarioPainel | null {
    const r = db.prepare(`SELECT ${COLUNAS} FROM usuarios WHERE usuario = ?`).get(usuario) as Linha | undefined;
    return r ? paraUsuario(r) : null;
  },

  /** O administrador principal primeiro, depois por nome. */
  listar(): UsuarioPainel[] {
    const l = (db.prepare(`SELECT ${COLUNAS} FROM usuarios`).all() as unknown as Linha[]).map(paraUsuario);
    return l.sort((a, b) => Number(b.principal) - Number(a.principal) || a.usuario.localeCompare(b.usuario, 'pt-BR'));
  },

  atualizar(usuario: string, d: { modulos?: ModuloId[]; ativo?: boolean }): void {
    if (d.modulos) db.prepare('UPDATE usuarios SET modulos = ? WHERE usuario = ?').run(JSON.stringify(d.modulos), usuario);
    if (d.ativo != null) db.prepare('UPDATE usuarios SET ativo = ? WHERE usuario = ?').run(d.ativo ? 1 : 0, usuario);
  },

  trocarSenha(usuario: string, senha: string): void {
    db.prepare('UPDATE usuarios SET hash = ? WHERE usuario = ?').run(hashSenha(senha), usuario);
  },

  excluir(usuario: string): void {
    db.prepare('DELETE FROM usuarios WHERE usuario = ?').run(usuario);
  },
};
