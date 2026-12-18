import type { Request, Response } from 'express';
import { UsuarioModel } from '../models/UsuarioModel';
import { ehModulo, MODULOS, type ModuloId } from '../modulos';
import type { UsuarioEntrada, UsuariosResponse } from '../types';

const erro = (status: number, m: string) => Object.assign(new Error(m), { status });
const NOME = /^[a-z0-9._-]{3,40}$/;
const SENHA_MIN = 8;

const modulosDe = (v: unknown): ModuloId[] | undefined => {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || !v.every(ehModulo)) throw erro(400, 'Módulo inválido.');
  return [...new Set(v)];
};

const senhaDe = (v: unknown): string | undefined => {
  if (v === undefined || v === '') return undefined;
  if (typeof v !== 'string' || v.length < SENHA_MIN) throw erro(400, `A senha precisa ter ao menos ${SENHA_MIN} caracteres.`);
  return v;
};

/** Usuário da URL; o principal (PAINEL_USUARIO) não se altera nem se exclui por aqui. */
function alvo(req: Request) {
  const u = UsuarioModel.obter(String(req.params.usuario));
  if (!u) throw erro(404, 'Usuário não encontrado.');
  if (u.principal) throw erro(400, 'O administrador principal (definido no .env) não pode ser alterado nem excluído por aqui.');
  return u;
}

/** Cadastro de usuários e dos módulos de cada um. Só o administrador principal chega aqui (rotas com requireAdmin). */
export const UsuariosController = {
  /** GET /api/usuarios */
  listar(_req: Request, res: Response): void {
    const body: UsuariosResponse = { usuarios: UsuarioModel.listar(), modulos: MODULOS.map(m => ({ ...m })) };
    res.json(body);
  },

  /** POST /api/usuarios { usuario, senha, modulos } */
  criar(req: Request, res: Response): void {
    const { usuario, senha, modulos } = (req.body ?? {}) as UsuarioEntrada;
    if (typeof usuario !== 'string' || !NOME.test(usuario)) throw erro(400, 'Usuário: 3 a 40 caracteres, só letras minúsculas, números, ponto, hífen e sublinhado.');
    if (UsuarioModel.existe(usuario)) throw erro(409, 'Já existe um usuário com esse nome.');
    const s = senhaDe(senha);
    if (!s) throw erro(400, `Informe a senha (mínimo ${SENHA_MIN} caracteres).`);
    UsuarioModel.criar(usuario, s, modulosDe(modulos) ?? []);
    res.status(201).json(UsuarioModel.obter(usuario));
  },

  /** PUT /api/usuarios/:usuario { modulos?, ativo?, senha? } */
  atualizar(req: Request, res: Response): void {
    const u = alvo(req);
    const { modulos, ativo, senha } = (req.body ?? {}) as UsuarioEntrada;
    if (ativo !== undefined && typeof ativo !== 'boolean') throw erro(400, 'Situação inválida.');
    const m = modulosDe(modulos);
    const s = senhaDe(senha);
    UsuarioModel.atualizar(u.usuario, { modulos: m, ativo });
    if (s) UsuarioModel.trocarSenha(u.usuario, s);
    res.json(UsuarioModel.obter(u.usuario));
  },

  /** DELETE /api/usuarios/:usuario */
  excluir(req: Request, res: Response): void {
    UsuarioModel.excluir(alvo(req).usuario);
    res.json({ ok: true });
  },
};
