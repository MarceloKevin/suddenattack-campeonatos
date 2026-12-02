# AGENTS.md — suddenattack-backend

Backend da plataforma de campeonatos de Sudden Attack. O frontend (`../suddenattack-frontend`) é um protótipo React com dados mockados: toda a regra de negócio dele vive em `src/context/*.tsx` e `src/utils/*.ts`. Este backend substitui esses mocks. Ao implementar uma feature, **leia primeiro o trecho correspondente do frontend** (contexto + utils + tipos em `src/types/index.ts`) e porte as regras para o servidor seguindo as convenções abaixo.

Idioma: identificadores, nomes de arquivos, rotas e códigos de erro em **inglês**; mensagens exibidas ao usuário em **português**; comentários em português, só quando explicam uma restrição que o código não mostra.

---

## 1. Stack

| Camada | Escolha |
| --- | --- |
| Runtime | Node.js 22 (LTS), npm |
| Linguagem | TypeScript 6.0 com `strict: true` (inclui `noUncheckedIndexedAccess`, `noImplicitOverride`) |
| Framework | NestJS 11 com `@nestjs/platform-fastify` (nunca Express) |
| Banco | PostgreSQL 16 + Prisma 7 (`@prisma/adapter-pg`; client gerado em `src/generated/prisma`, não versionado) |
| Validação | Zod via `nestjs-zod` (`createZodDto`, `ZodValidationPipe` global, `ZodSerializerDto` nas respostas) |
| Tempo real | Socket.IO (`@nestjs/websockets` + `@nestjs/platform-socket.io`) com `@socket.io/redis-adapter` |
| Cache / presença / filas | Redis + BullMQ (`@nestjs/bullmq`) |
| Arquivos | S3 (`@aws-sdk/client-s3` + presigned URLs); MinIO em desenvolvimento |
| Testes | Jest (unit + e2e) |
| Logs | pino via `nestjs-pino` (JSON em produção, `pino-pretty` só em dev) |
| Docs | `@nestjs/swagger` em `/api/docs` |

Não adicione bibliotecas que dupliquem essas responsabilidades (ex.: class-validator, Joi, TypeORM, winston, axios quando `fetch` nativo resolve). Dependência nova precisa de justificativa no PR.

Travas de versão (não atualize sem verificar):
- **NestJS 11**, não 12: `nestjs-zod` 5 só aceita `@nestjs/common` 10/11 e `@nestjs/swagger` até 11.
- **TypeScript ~6.0**, não 7: `typescript-eslint` exige TS < 6.1 e `ts-jest` exige TS < 7.
- **`fastify` fixado na mesma versão que o `@nestjs/platform-fastify` usa**, para não haver dois tipos de Fastify no projeto.
- **Prisma 7.x**: a tag `latest` do npm aponta para um RC da 8.
- **MinIO em dev:** as imagens oficiais `minio/minio` e `minio/mc` deixaram de ser publicadas; o compose usa o fork `pgsty/minio` e `pgsty/mc`.

### Comandos (`package.json`)

```
npm run dev            # nest start --watch
npm run build          # prisma generate + nest build
npm start              # node dist/main
npm run lint           # eslint . (sem warnings)
npm run typecheck      # tsc --noEmit
npm test               # jest (unit, src/**/*.spec.ts)
npm run test:e2e       # jest -c test/jest-e2e.config.json (precisa do docker compose up -d)
npm run format         # prettier --write .
npm run prisma:migrate # prisma migrate dev
npm run db:seed        # prisma db seed: apaga tudo e recria com os mocks do frontend
npm run seed:sync-mocks # regenera prisma/seed/frontend-mocks.json a partir do frontend
docker compose up -d   # postgres, redis, minio (+ criação do bucket)
```

O `test:e2e` roda o Jest com `node --experimental-vm-modules` porque o `@fastify/cookie` carrega o pacote `cookie` (ESM) via `import()` dinâmico. Testes e2e montam o app com `test/utils/create-test-app.ts`, que usa o mesmo `configureApp` do `main.ts`.

Configuração por variáveis de ambiente validadas com Zod no boot (`src/config/env.ts`); o app não sobe com env inválido. Mantenha `.env.example` atualizado sempre que criar uma variável.

---

## 2. Arquitetura

### Estrutura de pastas

```
src/
  main.ts                      # bootstrap Fastify, prefixo /api/v1, Swagger, pipes/filters globais
  app.module.ts
  config/                      # env.ts (schema Zod), configs tipadas
  common/
    errors/                    # AppException, catálogo de erros, exception filter global
    auth/                      # @Public, @CurrentUser, @MinUserType, @ApiAuth, RolesGuard, hierarquia de UserType (o JwtAuthGuard fica em modules/auth)
    throttling/                # storage Redis do @nestjs/throttler
    pagination/                # schema de cursor, helpers de encode/decode
    clock/                     # provider Clock (injetável; nunca usar Date.now() direto em regra de negócio)
    random/                    # RandomSource (semente do CSPRNG, injetável) e seededRandom (reproduzível)
  infra/
    prisma/                    # PrismaService
    redis/                     # cliente Redis
    storage/                   # StorageService (S3/MinIO)
    queue/                     # registro de filas BullMQ
  modules/
    auth/ users/ uploads/ teams/ maps/ tournaments/ registrations/
    tournament-engine/
      domain/                  # funções puras + *.spec.ts
    matches/ realtime/ friends/ direct-messages/ feed/ ranking/
    reports/ admin/ notifications/
prisma/
  schema.prisma
  migrations/
  seed.ts
test/
  *.e2e-spec.ts
  utils/                       # factories, app de teste, helpers de auth
```

### Um módulo Nest por domínio

Cada módulo em `src/modules/<domínio>/` contém:

```
<domínio>.module.ts
<domínio>.controller.ts        # HTTP: fino
<domínio>.service.ts           # regra de negócio
<domínio>.service.spec.ts      # testes unitários do service
dto/*.dto.ts                   # schemas Zod + createZodDto (request e response)
domain/                        # (opcional) políticas e funções puras do domínio
```

| Módulo | Responsabilidade |
| --- | --- |
| `auth` | cadastro, login, refresh, logout, sessões, hash de senha (argon2id) |
| `users` | perfil, redes sociais, `customUrl`, função in-game, busca de jogadores |
| `uploads` | presigned URLs, validação de tipo/tamanho, confirmação de upload |
| `teams` | times, membros, elenco (lineup/reserva/fora), convites e pedidos de entrada, ex-membros |
| `maps` | catálogo de mapas (CRUD admin) |
| `tournaments` | CRUD de torneio, formatos por fase, premiação, regulamento, pool de mapas, ciclo de status |
| `registrations` | inscrição de times (com lineup) e de jogadores (MIX), aprovação pelo admin |
| `tournament-engine` | geração de grupos/jogos/chaves, sorteio MIX, progressão da chave, classificação, campeão e colocações |
| `matches` | partida: liberação, placar/W.O., veto de mapas, mapas jogados, provas (prints), chat, chamar admin |
| `realtime` | gateway Socket.IO, autenticação do socket, rooms, presença |
| `friends` | amizades (pedido, aceite, remoção, bloqueio) |
| `direct-messages` | conversas 1:1 e mensagens |
| `feed` | posts, imagens, links com preview, enquetes, curtidas, comentários (1 nível de resposta) |
| `ranking` | ranking de times (pontos, títulos, win rate) com cache |
| `reports` | denúncias de jogadores e moderação |
| `admin` | gestão de usuários (tipo de conta, ativar/desativar), métricas do dashboard |
| `notifications` | notificações persistidas + entrega em tempo real |

Regras:

