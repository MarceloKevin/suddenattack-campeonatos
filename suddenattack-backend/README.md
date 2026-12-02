# suddenattack-backend

API da plataforma de campeonatos de Sudden Attack (NestJS + Fastify, PostgreSQL/Prisma, Redis, S3/MinIO).
O frontend fica em `../suddenattack-frontend`. Convenções de arquitetura, API e domínio estão no [AGENTS.md](./AGENTS.md).

## Requisitos

- Node.js 22.12+ (testado também no 24)
- Docker com Docker Compose

## Subindo o ambiente

```bash
# 1. Variáveis de ambiente (os valores padrão já batem com o docker-compose.yml)
cp .env.example .env            # PowerShell: Copy-Item .env.example .env

# 2. Dependências (o postinstall gera o Prisma Client em src/generated/prisma)
npm install

# 3. PostgreSQL 16, Redis 7 e MinIO (o bucket é criado automaticamente)
docker compose up -d

# 4. Cria as tabelas (aplica as migrations pendentes)
npm run prisma:deploy

# 5. (Opcional) Popula com os dados mockados do frontend — apaga o que houver no banco
npm run db:seed

# 6. API em modo watch
npm run dev
```

Com tudo no ar:

| O quê | URL |
| --- | --- |
| API | http://localhost:3000/api/v1 |
| Health check (PostgreSQL + Redis + bucket S3) | http://localhost:3000/api/v1/health |
| Swagger | http://localhost:3000/api/docs (JSON em `/api/docs-json`) |
| Console do MinIO | http://localhost:9001 (usuário `suddenattack`, senha `suddenattack-minio`) |

A API não sobe se faltar ou estiver inválida alguma variável do `.env`; a mensagem lista cada problema.

Para parar os containers: `docker compose down` (os dados ficam nos volumes). Para apagar também os dados: `docker compose down -v`.

## Scripts

| Script | Descrição |
| --- | --- |
| `npm run dev` | API com recarga automática |
| `npm run build` | Gera o Prisma Client e compila para `dist/` |
| `npm start` | Roda o build (`node dist/main`) |
| `npm run lint` | ESLint (zero warnings) |
| `npm run typecheck` | `tsc --noEmit` em `src`, `test` e `prisma` |
| `npm test` | Testes unitários (`src/**/*.spec.ts`) |
| `npm run test:e2e` | Aplica migrations pendentes e roda os testes e2e (`test/*.e2e-spec.ts`); precisa do `docker compose up -d` |
| `npm run format` | Prettier em todo o projeto |
| `npm run prisma:migrate` | Dev: gera uma migration a partir do `schema.prisma` e aplica |
| `npm run prisma:migrate:create` | Dev: só gera a migration, para editar o SQL antes de aplicar |
| `npm run prisma:deploy` | Aplica migrations pendentes sem gerar novas (CI, produção, ambiente novo) |
| `npm run prisma:status` | Mostra migrations aplicadas e pendentes |
| `npm run prisma:reset` | **Apaga o banco de dev** e reaplica todas as migrations |
| `npm run prisma:studio` | Interface web para navegar nos dados |
| `npm run db:seed` | **Apaga todos os dados** e popula com os mocks do frontend (`prisma db seed`) |
| `npm run seed:sync-mocks` | Regenera `prisma/seed/frontend-mocks.json` a partir do `../suddenattack-frontend` |

Antes de concluir qualquer tarefa: `npm run lint`, `npm run typecheck`, `npm test` e `npm run test:e2e`.

## Autenticação

Todas as rotas exigem login, exceto as marcadas como públicas (cadastro, login, refresh, logout, health).

| Rota | O que faz |
| --- | --- |
| `POST /api/v1/auth/register` | Cria a conta (`name`, `nickname`, `email`, `password`, `knownAs?`, `accountId?`) e já inicia a sessão. Nickname é salvo em maiúsculas. |
| `POST /api/v1/auth/login` | `email` + `password`. Conta desativada recebe 403 `AUTH_ACCOUNT_DISABLED`. |
| `POST /api/v1/auth/refresh` | Usa o cookie e devolve um novo access token (e um novo cookie). |
| `POST /api/v1/auth/logout` | Encerra a sessão deste navegador e apaga o cookie. |
| `POST /api/v1/auth/logout-all` | Encerra todas as sessões do usuário (exige access token). |
| `GET /api/v1/auth/me` | Usuário logado com o time atual. |

