import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { UsuarioModel } from '../models/UsuarioModel';
import { temAcesso, todosModulos, type ModuloId, type Perfil } from '../modulos';
import { AuthService } from '../services/auth.service';

declare module 'express-serve-static-core' {
  interface Request { usuario?: string; perfil?: Perfil }
}

/** Sessão válida + usuário ainda cadastrado e ativo (o perfil vem do banco a cada requisição: mudança de acesso vale na hora). */
export const requireAuth: RequestHandler = (req, res, next) => {
  const s = AuthService.sessao(req.cookies?.sid);
  const u = s && UsuarioModel.obter(s.usuario);
  if (!u?.ativo) { res.status(401).json({ erro: 'Não autenticado' }); return; }
  req.usuario = u.usuario;
  req.perfil = { admin: u.principal, modulos: u.principal ? todosModulos() : u.modulos };
  next();
};

const negar = (res: Response, erro: string) => { res.status(403).json({ erro }); };

/** Só o administrador principal (use depois de requireAuth). */
export const requireAdmin: RequestHandler = (req, res, next) => {
  if (req.perfil?.admin) next(); else negar(res, 'Só o administrador pode fazer isso.');
};

/** Quem tem ao menos um dos módulos (use depois de requireAuth). */
export const requireModulo = (...ids: ModuloId[]): RequestHandler => (req, res, next) => {
  if (temAcesso(req.perfil, ids)) next(); else negar(res, 'Você não tem acesso a este módulo.');
};

/** Repassa erros de handlers async para o middleware de erro do Express. */
export const asyncHandler = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next: NextFunction) => { fn(req, res).catch(next); };

export const tratarErros = (err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction): void => {
  // erros de validação trazem status 4xx (ex.: parâmetro inválido); o resto é 500
  const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(err);
  res.status(status).json({ erro: err.message });
};