- **Controllers finos**: recebem DTO validado, extraem o usuário autenticado, chamam **um** método de service e retornam. Sem `if` de regra de negócio, sem Prisma no controller.
- **Services** concentram regra de negócio, autorização de recurso (ex.: "só o capitão") e transações. Um service não acessa tabelas "donas" de outro módulo diretamente para **escrever**; chame o service exportado pelo outro módulo. Leitura via Prisma com `select`/`include` entre domínios é permitida.
- **Lógica pura de torneio** fica em `src/modules/tournament-engine/domain/`: funções puras, sem Nest, sem Prisma, sem I/O, sem `Date.now()` e sem `Math.random()` (recebem `now: Date` e `rng: () => number` por parâmetro). O service do engine carrega o estado do banco, chama a função pura e persiste o resultado dentro de uma transação.
  - Arquivos esperados: `phase-formats.ts` (porta `resolvePhaseFormats`/`resolveMatchFormatFromTournament`), `groups.ts` (`distributeTeamsPerGroup`, round-robin), `single-elim.ts`, `double-elim.ts`, `progression.ts` (porta `applyBracketMatchResult`), `standings.ts`, `mix-draw.ts` (porta `drawMixTeamsFrom`), `schedule.ts`, `placements.ts` (colocações + pontos de premiação).
- Ações que alteram estado de outros usuários ou administrativas gravam `AuditLog` com `audit(tx, {...})` (`src/common/audit/audit.ts`) **dentro** da mesma transação da ação. Padrão de `action`: `<entidade>.<verbo_no_passado>` (ex.: `team.member_removed`).
- Efeitos colaterais (notificação, evento Socket.IO, recálculo de ranking) acontecem **depois do commit** da transação, via eventos internos (`@nestjs/event-emitter`) ou jobs BullMQ — nunca dentro da transação.

---

## 3. Convenções de API

- Prefixo global: **`/api/v1`**. Swagger em **`/api/docs`** (JSON em `/api/docs-json`).
- JSON em **camelCase** nas requisições e respostas.
- Datas sempre **ISO 8601 em UTC** (`2026-11-05T22:00:00.000Z`); no banco, `timestamptz` (`@db.Timestamptz(3)`). Formatos de exibição do frontend (`"05 NOV 2026"`, `"23/09/2026 14:32"`, `"Hoje"`, `"Agora"`, `"A definir"`, `"Encerrado"`) **nunca** saem da API: "a definir" é `null`; formatação é responsabilidade do frontend. Fuso de referência para regras de agenda (ex.: jogos às 19h): `America/Sao_Paulo`, passado como parâmetro para o domínio.
- IDs: **cuid** (`@id @default(cuid())`). Nunca IDs sequenciais expostos nem IDs "mágicos" (`'tbd'`, `'bye-3'`, `'system'`, `'me'` do protótipo).
- Recursos REST no plural, kebab-case: `/tournaments/:id/entries`, `/team-invites/:id/accept`. Ações que não são CRUD viram sub-recursos com verbo: `POST /matches/:id/release`, `POST /tournaments/:id/mix/draw`.
- `PATCH` para atualização parcial; `PUT` só para substituir coleções inteiras (ex.: `PUT /tournaments/:id/maps`).
- Respostas de sucesso retornam o recurso diretamente (sem envelope `{ data }`). `201` em criação, `204` em remoção/ações sem corpo.
- Normalização é no banco, **não na resposta**: a API pode (e deve, para evitar N+1 no frontend) embutir resumos montados por join, ex.: `team1: { id, name, tag, logoUrl }` numa partida. Esses resumos são schemas Zod reutilizáveis (`TeamSummaryDto`, `UserSummaryDto`).
- Arquivos são devolvidos como URL pública/assinada (`avatarUrl`, `logoUrl`, `bannerUrl`, `imageUrl`), calculada a partir da chave guardada no banco.

### Paginação por cursor

- Query: `?cursor=<opaco>&limit=<n>` — `limit` padrão 20, máximo 100.
- Resposta: `{ items: T[], nextCursor: string | null }` (`null` = fim).
- O cursor é opaco (base64url de `{ createdAt, id }` ou da chave de ordenação) e a ordenação sempre tem desempate por `id` para ser estável.
- Use `src/common/pagination/pagination.ts`: `paginationQuerySchema` na query, `cursorArgs(query)` no `findMany` (ordenação terminando em `id`) e `toPage(rows, query, map)` na resposta; documente com `pageSchema(item)`.
- Toda listagem que pode crescer sem limite é paginada (feed, comentários, mensagens, partidas, usuários, denúncias, notificações). Sub-coleções com limite pequeno e fixo (prize tiers, mapas do torneio, tópicos do regulamento, membros de um time) vêm como array dentro do recurso pai.

### Validação

- Todo body, query e param é validado por um schema Zod (`createZodDto`). Nada de `any`/`unknown` não validado chegando ao service.
- `trim()` e normalizações do frontend são feitas no schema: nickname e tag em maiúsculas, `customUrl` em minúsculas, handles de redes sociais normalizados (porte `normalizeSocialHandle`, máx. 64 chars).
- Limites numéricos e de tamanho ficam em constantes exportadas pelo módulo (ex.: `FEED_TEXT_MAX = 1000`) e são reutilizados no schema e na mensagem de erro.
- Respostas também têm schema (`ZodSerializerDto`) para não vazar campos internos (`passwordHash`, chaves S3, etc.).

### Swagger

Todo endpoint aparece no Swagger com: `@ApiTags(<módulo>)`, resumo (`@ApiOperation`), DTOs de request/response, respostas de erro relevantes (`@ApiResponse` com o schema de erro) e `@ApiBearerAuth()` quando autenticado. Endpoint sem documentação é considerado incompleto.

---

## 4. Erros

Formato **único** para qualquer erro (validação, regra de negócio, autenticação, 404 de rota, erro interno):

```json
{ "statusCode": 422, "code": "TOURNAMENT_REGISTRATION_CLOSED", "message": "As inscrições deste torneio não estão abertas." }
```

- `code`: `UPPER_SNAKE_CASE`, estável, prefixado pelo domínio. O frontend decide comportamento pelo `code`, nunca pela `message`.
- `message`: português, pronta para exibir, **igual ou próxima** à mensagem do protótipo (`AuthContext.tsx`, `FeedContext.tsx`, `rosterHelpers.ts`, `bracketHelpers.ts`).
- Catálogo central em `src/common/errors/error-catalog.ts` (`as const`, com `statusCode` e `message`; mensagens com parâmetro são funções). Services lançam `throw new AppException(Errors.TOURNAMENT_NOT_FOUND)` — nunca strings soltas nem `HttpException` cru.
- Um exception filter global converte: `ZodError` → `400 VALIDATION_ERROR` (mensagem do primeiro issue, em português); Prisma `P2002` → `409` com code específico quando mapeado; `P2025` → `404`; qualquer outra coisa → `500 INTERNAL_ERROR` ("Erro interno. Tente novamente mais tarde."), sem vazar stack/SQL. O erro original vai para o log.

Semântica de status:

| Status | Quando |
| --- | --- |
| 400 | payload malformado/inválido (Zod) |
| 401 | sem sessão ou token inválido/expirado |
| 403 | autenticado, mas sem permissão (tipo de conta ou papel no time) |
| 404 | recurso não existe (ou não é visível para o usuário) |
| 409 | conflito com estado existente (duplicidade, já inscrito, convite pendente) |
| 422 | regra de negócio violada (limite de lineup, torneio fechado, placar empatado) |
| 429 | rate limit |

Exemplos do catálogo (portados do protótipo):