**Como o frontend usa:**

1. `register`/`login` devolvem `{ accessToken, tokenType: "Bearer", expiresIn: 900, user }` e gravam o refresh token no cookie `sa_refresh` (httpOnly, Secure, SameSite=Lax, válido por 30 dias, enviado só para `/api/v1/auth`).
2. Guarde o `accessToken` em memória (não em `localStorage`) e envie `Authorization: Bearer <token>`.
3. Todas as chamadas para `/auth/*` precisam de `credentials: 'include'` para o cookie ir e voltar. O CORS já aceita o `FRONTEND_URL` com credenciais.
4. Ao abrir o app ou receber 401 (`AUTH_TOKEN_EXPIRED`/`AUTH_UNAUTHENTICATED`), chame `POST /auth/refresh` **uma vez** (compartilhe a mesma promise entre as requisições pendentes) e repita a chamada. Se o refresh falhar, mande para o login.
5. O refresh token muda a cada uso. Reapresentar um token antigo, inclusive em dois refresh simultâneos, encerra todas as sessões do usuário (`AUTH_REFRESH_REUSED`).

Rate limit por IP: login 5 tentativas/min; cadastro 5 a cada 10 min (429 `RATE_LIMITED` com header `Retry-After`).

No Swagger, use o botão **Authorize** com o `accessToken` retornado pelo login. Usuários do seed: qualquer e-mail com a senha `senha123`, por exemplo `marcelo.kevin@suddenattack.com` (admin_master).

## Upload de imagens

As imagens (avatar, banner, logo de time, banner de torneio, mapas, fotos do feed, prints de partida e de denúncia) vão **direto do navegador para o bucket** (MinIO em dev, R2/S3 em produção). A API só gera a URL de envio, registra o upload e, depois, confere o arquivo. Nenhum endpoint aceita data URL (base64).

**Fluxo no frontend: recortar → pedir presign → PUT do blob → enviar a `publicUrl` ao recurso.**

1. **Recortar.** Hoje `src/utils/cropImage.ts` devolve um data URL (`canvas.toDataURL`). Troque o final da função para gerar um `Blob`:

   ```ts
   const blob = await new Promise<Blob>((resolve, reject) =>
     canvas.toBlob(
       (b) => (b ? resolve(b) : reject(new Error('Não foi possível gerar a imagem'))),
       'image/webp', // navegadores sem WebP geram PNG; use sempre blob.type a seguir
       options?.quality ?? 0.9,
     ),
   );
   ```

   Para mostrar a prévia antes de salvar, use `URL.createObjectURL(blob)`.

2. **Pedir o presign** com o tamanho e o tipo exatos do blob:

   ```ts
   const presign = await api.post('/uploads/presign', {
     kind: 'avatar', // avatar | banner | team_logo | team_banner | tournament_banner | map_image | feed_image | match_evidence | report_evidence
     mimeType: blob.type, // image/png | image/jpeg | image/webp
     size: blob.size,
   });
   // → { uploadId, uploadUrl, method: 'PUT', headers: { 'Content-Type' }, publicUrl, key, expiresAt }
   ```

3. **PUT do blob** direto na `uploadUrl`, com os `headers` devolvidos, **sem** `Authorization` e sem `credentials`. A URL vale 5 minutos e só aceita exatamente o tipo e o tamanho declarados (senão o bucket responde 403).

   ```ts
   const res = await fetch(presign.uploadUrl, { method: 'PUT', headers: presign.headers, body: blob });
   if (!res.ok) throw new Error('Falha no envio da imagem');
   ```

