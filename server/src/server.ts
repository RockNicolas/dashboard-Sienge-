import crypto from 'node:crypto';
import { env } from './config/env';
import { ConfigService } from './services/config.service';
import { UsuarioModel } from './models/UsuarioModel';
import { app } from './app';

// administrador principal = PAINEL_USUARIO do .env: criado se não existir (é ele quem cadastra os demais usuários)
if (!UsuarioModel.existe(env.painelUsuario)) {
  const senha = env.painelSenha ?? crypto.randomBytes(9).toString('base64url');
  UsuarioModel.criar(env.painelUsuario, senha);
  console.log(`Usuário criado: ${env.painelUsuario}` + (env.painelSenha ? '' : `  senha: ${senha}  (anote — não será exibida de novo)`));
}

app.listen(env.port, env.host, () =>
  console.log(`API em http://${env.host === '127.0.0.1' ? 'localhost' : env.host}:${env.port}  (${ConfigService.mock() ? 'DADOS DE DEMONSTRAÇÃO' : 'Sienge real'})`));