| code | status | message |
| --- | --- | --- |
| `AUTH_UNAUTHENTICATED` | 401 | Faça login para continuar. |
| `AUTH_INVALID_CREDENTIALS` | 401 | E-mail ou senha inválidos. |
| `AUTH_ACCOUNT_DISABLED` | 403 | Sua conta está desativada. Fale com a staff. |
| `FORBIDDEN` | 403 | Você não tem permissão para esta ação. |
| `USER_NOT_FOUND` | 404 | Jogador não encontrado. |
| `USER_TYPE_ASSIGN_FORBIDDEN` | 403 | Você não tem permissão para atribuir esse tipo de conta. |
| `TEAM_NOT_FOUND` | 404 | Time não encontrado. |
| `TEAM_CAPTAIN_REQUIRED` | 403 | Apenas o capitão pode convidar jogadores. (variação por ação) |
| `TEAM_CAPTAIN_CANNOT_BE_REMOVED` | 422 | O capitão não pode ser removido do time. |
| `TEAM_PLAYER_ALREADY_MEMBER` | 409 | `${nickname} já faz parte do time.` |
| `TEAM_PLAYER_IN_OTHER_TEAM` | 409 | `${nickname} já faz parte de outro time.` |
| `TEAM_INVITE_ALREADY_PENDING` | 409 | `${nickname} já tem um convite pendente.` |
| `TEAM_FULL` | 422 | `O time já atingiu o limite de ${max} jogadores.` |
| `ROSTER_LINEUP_FULL` | 422 | A Lineup já está completa (5/5). |
| `ROSTER_RESERVES_FULL` | 422 | As reservas já estão completas (2/2). |
| `ROSTER_OFFICIAL_FULL` | 422 | A escalação oficial já tem 7 jogadores. |
| `TOURNAMENT_NOT_FOUND` | 404 | Torneio não encontrado. |
| `TOURNAMENT_REGISTRATION_CLOSED` | 422 | As inscrições deste torneio não estão abertas. |
| `TOURNAMENT_IS_MIX` | 422 | Este torneio é MIX: a inscrição é individual, por jogador. |
| `TOURNAMENT_NOT_MIX` | 422 | Este torneio aceita apenas inscrições de times. |
| `TOURNAMENT_TEAMS_LIMIT` | 422 | O torneio já atingiu o limite de times. |
| `TOURNAMENT_NOT_ENOUGH_TEAMS` | 422 | É necessário ao menos 2 times confirmados. |
| `REGISTRATION_REQUIRES_TEAM` | 422 | Você precisa estar em um time para se inscrever. |
| `REGISTRATION_LINEUP_SIZE` | 422 | Selecione exatamente 5 jogadores para a Lineup. |
| `REGISTRATION_RESERVES_LIMIT` | 422 | Selecione no máximo 2 jogadores reservas. |
| `REGISTRATION_DUPLICATE_PLAYER` | 422 | Um jogador não pode estar em Lineup e Reserva ao mesmo tempo. |
| `REGISTRATION_INVALID_PLAYERS` | 422 | Há jogadores inválidos na escalação. |
| `MIX_ALREADY_REGISTERED` | 409 | Você já está inscrito neste MIX. |
| `MIX_PLAYERS_LIMIT` | 422 | O MIX já atingiu o limite de jogadores. |
| `MIX_ALREADY_DRAWN` | 422 | Os times já foram sorteados. Fale com um admin para sair do MIX. |
| `MIX_NOT_ENOUGH_PLAYERS` | 422 | São necessários ao menos 10 jogadores aprovados para sortear 2 times. |
| `MATCH_NOT_FOUND` | 404 | Partida não encontrada. |
| `MATCH_TEAMS_UNDEFINED` | 422 | Partida ainda sem confrontos definidos. |
| `MATCH_DRAW_NOT_ALLOWED` | 422 | Informe um placar com vencedor (sem empate). |
| `MATCH_ADMIN_ALREADY_CALLED` | 409 | Um admin já foi chamado nesta partida. |
| `MAP_NOT_FOUND` | 404 | Mapa não encontrado. |
| `MAP_NAME_TAKEN` | 409 | Já existe um mapa com esse nome. |
| `FEED_POST_EMPTY` | 422 | Escreva algo, adicione uma imagem ou um link. |
| `FEED_POLL_CLOSED` | 422 | Esta enquete já foi encerrada. |
| `FEED_POLL_ALREADY_VOTED` | 409 | Você já votou nesta enquete. |
| `FEED_COMMENT_DELETE_FORBIDDEN` | 403 | Você não pode excluir este comentário. |
| `REPORT_SELF` | 422 | Você não pode denunciar a si mesmo. |
| `REPORT_ALREADY_PENDING` | 409 | Você já tem uma denúncia em análise para este jogador. Aguarde o retorno da staff. |
| `REPORT_DESCRIPTION_REQUIRED` | 422 | Descreva o ocorrido para o motivo "Outro". |

---

## 5. Autenticação e autorização

### Autenticação

- Login por e-mail + senha (o protótipo aceita só e-mail; o backend exige senha). Senha com **argon2id**.
- Access token JWT HS256 de 15 min (`{ sub, sid }`) no corpo da resposta, enviado pelo cliente em `Authorization: Bearer`. Refresh token opaco de 256 bits, 30 dias, no cookie `sa_refresh` (`httpOnly; Secure; SameSite=Lax; Path=/api/v1/auth`). O banco guarda só o HMAC-SHA256 do refresh token (chave `JWT_REFRESH_SECRET`), uma linha de `Session` por token.
- Rotação a cada `/auth/refresh`: a sessão atual é revogada e outra é criada. Apresentar um refresh token já revogado (rotacionado ou de logout) revoga **todas** as sessões do usuário (`AUTH_REFRESH_REUSED`); isso vale também para dois refresh simultâneos com o mesmo cookie, então o frontend deve serializar as chamadas de refresh.
- `JwtAuthGuard` é global (em `modules/auth`): toda rota exige login, exceto `@Public()`. Ele valida a assinatura **e** a sessão (`sid`) no banco a cada requisição, então logout, logout-all e desativação de conta derrubam o access token na hora. Em rota pública, um token válido ainda anexa o usuário. `RolesGuard` (global, depois do JWT) aplica `@MinUserType(...)`. Use `@CurrentUser()` para obter o `AuthUser` e `@ApiAuth()` para documentar no Swagger.
- Conta com `accountActive = false` não faz login (`AUTH_ACCOUNT_DISABLED`, só depois da senha correta) e perde o acesso na hora. O módulo `admin` também deve revogar as sessões ao desativar.
- Rate limit: `@UseGuards(ThrottlerGuard)` + `@Throttle({ default: { limit, ttl } })` por rota, contado por IP no Redis (falha aberta se o Redis cair). Hoje: login 5/min e cadastro 5 a cada 10 min. Aplicar também em criação de post/comentário, mensagens de chat e denúncias.
- Funções de demonstração do protótipo (`switchUser`, `toggleAdminState`, `toggleUserTeamState`) **não** existem no backend; para dev, use o seed.

### Tipo de conta (`UserType`) — poderes na plataforma

Hierarquia: **`admin_master` > `admin_full` > `admin` > `streamer` > `player`**.

| Tipo | Pode |
| --- | --- |
| `player` | perfil próprio, times (conforme papel no time), inscrições, feed, amigos, DMs, denúncias |
| `streamer` | igual a `player` (apenas título/selo) |
| `admin` | + administrar torneios (CRUD, aprovar inscrições, gerar tabela/chave, sorteio MIX, liberar partida, lançar placar/W.O., atender chamados), catálogo de mapas, moderação do feed, revisão de denúncias, ativar/desativar contas `player`/`streamer` |
| `admin_full` | + alterar tipo de conta, conforme `canAssignUserType` |
| `admin_master` | tudo |

- `isAdmin` **não é coluna**: é derivado (`isAdminUserType(userType)`), e a API pode expô-lo como campo calculado.
- Guard por nível mínimo: `@MinUserType('admin')` usando um rank numérico (`player=0 … admin_master=4`).
- Troca de tipo de conta segue **exatamente** `canAssignUserType` de `src/types/index.ts` do frontend, portada para `src/modules/users/domain/user-type.policy.ts` com testes de tabela cobrindo todas as combinações:
  - `admin_master`: pode atribuir qualquer tipo a qualquer usuário.
  - `admin_full`: pode, **exceto** alterar quem é `admin_master` e promover alguém a `admin_master`.
  - `admin`, `streamer`, `player`: não alteram tipos.
  - Invariante extra do servidor: o último `admin_master` ativo não pode ser rebaixado nem desativado.