4. **Enviar a `publicUrl`** ao endpoint do recurso, por exemplo `PATCH /users/me { avatarUrl: presign.publicUrl }`. A API confere se a URL é do bucket, se o upload é do usuário logado e do `kind` certo, e se o arquivo foi enviado e é mesmo a imagem declarada. Erros: `UPLOAD_INVALID` e `UPLOAD_NOT_SENT` (422).

| kind | Limite |
| --- | --- |
| `avatar`, `team_logo` | 2 MB |
| `banner`, `team_banner`, `tournament_banner`, `map_image` | 5 MB |
| `feed_image`, `match_evidence`, `report_evidence` | 8 MB |

Uploads que ninguém usou em 24 h (inclusive os pré-assinados e nunca enviados, ou uma foto substituída) são apagados por um job diário do BullMQ, às 4h (horário de Brasília).

**Cloudflare R2 / S3 em produção:** defina `S3_ENDPOINT`, `S3_BUCKET`, as credenciais, `S3_PUBLIC_URL` (domínio público do bucket) e `S3_REGION=auto` (R2). O bucket precisa de leitura pública e de CORS liberando `PUT` a partir do `FRONTEND_URL` com o header `Content-Type`, por exemplo:

```json
[{ "AllowedOrigins": ["https://seu-frontend"], "AllowedMethods": ["PUT"], "AllowedHeaders": ["Content-Type"], "MaxAgeSeconds": 3600 }]
```

O MinIO do `docker-compose.yml` já aceita o PUT vindo de `http://localhost:5173`.

## Banco de dados e migrations

O schema fica em `prisma/schema.prisma` e as migrations em `prisma/migrations/`, versionadas. A conexão vem do `DATABASE_URL` do `.env` (lido pelo `prisma.config.ts`). O Prisma Client é gerado em `src/generated/prisma` no `npm install` e no `npm run build`; depois de mudar o schema, rode `npm run prisma:generate`, ou deixe o `prisma:migrate` cuidar disso.

**Ambiente novo ou depois de um `git pull` com migrations novas:**

```bash
npm run prisma:deploy
```

**Alterando o schema em desenvolvimento:**

```bash
# 1. Edite prisma/schema.prisma
# 2. Gere e aplique a migration (dê um nome descritivo)
npm run prisma:migrate -- --name add_match_streams
# 3. Confira o SQL gerado em prisma/migrations/<timestamp>_add_match_streams/migration.sql e versione junto
```

O Prisma usa um banco temporário ("shadow database") para calcular o diff; o usuário do Postgres do `docker-compose.yml` já tem permissão para criá-lo.

**Migrations com SQL manual.** Algumas regras não são expressáveis no `schema.prisma` e vivem só no SQL da migration, como as CHECK constraints (vencedor da partida ser um dos dois times, par de amizade ordenado, limites de texto do feed etc.; veja o fim de `prisma/migrations/*_init/migration.sql`). Para criar ou alterar uma delas:

```bash
npm run prisma:migrate:create -- --name add_some_check   # gera sem aplicar
# edite o migration.sql gerado, acrescentando o SQL
npm run prisma:migrate                                     # aplica
```

O Prisma não remove essas CHECKs em migrations futuras. Para conferir se banco e schema estão em sincronia, rode `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`; o esperado é "empty migration".

**Recursos de preview do Prisma em uso:** `partialIndexes` (ex.: um time ativo por usuário, convites pendentes únicos) e `postgresqlExtensions` (`citext`, usado em nickname, e-mail, URL do perfil e nome/tag de time, que são únicos sem diferenciar maiúsculas).

**Produção:** rode `npm run prisma:deploy` antes de subir a nova versão da API. Nunca use `migrate dev` nem `migrate reset` fora do ambiente local.

**Começar do zero em dev:** `npm run prisma:reset` (pede confirmação e apaga todos os dados), seguido de `npm run db:seed` se quiser os dados de exemplo.

## Dados de desenvolvimento (seed)

```bash
npm run db:seed          # equivale a: npx prisma db seed
```

O seed popula o banco com os mesmos dados do protótipo (`mockData.ts`, `mockFeed.ts` e `mockFriends.ts` do frontend), já convertidos para o schema normalizado. É **idempotente**: numa única transação ele limpa todas as tabelas (menos o histórico de migrations) e recria tudo; se algo falhar, o banco fica como estava. Não roda com `NODE_ENV=production`.

