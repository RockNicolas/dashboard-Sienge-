# Segurança dos logins e credenciais

| O quê | Como está hoje | Onde |
|---|---|---|
| **Senha do usuário do painel** | **Hash** com scrypt (salt aleatório de 16 bytes, chave de 64 bytes, formato `salt:hash`). Conferida com `timingSafeEqual`. Não é reversível. | `server/src/models/UsuarioModel.ts` |
| **Senha do usuário de API do Sienge** | **Cifrada** (AES-256-GCM, IV aleatório de 12 bytes, tag de autenticação). Não é hash porque precisa voltar ao texto original para o Basic Auth do Sienge. Nunca volta ao navegador (a tela só sabe "definida: sim/não"). | `server/src/services/config.service.ts` |
| **Token do webhook** | Só o hash SHA-256 (comparado com `timingSafeEqual`). | `server/src/models/WebhookModel.ts` |
| **Sessão** | Cookie `HttpOnly; SameSite=Strict` (+`Secure` em HTTPS), id aleatório de 32 bytes, 12 h. No banco fica só o **hash SHA-256** do id; sobrevive a reinício do servidor. | `server/src/services/auth.service.ts` |
| **Login** | 5 falhas por IP → bloqueio de 5 min. | `auth.service.ts` |

## Pontos fracos (e o que fazer)

1. **A chave que cifra a senha do Sienge fica ao lado do banco** (`data/secret.key`). Quem copiar a pasta `data/` consegue decifrar.
   No Windows a permissão 0600 não vale. → Em produção, a chave vem de variável de ambiente ou cofre (KMS) e o banco guarda
   `chave_id` para girar a chave (ver `docs/schema.sql`, tabela `credenciais_sienge`).
2. **Bloqueio de login em memória**: reinício zera a contagem. → Campos `tentativas_falhas` / `bloqueado_ate` em `usuarios`.
3. **A pasta do projeto está no OneDrive**: `data/painel.db` e `data/secret.key` são sincronizados na nuvem e geram cópias de conflito.
   → Mover o projeto para fora do OneDrive (ou ao menos a pasta `data/`).
4. **Usuário inicial**: sem `PAINEL_SENHA` no `.env`, uma senha aleatória é gerada e mostrada uma vez no terminal. Defina a sua.
5. **Webhook sem HMAC** (limitação do Sienge): proteção só pelo token Bearer — ver `docs/webhook.md`.

O repositório no GitHub é **público**: `.env` e `data/` estão no `.gitignore`, e nenhum segredo ou dado real da empresa deve ser commitado.