- Ninguém desativa a própria conta pelo painel admin (regra do protótipo), e um admin não ativa/desativa contas de tipo igual ou superior ao seu (exceto `admin_master`).

### Papel dentro do time — separado do tipo de conta

- `TeamMembership.role`: `CAPITAO | PLAYER | RESERVA | COACH` (no frontend `'CAPITÃO'`; no banco e na API usamos ASCII `CAPITAO`).
- `TeamMembership.rosterSlot`: `LINEUP | RESERVA | FORA`.
- O campo legado `User.role` (`player | captain | coach | admin`) **não existe** no backend. "É capitão" se deriva da `TeamMembership` ativa (espelhada em `Team.captainId`).
- Ser `admin` da plataforma não dá poderes de capitão em times alheios (exceto ações administrativas explícitas no módulo `admin`).

### Nunca confiar no cliente

O servidor recalcula e valida **tudo** que afeta torneio, placar, lineup e permissões: ele decide quem é o vencedor, quem avança na chave, quem é campeão, status do torneio, pontos de ranking, se o usuário é capitão/participante/admin. Campos como `isWinner`, `championTeam`, `status`, `confirmed`, `isAdmin`, `authorId`, `uploadedBy`, `sentAt`, `createdAt` **nunca** são aceitos do body. O autor de qualquer ação é sempre o usuário do token.

---

## 6. Regras de negócio que o servidor impõe

Portadas do protótipo; onde o protótipo é permissivo demais, a regra do servidor prevalece (ver §10).

**Times** (`rosterHelpers.ts`, `AuthContext.tsx`)
- Máx. 10 membros por time; elenco oficial: Lineup ≤ 5, Reserva ≤ 2, Lineup + Reserva ≤ 7.
- Um usuário pertence a no máximo **um** time ativo. Quem cria o time vira `CAPITAO` em `LINEUP`.
- Só o capitão convida, cancela convite, remove membros (com motivo opcional) e altera `rosterSlot`. O capitão não pode ser removido; para sair, transfere a capitania antes.
- Convite por nickname (case-insensitive); erros: jogador inexistente, já é membro, já está em outro time, convite pendente, time cheio.
- Ao mudar `rosterSlot`: `RESERVA` → role `RESERVA`; `LINEUP` → role `PLAYER`; capitão continua `CAPITAO`; `COACH` continua `COACH` fora da lineup.
- Tag do time em maiúsculas e única (2–5 letras/números); nome único (case-insensitive), ambos só entre times não excluídos.
- Entrar no time (aceitar convite ou ter o pedido aceito) coloca o jogador como `PLAYER` em `FORA`, respeitando `maxMembers` com a linha do time travada (`lockTeam`), e cancela os outros convites/pedidos pendentes dele.
- Excluir time (capitão ou admin) é soft delete: encerra as memberships, cancela convites e pedidos e remove as inscrições em torneios `draft`/`open`. É bloqueado (409 `TEAM_IN_ACTIVE_TOURNAMENT`) se o time está em torneio `active` ou se uma inscrição em torneio não iniciado já tem partidas geradas. Inscrições e resultados de torneios encerrados ficam (histórico).
- Transferir capitania: rebaixa o capitão atual para `PLAYER` **antes** de promover o novo (índice de um capitão ativo por time) e atualiza `Team.captainId` na mesma transação.
- Implementação: `modules/teams` (`TeamsService` para time, elenco e partidas; `TeamMembershipService` para convites e pedidos de entrada). Regras de escalação puras em `teams/domain/roster.ts`.

**Torneios**
- Status: `draft → open → active → finished`. Inscrições só em `open`. Gerar tabela/chave só por admin, com ≥ 2 inscrições confirmadas, e é bloqueado se já existe partida `LIVE` ou `COMPLETED` (regenerar apaga só partidas ainda não jogadas).
- Estruturas: `single_elim`, `double_elim`, `groups_single_elim`, `groups_double_elim`, `mix_single_elim`.
- Formato de cada partida (MD1/MD3/MD5) é resolvido na geração por `resolvePhaseFormats` (grupos, mata-mata, final, final da chave superior, final da chave inferior) e **gravado** na partida.
- Grupos: até 8 (`GRUPO A`…`GRUPO H`), round-robin dentro do grupo; `qualifyPerGroup` (padrão 2) avançam. Quando a fase de grupos termina, o engine preenche a chave mata-mata a partir da classificação.
- Chave: tamanho = próxima potência de 2; vagas vazias são **BYE**: a partida de BYE é criada `COMPLETED`, `isBye = true`, e o time avança automaticamente.
- Dupla eliminação: perdedor da chave superior cai na inferior; campeão da superior vai para a grande final como time 1; campeão da inferior como time 2.
- Campeão só é definido quando todas as partidas jogáveis estão `COMPLETED` e a partida decisiva (`FINAL` na eliminação única, `GRAND_FINAL` na dupla) tem vencedor; nesse momento o torneio vai para `finished`, colocações e pontos de premiação são gravados e o ranking é recalculado (job).
- Corrigir placar de partida já encerrada que afeta partidas posteriores só é permitido se as partidas seguintes ainda não foram jogadas.
- Engine (`modules/tournament-engine`; funções puras em `domain/`, reexportadas por `domain/index.ts`, com tipos próprios — `EngineMatch`, `EngineError` — e sem Prisma):
  - `POST /tournaments/:id/groups/generate` e `/bracket/generate` (admin, torneio `open`/`active`): com partida `LIVE`/`COMPLETED` exigem `?force=true` (descarta e registra no `AuditLog`). Grupos: `generateGroups` (sorteio + rodízio, grupos com ≥ 2 times) e `generateGroupMatches` (todos contra todos). Chave: `generateKnockoutBracket`, até 16 times (nomes de rodada OITAVAS…FINAL), semeadura padrão (1×N…; BYEs nos melhores seeds, nunca BYE × BYE); sem grupos a ordem é seed definida e depois sorteio, com grupos os classificados vêm na ordem 1º A, 1º B…, 2º A… O sorteio usa semente do `RandomSource`, gravada no `AuditLog`.
  - Quando a última partida de grupo é encerrada, o mata-mata é gerado sozinho pela classificação. Corrigir/reabrir partida de grupo apaga o mata-mata (se nenhuma partida dele foi jogada; senão 409 `ENGINE_KNOCKOUT_LOCKED`).
  - `PUT /matches/:matchId/result` e `POST /matches/:matchId/reopen` (admin, torneio `active`, ou `finished` para correções) rodam em transação com `lockTournament`. Placar por formato (`domain/score.ts`): MD1 em rounds (livre, sem empate); MD3/MD5 em mapas (vencedor exatamente 2/3, perdedor menos); o `winner` informado precisa ter o placar maior; W.O. segue o protótipo.
  - BYEs são resolvidos por `resolveByes` (vaga "morta" = sem origem, vencedor de partida vazia ou perdedor de BYE), inclusive em cascata na chave inferior; reabrir desfaz os BYEs automáticos que dependiam do time.
  - Campeão só com a chave completa (`bracketChampion`): torneio `finished`, `championEntryId` e `TournamentResult` (colocação de `computeFinalPlacements` + faixa/pontos de `applyPrizeTiers`; empates dividem a posição: 1, 2, 3, 3, 5…; eliminados nos grupos ficam depois, pela posição no grupo). Uma correção que desfaz o campeão volta o torneio para `active` e apaga os resultados.
