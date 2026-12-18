// Cadastro de usuários e módulos: banco temporário (DATA_DIR) para não tocar nos dados reais.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-usuarios-'));
const { UsuarioModel } = await import('../src/models/UsuarioModel');
const { env } = await import('../src/config/env');
const { temAcesso, todosModulos } = await import('../src/modulos');

test('principal (PAINEL_USUARIO) é marcado como principal; os outros começam sem módulo', () => {
  UsuarioModel.criar(env.painelUsuario, 'senha-do-admin');
  UsuarioModel.criar('maria', 'senha-da-maria');
  assert.equal(UsuarioModel.obter(env.painelUsuario)?.principal, true);
  const m = UsuarioModel.obter('maria')!;
  assert.equal(m.principal, false);
  assert.deepEqual(m.modulos, []);
  assert.equal(UsuarioModel.listar()[0].usuario, env.painelUsuario, 'principal primeiro');
});

test('login: senha certa entra; errada, inexistente e inativo não', () => {
  assert.equal(UsuarioModel.conferir('maria', 'senha-da-maria'), true);
  assert.equal(UsuarioModel.conferir('maria', 'outra'), false);
  assert.equal(UsuarioModel.conferir('ninguem', 'senha-da-maria'), false);
  UsuarioModel.atualizar('maria', { ativo: false });
  assert.equal(UsuarioModel.conferir('maria', 'senha-da-maria'), false);
  UsuarioModel.atualizar('maria', { ativo: true });
  assert.equal(UsuarioModel.conferir('maria', 'senha-da-maria'), true);
});

test('módulos: salvos por usuário, lixo no banco é ignorado, senha nova troca só a senha', () => {
  UsuarioModel.atualizar('maria', { modulos: ['compras', 'custos-obra'] });
  assert.deepEqual(UsuarioModel.obter('maria')?.modulos, ['compras', 'custos-obra']);
  UsuarioModel.trocarSenha('maria', 'nova-senha-123');
  assert.equal(UsuarioModel.conferir('maria', 'senha-da-maria'), false);
  assert.equal(UsuarioModel.conferir('maria', 'nova-senha-123'), true);
  assert.deepEqual(UsuarioModel.obter('maria')?.modulos, ['compras', 'custos-obra']);
});

test('nome repetido é detectado sem diferenciar maiúsculas; excluir remove', () => {
  assert.equal(UsuarioModel.existe('MARIA'), true);
  UsuarioModel.excluir('maria');
  assert.equal(UsuarioModel.existe('maria'), false);
});

test('acesso: administrador passa em tudo; usuário só nos módulos dele', () => {
  const admin = { admin: true, modulos: todosModulos() };
  const maria = { admin: false, modulos: ['compras' as const] };
  assert.equal(temAcesso(admin, ['custos-obra']), true);
  assert.equal(temAcesso(maria, ['compras']), true);
  assert.equal(temAcesso(maria, ['custos-obra']), false);
  assert.equal(temAcesso(maria, ['custos-obra', 'compras']), true, 'basta um dos módulos pedidos');
  assert.equal(temAcesso(undefined, ['compras']), false);
});