**Login:** todos os usuários têm a senha `senha123` (hash argon2id). O primeiro usuário dos mocks, `marcelo.kevin@suddenattack.com` (KEVUZIN), é `admin_master`. Usuários que nos mocks só aparecem em times, convites ou MIX recebem o e-mail `<nickname>@suddenattack.local`. Use o `npm run prisma:studio` para consultar.

**De onde vêm os dados.** O seed lê `prisma/seed/frontend-mocks.json`, um snapshot versionado dos mocks; assim ele não depende do repositório do frontend. Quando os mocks do frontend mudarem:

```bash
npm run seed:sync-mocks                        # usa ../suddenattack-frontend
npm run seed:sync-mocks -- C:/caminho/frontend # ou outro caminho
npm run db:seed
```

O `seed:sync-mocks` executa os próprios módulos de mock do frontend (inclusive os dados gerados por código) e exige Node 22.15+.

**Conversões feitas pelo seed** (`prisma/seed/convert.ts`, coberto por testes):

- Datas em texto viram `Date` no fuso de São Paulo: `"23/09/2026 14:32"`, `"12/01/2026"`, `"01 NOV 2026"`, `"20 SET - 19:00"` (ano do torneio), `"Janeiro de 2026"`, `"Hoje"`/`"Agora"`. `"A definir"` vira `null`. Formato desconhecido interrompe o seed, em vez de inventar uma data. As datas relativas do feed ("há 52 min") são recalculadas a partir do momento em que o seed roda.
- Nome, tag, logo, nickname e avatar copiados em inscrições, chaves e grupos são descartados; ficam só os IDs.
- `TournamentMatch` e `MatchBracketGame` viram `Match`, numerados por torneio (fase de grupos primeiro). `nextMatchId`/`nextMatchSlot` ligam cada partida da chave à próxima, respeitando o slot em que o vencedor aparece. A classificação dos grupos não é gravada (é calculada a partir das partidas).
- Campeão e colocações (`TournamentResult`) são derivados da chave nos torneios com campeão. O `history` dos times nos mocks é ignorado, porque contradiz as chaves.
- Imagens continuam como URLs externas. Os assets locais do frontend (`player-*.webp`, `teamfrost-logo.png`) e os logos em emoji viram avatares/logos gerados pelo DiceBear, o mesmo fallback que o frontend já usa para logos de time.
- Estatísticas (K/D, pontos, títulos, partidas recentes) não são gravadas: são derivadas (AGENTS.md §11).

Ao final, o seed lista as inconsistências dos mocks que precisou tratar, por exemplo nicknames que só diferem por maiúsculas, que ganham sufixo `_2`.

## Estrutura

```
src/
  main.ts            bootstrap (Fastify, logger, listen)
  app.setup.ts       prefixo /api/v1, CORS, helmet, cookie, Swagger (usado também pelos e2e)
  app.module.ts      módulos + pipe, interceptor e filtro globais
  config/            validação das variáveis de ambiente (Zod)
  common/            erros, logging (pino + request id), Swagger, utilitários
  infra/             PrismaService (global) e Redis
  modules/           um módulo Nest por domínio (hoje: health)
  generated/prisma/  Prisma Client gerado (não versionado)
prisma/              schema.prisma e migrations (com as CHECK constraints em SQL)
test/                testes e2e (API e restrições do banco) e helpers
```

## Observações

- **MinIO:** as imagens oficiais `minio/minio` e `minio/mc` deixaram de ser publicadas. O `docker-compose.yml` usa `pgsty/minio` e `pgsty/mc`, o fork comunitário mantido pelo projeto Pigsty (mesmo binário, mesma CLI).
- **Request id:** toda resposta traz `x-request-id` (reaproveitado do cliente, se enviado, ou gerado), e o mesmo id aparece nos logs.
- **Erros:** sempre no formato `{ statusCode, code, message }`, com mensagem em português.