- Cadastro (`modules/tournaments`, escrita só admin; regras puras em `tournaments/domain/`):
  - Máquina de status (`canTransition`): `draft → open`, `open → draft` (só sem inscrições), `open → active` (≥ 2 times confirmados ou ≥ 10 jogadores aprovados no MIX), `active → finished`; nada sai de `finished`. Mesmo status = no-op. Criação só como `draft` ou `open`.
  - Combinação validada sobre o estado final (atual + PATCH) por `settingsViolation`: `maxPlayers` só no MIX (obrigatório, ≥ 10); no MIX `maxTeams = floor(maxPlayers / 5)` é calculado e não pode ser enviado; `groupCount`/`qualifyPerGroup` só em estruturas com grupos (padrão 4/2; ≥ 2 times por grupo; classificados < times por grupo); `endDate ≥ startDate`; finais da chave superior/inferior só em dupla eliminação.
  - Estrutura, limites e formatos só mudam com o torneio em `draft`/`open` e sem partidas (409 `TOURNAMENT_LOCKED`); limite não fica abaixo dos confirmados; MIX ↔ times só sem inscrições. Reenviar o valor atual não conta como mudança.
  - Datas `AAAA-MM-DD` são o dia inteiro em Brasília (início 00:00, término 23:59:59.999); ISO com offset é aceito como veio.
  - Premiação (`PUT /prize-tiers`): faixas sem colocação repetida; cada faixa com prêmio e/ou pontos; travada em `finished`. Pódio (1º/2º/3º) é derivado das faixas.
  - Regras (`PUT /rules`): tópicos sem título ou sem itens são descartados; padrão na criação: tópico "Geral" do protótipo.
  - Mapas (`PUT /maps`): mapas novos no pool precisam estar ativos; um desativado que já estava no pool pode continuar. Padrão na criação: todos os ativos.
  - Excluir: só `draft`/`open` sem partidas (cascata nas inscrições); TAG padrão = nome sem acento/espaço em maiúsculas, até 8 caracteres.
  - Leitura pública; rascunhos só aparecem para admins (404 para os demais). O detalhe monta classificação dos grupos (`tournament-engine/domain/standings.ts`) e formatos resolvidos (`phase-formats.ts`) na hora.

**Inscrições** (`registerTeamForTournament`, MIX)
- Time: só o **capitão** inscreve; torneio não-MIX e `open`; exatamente 5 na Lineup, até 2 reservas, sem repetição, todos membros ativos do time; um jogador não pode estar em duas inscrições do mesmo torneio. Reinscrever enquanto `open` atualiza a escalação. Inscrição nasce com `confirmed = false`; admin confirma; confirmar além de `maxTeams` é erro.
- Lineup trava quando o torneio sai de `open`; mudanças depois disso só via admin.
- MIX: inscrição individual; limite = `maxPlayers ?? maxTeams × 5`; admin aprova; cancelar só antes do sorteio; sorteio exige ≥ 10 aprovados, forma times de 5 (o resto fica de fora) e reinicia a chave. O RNG é injetado para o sorteio ser testável/reprodutível.
- Implementação (`modules/registrations`, rotas em `/tournaments/:id/...`): `TeamEntriesService` (times) e `MixEntriesService` (MIX e sorteio). Toda escrita roda em transação com a linha do torneio travada (`lockTournament`, `SELECT … FOR UPDATE`), porque os limites dependem de contagens.
  - Time: `POST /team-entries` inscreve (201) ou substitui a escalação (200); o limite `maxTeams` (contando só confirmados) vale para inscrição nova e para confirmação. `DELETE /team-entries/mine` só antes da confirmação e com o torneio `open`. `PATCH /team-entries/:entryId` (admin) confirma/desconfirma e define `seed` (única por torneio), só com o torneio `draft`/`open`; desconfirmar é bloqueado se o time já está em partida ou grupo gerado; times MIX não são confirmados à mão.
  - Escalado por outro time do mesmo torneio → 409 `REGISTRATION_PLAYER_IN_OTHER_ENTRY` (também garantido pelo único `(tournamentId, userId)` de `TournamentEntryPlayer`).
  - MIX: `POST`/`DELETE /player-entries(/mine)` pelo próprio jogador; `PATCH /player-entries/:userId` (admin) aprova até o limite e, ao desaprovar, tira o jogador do time sorteado (como o `MixPlayersPanel`).
  - Sorteio (`POST /mix/draw`, admin): bloqueado em `finished` ou com partida `LIVE`/`COMPLETED`; apaga a chave não jogada (`TournamentEngineService.resetBracket`) e os times MIX anteriores e cria `TournamentTeamEntry` `isMixTeam` confirmados com seed 1…n. A semente vem do CSPRNG (`RandomSource`, 256 bits) e alimenta `seededRandom` (SHA-256 em modo contador) + Fisher–Yates (`tournament-engine/domain/mix-draw.ts`) sobre os aprovados ordenados por `registeredAt, userId`; semente, entrada, times e sobras vão para o `AuditLog` (`tournament.mix_drawn`), o que permite reproduzir o sorteio. Nunca use `Math.random()` em sorteio.

**Partidas**
- Liberar partida (`LIVE`): admin, com os dois lados definidos.
- Placar: admin; os dois lados definidos; sem empate exceto em W.O.; no W.O. o vencedor fica com `max(score, 1)` e o perdedor com 0. Validação por formato em `tournament-engine/domain/score.ts` (MD1 rounds; MD3/MD5 mapas) — mude só com confirmação de produto.
- Provas (prints): participantes da partida (membros dos times envolvidos) e admins; imagem obrigatória, sempre via `uploads`.
- Chat da partida: leitura e escrita para participantes e admins. "Chamar admin": participantes, uma vez por partida; gera mensagem de sistema no chat, notificação para admins e evento em tempo real.
- Veto de mapas: só com mapas do pool do torneio; cada ação (ban/pick) é registrada com o lado que a fez e validada na ordem do formato.

**Feed** (`FeedContext.tsx`)
- Texto ≤ 1000; comentário ≤ 500; ≤ 4 imagens; enquete com 2–4 opções de ≤ 40 chars e exige texto (a pergunta); post precisa de texto, imagem ou link.
- Um voto por usuário por enquete; não vota após `endsAt`.
- Respostas têm **um** nível: responder a uma resposta anexa ao comentário raiz.
- Excluir post: autor ou admin. Excluir comentário: autor do comentário, autor do post ou admin; excluir um comentário raiz remove as respostas.
- Preview de link (porta `linkPreview.ts`) roda no **servidor** (job BullMQ), com proteção contra SSRF (bloquear IPs privados/loopback, timeout 6 s, só http/https).

**Denúncias**: não denuncia a si mesmo; alvo precisa existir; motivo `other` exige descrição; no máximo uma denúncia `PENDING` por par denunciante/denunciado.

**Mapas** (`modules/maps`): nome e imagem obrigatórios; nome único após normalização (minúsculas, sem espaço/`_`/`-`; `maps/domain/map-name.ts`, usada também pelo seed), inclusive contra mapas desativados (nesse caso a mensagem sugere reativar). Escrita só por admin. Excluir = `active=false` (some do catálogo público e não deve entrar em novos pools, mas continua nas partidas existentes); reativar com `PATCH { active: true }`. A imagem é upload `map_image`; o campo "cole a URL da imagem" do `AdminMapsPanel` não é suportado.

---

## 7. Tempo real, cache e filas

### Socket.IO (`realtime`)
- Autenticação no handshake com o access token; socket sem token válido é desconectado.
- Rooms: `user:{userId}`, `match:{matchId}`, `tournament:{tournamentId}`, `conversation:{conversationId}`, `admins`. Entrar em room de partida/conversa exige a mesma permissão de leitura do REST.
- Eventos no formato `domínio:evento`: `match:updated`, `match:chat-message`, `match:admin-called`, `tournament:bracket-updated`, `dm:message`, `presence:changed`, `notification:new`.
- Mutações acontecem pelos services (REST ou handlers WS que chamam o mesmo service); o gateway só emite. Emissão **após o commit**.
- `@socket.io/redis-adapter` para funcionar com múltiplas instâncias.

### Redis
- Presença (`online | in-game | offline`) em tempo real vive no Redis com TTL e heartbeat; `User.status` guarda só o último status conhecido (sincronizado pelo módulo `realtime`, usado em listagens). `in-game` = usuário escalado numa partida `LIVE`.
- Cache de leitura (ranking, classificação de grupos, chaves) com chave versionada e invalidação explícita na escrita. Cache nunca é fonte de verdade.
- Rate limit (`@nestjs/throttler` com storage Redis).

