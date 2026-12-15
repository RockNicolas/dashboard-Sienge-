import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// banco temporário: o teste nunca toca em data/painel.db
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-auth-'));
const { AuthService } = await import('../src/services/auth.service');
const { db } = await import('../src/models/db');

test('sessão fica no banco só pelo hash do id e sobrevive enquanto não vence', () => {
  const sid = AuthService.criarSessao('maria');
  assert.deepEqual(AuthService.sessao(sid), { usuario: 'maria' });
  const guardado = db.prepare('SELECT idHash FROM sessoes').all() as { idHash: string }[];
  assert.equal(guardado.length, 1);
  assert.notEqual(guardado[0].idHash, sid, 'o id em claro não é guardado');
  assert.equal(AuthService.sessao(sid + 'x'), null);
  assert.equal(AuthService.sessao(undefined), null);
});

test('sessão vencida não vale e é limpa; sair apaga a sessão', () => {
  const sid = AuthService.criarSessao('joao');
  db.prepare('UPDATE sessoes SET exp = ?').run(Date.now() - 1000);
  assert.equal(AuthService.sessao(sid), null);
  const nova = AuthService.criarSessao('ana'); // criar uma sessão limpa as vencidas
  assert.equal((db.prepare('SELECT COUNT(*) n FROM sessoes').get() as { n: number }).n, 1);
  AuthService.encerrar(nova);
  assert.equal(AuthService.sessao(nova), null);
});

test('login: 5 falhas bloqueiam o IP', () => {
  for (let i = 0; i < 5; i++) AuthService.registrarFalha('1.2.3.4');
  assert.equal(AuthService.bloqueado('1.2.3.4'), true);
  AuthService.limparFalhas('1.2.3.4');
  assert.equal(AuthService.bloqueado('1.2.3.4'), false);
});