### BullMQ
- Conexão em `src/infra/queue` (separada do `REDIS_CLIENT`: workers exigem `maxRetriesPerRequest: null`). Cada módulo registra sua fila com `BullModule.registerQueue` e um `@Processor` (WorkerHost).
- Filas por responsabilidade: `uploads` (existente), `notifications`, `ranking`, `link-preview`. Jobs idempotentes (`jobId` determinístico), com retry e backoff.
- Jobs recorrentes com `queue.upsertJobScheduler(id, { pattern, tz: 'America/Sao_Paulo' }, ...)` no bootstrap (idempotente entre instâncias); veja `UploadsScheduler`.
- Processors ficam no módulo dono do domínio.

### Storage (S3 / MinIO / R2)
- `StorageService` (`src/infra/storage`, global) encapsula o `@aws-sdk/client-s3`. O checksum automático do SDK fica desligado (`WHEN_REQUIRED`), porque MinIO/R2 recusam as URLs pré-assinadas com CRC32.
- Upload via **presigned PUT**: `POST /uploads/presign { kind, mimeType, size }` → `{ uploadUrl, headers, publicUrl, key, uploadId, expiresAt }`. `Content-Type` e `Content-Length` são assinados, então o bucket só aceita o arquivo declarado. POST policy não é usado porque o R2 não suporta.
- Só `image/png`, `image/jpeg`, `image/webp`; limites por `UploadKind` em `modules/uploads/upload-rules.ts` (avatar/logo 2 MB; banners/mapa 5 MB; feed/provas 8 MB).
- As entidades guardam a `publicUrl` (`avatarUrl`, `imageUrl`…). **Todo endpoint que recebe URL de imagem chama `UploadsService.assertUsableUpload(url, userId, kind)`**, que exige URL do bucket, `Upload` do próprio usuário e do `kind` certo, objeto enviado com o tipo/tamanho declarados e assinatura (magic bytes) de PNG/JPEG/WebP. Valor igual ao atual não é revalidado (ex.: imagens externas do seed). **Data URLs e URLs externas nunca são aceitas.**
- **Toda coluna nova que guarda URL de upload entra em `modules/uploads/upload-references.ts`**; senão o job diário (`cleanup-orphans`, 4h) apaga o arquivo depois de 24 h sem referência.

---

## 8. Banco de dados (Prisma)

- Schema em `prisma/schema.prisma`; migrations versionadas em `prisma/migrations/`; client gerado em `src/generated/prisma` (importar de `src/generated/prisma/client`). `PrismaService` é global (`src/infra/prisma`).
- Models em PascalCase singular, campos camelCase; tabelas e colunas em snake_case via `@@map`/`@map`. Enums também com `@@map` snake_case; valores iguais aos do frontend quando possível (`admin_master`, `CAPITAO`, `MD3`, `GRAND_FINAL`…). `in-game` vira `in_game` no client (`@map("in-game")` no banco); a API devolve `in-game`.
- `id String @id @default(cuid())`; `createdAt DateTime @default(now()) @db.Timestamptz(3)`; `updatedAt DateTime @updatedAt @db.Timestamptz(3)`. Tabelas de junção puras usam PK composta.
- Preview features em uso: `partialIndexes` (`@@unique([...], where: raw("..."))`) e `postgresqlExtensions` (`citext`). Unicidade case-insensitive = coluna `@db.Citext` + `@unique` (funciona com `findUnique`). Unicidade "só entre ativos" = índice único parcial.
- CHECK constraints não são expressáveis no schema: ficam no SQL da migration (seção "CHECK constraints" da `*_init`) e o Prisma não as remove. Para criar/alterar: `npm run prisma:migrate:create -- --name <nome>`, editar o SQL, `npm run prisma:migrate`. Toda regra nova no banco ganha caso em `test/database-constraints.e2e-spec.ts`.
- Depois de mudar o schema, `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` deve dar "empty migration" (sem drift).
- FKs com `onDelete` explícito. Soft delete (`deletedAt`) só onde há histórico a preservar (times, posts). Usuários não são apagados: desativa-se com `accountActive = false`.
- FKs compostas `(entryId, tournamentId)` garantem "mesmo torneio" onde as duas colunas são obrigatórias (`TournamentEntryPlayer`, `TournamentResult`; `FeedPollVote → FeedPollOption` idem com `postId`). Onde uma das colunas é opcional o Prisma não permite FK composta: a regra fica no service (ex.: entradas de `Match`, `TournamentPlayerEntry.mixTeamEntryId`, `FeedComment.parentId`).
- Nunca editar migration já aplicada.
- Operações com múltiplas escritas usam `prisma.$transaction`. Placar/progressão de chave usam lock da linha do torneio (`SELECT … FOR UPDATE`) ou a versão otimista `Match.version` para evitar corrida entre admins.
- **Não duplicar dados entre tabelas** (ver §11). Exceções permitidas só para fatos históricos imutáveis (ex.: `TournamentResult.points`) e devem ser documentadas no schema.
- `prisma/seed.ts` popula o banco a partir de `prisma/seed/frontend-mocks.json` (snapshot dos mocks do frontend, regenerado com `npm run seed:sync-mocks`). Conversões puras ficam em `prisma/seed/convert.ts` (com testes) e a escrita em `prisma/seed/seed-database.ts`. Ao mudar o schema, ajuste o seed na mesma tarefa e rode `npm run db:seed` para validar. Senha de todos os usuários: `senha123`.

---

## 9. Logs e observabilidade

- Só `nestjs-pino` (`Logger` do Nest configurado para pino). Proibido `console.log`.
- Toda requisição tem `requestId` (header `x-request-id` aceito ou gerado) propagado para logs, jobs e eventos.
- `redact` obrigatório: `authorization`, `cookie`, `set-cookie`, `password`, `refreshToken`, `accessToken`, `email` em payloads de log.
- Níveis: `error` (falha inesperada), `warn` (regra violada repetidamente, rate limit), `info` (ações administrativas: troca de tipo de conta, placar lançado, torneio finalizado), `debug` (dev).
- `GET /api/v1/health` via `@nestjs/terminus`: verifica PostgreSQL, Redis e o bucket S3 (`HeadBucket`), com timeout de 3 s cada; 503 `HEALTH_CHECK_FAILED` listando o que está fora. Fora do log automático de requisições.

---

## 10. Divergências intencionais em relação ao protótipo

Não replique estes comportamentos do frontend mockado:

- `login(email)` sem senha e `register` sem senha → backend exige senha.
- `requestJoinTeam` adiciona o usuário direto ao time → backend cria **pedido de entrada** que o capitão aprova.
- `leaveTeam` só limpa `currentUser.teamId` → backend encerra a associação (`leftAt`) e mantém o histórico.
- `deleteTeam` remove o time de todos os torneios → backend bloqueia se houver torneio `open`/`active` e faz soft delete.
- Qualquer membro logado podia inscrever o time → só o capitão.
- Qualquer usuário logado podia escrever no chat da partida → só participantes e admins.
- BYE marcado `COMPLETED` sem avançar o time e chave de grupos+mata-mata eternamente "A DEFINIR" → backend avança BYE e semeia o mata-mata pela classificação.
- Chave inferior preenchida por "primeira vaga livre" → backend define o destino do perdedor na geração (`loserNextMatchId`/`loserNextMatchSlot`).
- IDs como `user-${Date.now()}`, `REP-XXXX`, `tbd`, `bye-n`, `'system'`, `'me'` → cuid e `null`.
- Datas como string de exibição → `timestamptz` + ISO 8601.
- BYEs no fim da lista de sorteio (podia haver BYE × BYE) e pareamento consecutivo → semeadura padrão com BYEs nos melhores seeds. Dupla eliminação com 2 times tinha uma final inferior impossível → o perdedor da final superior vai direto para a grande final. Placar sem validação de formato e partidas de grupo com "vencedor" em placar empatado → validação por MD1/MD3/MD5 e sem empate.
- `updateTournament`/`deleteTournament` sem restrição de status → estrutura trava após o início ou com partidas; exclusão só antes de começar; status segue a máquina de estados. Banner por URL/data URL → só upload `tournament_banner`.

---

## 11. Mapa do domínio

Como as entidades de `src/types/index.ts`, `mockFriends.ts` e `FeedContext.tsx` do frontend viraram tabelas (fonte da verdade: `prisma/schema.prisma`). Princípio geral: **cada fato é guardado uma vez**. Nome, tag, logo, nickname e avatar ficam só em `User`/`Team`; as demais tabelas guardam IDs e a API monta os resumos por join. Estatísticas e listas derivadas são calculadas (e cacheadas quando caro), não armazenadas.

### Usuários e autenticação

- **`User`** ← `User`: `name`, `nickname` (citext, único), `knownAs`, `accountId` (ID in-game), `customUrl` (citext, único), `description`, `email` (citext, único), `passwordHash`, `avatarUrl`, `bannerUrl`, `socialLinks` (jsonb com os handles — formato `UserSocialLinks`, validado por Zod; CHECK garante objeto), `inGameRole` (`RIFLE | SNA`), `userType`, `accountActive`, `status` (último conhecido; presença real no Redis), `createdAt` (era `joinedAt`).
  - Não existem: `isAdmin` (derivado de `userType`), `role` (legado; papel é da `TeamMembership`), `teamId` (derivado da membership ativa).
  - Estatísticas: `matches`, `wins`, `losses` e `winRate` são **calculados** a partir das partidas `COMPLETED` (sem BYE) das inscrições em que o jogador estava escalado (`TournamentEntryPlayer`, lineup ou reserva) ou foi sorteado no MIX (`TournamentPlayerEntry.mixTeamEntryId`). Empate em grupo conta como partida, mas não como vitória nem derrota. `kdRatio`, `headshots` e `mvps` são colunas em `users`, editadas por admin (`PATCH /users/:id/stats`, com `AuditLog`) até existir uma fonte automática.
- **`Session`**: `userId`, `refreshTokenHash` (único), `userAgent`, `ip`, `expiresAt`, `revokedAt`, `lastUsedAt`.
- **`Upload`**: `ownerId`, `key` (único, `<kind>/<ownerId>/<uuid>.<ext>`), `url` (publicUrl), `kind` (`UploadKind`), `mimeType`, `size` declarados no presign. Criado no presign (antes do envio). Origem de toda URL de imagem gravada nas outras tabelas.

### Times

- **`Team`** ← `Team`: `name` e `tag` (citext, únicos entre times não excluídos), `logoUrl`, `bannerUrl`, `description`, `socialLinks` (jsonb), `maxMembers` (padrão 10), `captainId`, `createdAt`, `deletedAt`.
  - `captainId` espelha a membership ativa com role `CAPITAO`; os dois mudam juntos na mesma transação (índices parciais: um capitão ativo por time e um time ativo por capitão).
  - Não existem: `captainNickname`, `members`/`formerMembers`/`invites` (tabelas próprias), `history` (consulta sobre `TournamentResult`), `stats` (derivado; `points`/`titles` vêm do ranking).
- **`TeamMembership`** ← `TeamMember` + `FormerTeamMember`: `teamId`, `userId`, `role` (`CAPITAO | PLAYER | RESERVA | COACH`), `rosterSlot` (`LINEUP | RESERVA | FORA`), `joinedAt`, `leftAt`, `kickReason`.
  - Membros atuais = `leftAt` nulo; ex-membros = `leftAt` preenchido.
  - Sem cópias de `nickname`, `name`, `avatar`, `status`, `kd`, `inGameRole` (vêm do `User`).
  - Índice único parcial: um time ativo por usuário (`user_id WHERE left_at IS NULL`).
- **`TeamInvite`** ← `TeamInvite`: `teamId`, `userId`, `invitedById`, `status` (`RequestStatus`), `createdAt` (era `sentAt`), `respondedAt`. Um `PENDING` por `(teamId, userId)`.
- **`TeamJoinRequest`** (substitui o `requestJoinTeam` que entrava direto): `teamId`, `userId`, `status`, `createdAt`, `respondedAt`. Um `PENDING` por `(teamId, userId)`.

### Mapas

- **`GameMap`** ← `GameMap`: `name`, `nameKey` (único; minúsculas sem espaço/`_`/`-`, calculado pelo service), `imageUrl`, `active`. Mapas em uso não podem ser apagados (FK `Restrict`); desative com `active = false`.

### Torneios

- **`Tournament`** ← `Tournament`: `name`, `tag`, `description`, `bannerUrl`, `status`, `structure`, `groupFormat`, `knockoutFormat`, `finalFormat`, `winnersFinalFormat`/`losersFinalFormat` (nulos = usam `finalFormat`), `groupCount` (2–8), `qualifyPerGroup`, `startDate`/`endDate` (timestamptz; eram texto `"05 NOV 2026"`), `prizePool` (texto), `maxTeams`, `maxPlayers` (MIX), `server`, `championEntryId`, `createdById`.
  - `championEntryId` aponta para a **inscrição** campeã (não para `Team`), porque o campeão de um MIX não é um time cadastrado.
  - Não existem: `format` (legado; derivado de `knockoutFormat`), `phaseFormats` (viraram colunas), `firstPlacePrize`/`secondPlacePrize`/`thirdPlacePrize` (derivados das faixas 1, 2 e 3), `championTeam` (copiava nome/tag/logo), e as listas `registeredTeams`, `playerEntries`, `brackets`, `groups`, `matches`, `rules`, `mapIds` (tabelas abaixo).
- **`TournamentPrizeTier`** ← `TournamentPrizeTier`: `type` (`single | range`), `fromPlace`, `toPlace`, `reward` (texto), `points`. CHECK: `single` ⇒ `from = to`; `range` ⇒ `to > from`. Sobreposição de faixas validada no service.
- **`TournamentRuleTopic`** ← `TournamentRuleTopic`: `title`, `items text[]`, `order`.
- **`TournamentMap`** ← `Tournament.mapIds`: PK `(tournamentId, mapId)`, `order`.

### Inscrições

- **`TournamentTeamEntry`** ← `TournamentTeamRef` (e times sorteados do MIX): `tournamentId`, `teamId` (nulo só em MIX), `seed`, `confirmed`, `registeredAt`, `isMixTeam`. CHECK: `isMixTeam ⇔ teamId nulo`. Time MIX é exibido como `"MIX #<seed>"`.
  - Não existem: `name`, `tag`, `logo` (vêm do `Team`), `playersCount` (contagem de `TournamentEntryPlayer`), `lineupPlayerIds`/`reservePlayerIds` (tabela abaixo).
  - É o participante referenciado por partidas, grupos e resultados.
- **`TournamentEntryPlayer`** ← `lineupPlayerIds`/`reservePlayerIds`: PK `(entryId, userId)`, `tournamentId`, `slot` (`LINEUP | RESERVA`). Único `(tournamentId, userId)`: um jogador em uma inscrição por torneio. Snapshot da escalação, independente do elenco atual do time.
- **`TournamentPlayerEntry`** ← `TournamentPlayerEntry` (MIX): PK `(tournamentId, userId)`, `confirmed`, `registeredAt`, `mixTeamEntryId` (era `mixTeamId`). Sem `nickname`/`avatar`. É a **única** fonte do elenco de um time MIX: times sorteados não têm linhas em `TournamentEntryPlayer` (a API monta a `lineup` deles a partir de `mixPlayers`).
- **`TournamentResult`**: `tournamentId`, `entryId` (um por inscrição), `placement`, `prizeTierId`, `points`. Gravado ao finalizar o torneio (fato histórico). Alimenta o histórico do time (`TeamHistory` do frontend) e o ranking.

### Grupos e partidas

- **`TournamentGroup`** ← `TournamentGroup`: `name` (`GRUPO A`…), `order`. **`TournamentGroupTeam`**: PK `(groupId, entryId)`; cada inscrição em no máximo um grupo.
- `GroupStanding` **não é tabela**: classificação calculada por `tournament-engine/domain/standings.ts` a partir das partidas do grupo e cacheada no Redis.
- **`Match`** ← **`TournamentMatch` + `MatchBracketGame` unificados**:
  - `tournamentId`, `stage` (`GROUP | BRACKET`), `groupId` (só `GROUP`), `round` + `bracketSide` (só `BRACKET`; CHECK garante a coerência), `matchNumber` (único por torneio), `format`.
  - Lados só por ID: `team1EntryId`, `team2EntryId` (nulos = "A DEFINIR"), `team1Score`, `team2Score`, `winnerEntryId` (CHECK: é um dos dois lados). O `isWinner` de cada lado virou `winnerEntryId`.
  - Estado: `status`, `wo`, `isBye`, `scheduledAt` (nulo = "a definir"), `startedAt`, `completedAt`, `streamUrl`, `server`, `version` (lock otimista).
  - Grafo da chave gerado pelo engine: `nextMatchId` + `nextMatchSlot` (vencedor) e `loserNextMatchId` + `loserNextMatchSlot` (perdedor, dupla eliminação).
  - Chamado de admin: `adminCalledAt`, `adminCalledById`.
  - O `phase: string` do frontend virou `stage` + `groupId` + `round`; o rótulo (`phaseLabel`) é do frontend.
- **`MatchMap`** ← `MapVetoEntry` + `PlayedMapResult`: `matchId`, `mapId`, `order`, `status` (`AVAILABLE | BANNED_TEAM1 | BANNED_TEAM2 | PICKED | NOT_PLAYED`), `team1Score`/`team2Score` do mapa. Guarda `mapId`, nunca nome/imagem. O antigo `TournamentMatch.map` é derivado dos mapas `PICKED`.
- **`MatchEvidence`** ← `MatchEvidence`: `imageUrl`, `comment`, `uploadedById`, `createdAt`.
- **`MatchChatMessage`** ← `MatchChatMessage`: `userId` (nulo = sistema), `text`, `system`, `createdAt`. CHECK: `system ⇔ userId nulo`. Sem `nickname`/`avatar`/`isAdmin`.
- `RecentMatch` e `TeamMatchView` **não são tabelas**: são consultas sobre `Match` + `TournamentTeamEntry`. Estatísticas individuais (`kdRatio`, `headshots`, `mvps`) não têm fonte hoje; quando houver, entram numa tabela própria por partida.

### Social

- **`Friendship`** ← `ChatFriend` (`mockFriends.ts`): PK `(userAId, userBId)` com CHECK `userAId < userBId` (par único). O `ChatFriend.id` próprio (`friend-1`) some: o contato é o `userId`.
- **`FriendRequest`**: `fromId`, `toId`, `status`, `respondedAt`. Um `PENDING` por `(fromId, toId)`; o service impede pedido no sentido inverso já pendente.
- **`Conversation`** (`directKey` único `"<menorId>:<maiorId>"` para 1:1, `lastMessageAt`), **`ConversationParticipant`** (PK `(conversationId, userId)`, `lastReadAt`), **`DirectMessage`** ← `ChatMessage` (`senderId` era `fromId: 'me'`; `createdAt` era `time: "21:14"`).
- **`FeedPost`** ← `FeedPost`: `authorId`, `text` (≤ 1000), `linkPreviewId`, `deletedAt`. **`FeedPostImage`**: `url`, `order` 0–3.
- **`LinkPreview`** ← `FeedLink`: `url` (único, reaproveitado entre posts), `provider`, `kind`, `title`, `author`, `thumbnailUrl`, `embedUrl`, `vertical`, `fetchedAt`. Preenchido pelo job de preview.
- **`FeedPoll`** (PK `postId`, `endsAt`), **`FeedPollOption`** (`text` ≤ 40, `order` 0–3), **`FeedPollVote`** ← `voterIds` (PK `(postId, userId)`: um voto por enquete; FK composta garante opção da mesma enquete).
- **`FeedPostLike`** e **`FeedCommentLike`** ← `likedBy`: PK `(alvo, userId)`.
- **`FeedComment`** ← `FeedComment`: `postId`, `authorId`, `parentId` (sempre um comentário raiz do mesmo post — garantido no service), `text` (1–500). Apagar o comentário raiz apaga as respostas (cascade).
- Contadores (curtidas, comentários, votos) são `_count` nas consultas.

### Moderação, notificações, auditoria e ranking

- **`PlayerReport`** ← `PlayerReport`: `reporterId`, `reportedId` (CHECK: diferentes), `reason`, `description`, `evidenceUrl`, `status` (`pending | reviewed | dismissed`), `reviewedById`, `reviewedAt`, `resolutionNote`. Um `pending` por par denunciante/denunciado.
- **`Notification`**: `userId`, `type` (enum `NotificationType`), `payload` jsonb (só IDs; schema Zod por `type`), `readAt`.
- **`AuditLog`**: `actorId` (nulo = sistema), `action` (ex.: `user.type_changed`), `entity`, `entityId`, `metadata`. Toda ação administrativa (troca de tipo de conta, placar, W.O., finalização de torneio, moderação) grava uma linha.
- Ranking de times é **derivado**: pontos = soma de `TournamentResult.points` das inscrições do time; títulos = `placement = 1`; partidas e win rate vêm de `Match`. Cacheado no Redis e recalculado por job quando um torneio finaliza ou um placar muda.

---

## 12. Testes

- Toda feature nova vem com:
  - **testes unitários do service** (`*.service.spec.ts`, Prisma e dependências mockados, ex.: `jest-mock-extended`), cobrindo caminho feliz, cada erro do catálogo que o método pode lançar e as regras de permissão;
  - **pelo menos um teste e2e do fluxo principal** (`test/*.e2e-spec.ts`), subindo o app Fastify real (`app.inject()` ou supertest) contra Postgres/Redis de teste, verificando status, corpo e o formato de erro.
- Funções de `tournament-engine/domain` têm testes de tabela exaustivos (tamanhos de chave 2–16 incluindo BYEs, eliminação única e dupla, grupos, sorteio MIX com RNG fixo, empate/W.O., definição de campeão).
- Políticas de autorização (`canAssignUserType`, rank de `UserType`, capitão/participante) têm teste cobrindo **todas** as combinações.
- Mocks compartilhados entre specs de um módulo ficam em `<módulo>/test-helpers.ts` (excluído do build). Use `jest.resetAllMocks()` (não `clearAllMocks`) no `beforeEach`, para que `mockRejectedValue` de um teste não vaze para o próximo.
- Testes são determinísticos: `Clock` e RNG injetados; nada de `setTimeout` real ou dependência de ordem entre testes. Cada e2e limpa/isola o banco (schema por worker ou truncate entre suítes).
- Factories de teste em `test/utils/` (não reutilize o seed nos testes).

---

## 13. Ao finalizar uma tarefa

Rode, nesta ordem, e corrija tudo o que falhar antes de considerar a tarefa concluída:

```
npm run lint
npm run typecheck
npm test
npm run test:e2e        # se tocou em controller, schema do Prisma, auth ou fluxo de torneio
```

Checklist adicional:

- [ ] Endpoint novo/alterado documentado no Swagger (request, response e erros).
- [ ] Erros novos adicionados ao catálogo com mensagem em português.
- [ ] Mudança no `schema.prisma` com migration gerada e `prisma validate` ok; seed ainda roda.
- [ ] `.env.example` atualizado se houver variável nova.
- [ ] Nenhuma regra de torneio, placar, lineup ou permissão dependente de dado vindo do cliente.
- [ ] Nenhum dado duplicado entre tabelas fora das exceções documentadas.
