import type {
  InGameRole,
  MatchMapStatus,
  Prisma,
  RosterSlot,
  TeamRole,
  UserStatus,
  UserType,
} from '../../src/generated/prisma/client';
import {
  isExternalUrl,
  linkBracket,
  matchFormatFor,
  normalizeMapName,
  parseMockDate,
  requireMockDate,
  sideOf,
  singleElimPlacements,
  teamLogoFallback,
  timeOfDayBefore,
  uniqueNickname,
  userAvatarFallback,
  type BracketGameRef,
  type PhaseFormats,
} from './convert';
import type {
  FrontendMocksSnapshot,
  MockBracketGame,
  MockBracketRound,
  MockSocialLinks,
  MockTeamRole,
  MockTournament,
  MockTournamentMatch,
  MockUserStatus,
} from './frontend-mocks.types';

export const SEED_PASSWORD = 'senha123';

type Tx = Prisma.TransactionClient;

export interface SeedOptions {
  now: Date;
  /** Hash argon2id de SEED_PASSWORD, aplicado a todos os usuários. */
  passwordHash: string;
  /** Avisos sobre inconsistências dos mocks que o seed corrigiu ou ignorou. */
  warn: (message: string) => void;
}

const BRACKET_ROUNDS: readonly MockBracketRound[] = [
  'OITAVAS',
  'QUARTAS',
  'SEMIFINAL',
  'FINAL',
  'LB_R1',
  'LB_R2',
  'LB_R3',
  'LB_R4',
  'LB_R5',
  'LB_R6',
  'LB_FINAL',
  'GRAND_FINAL',
];

const isBracketRound = (value: string): value is MockBracketRound =>
  (BRACKET_ROUNDS as readonly string[]).includes(value);

const isPlaceholderTeam = (id: string): boolean =>
  !id || id === 'tbd' || id.startsWith('tbd-') || id.startsWith('bye-');

const toUserStatus = (status: MockUserStatus | undefined): UserStatus =>
  status === 'in-game' ? 'in_game' : (status ?? 'offline');

const toTeamRole = (role: MockTeamRole): TeamRole => (role === 'CAPITÃO' ? 'CAPITAO' : role);

/** Porta de getRosterSlot (rosterHelpers.ts do frontend). */
const rosterSlotFor = (role: MockTeamRole, slot: RosterSlot | undefined): RosterSlot => {
  if (slot) return slot;
  if (role === 'RESERVA') return 'RESERVA';
  if (role === 'CAPITÃO' || role === 'PLAYER') return 'LINEUP';
  return 'FORA';
};

const parseKd = (kd: string | undefined): number | undefined => {
  const value = Number(kd);
  return kd && Number.isFinite(value) ? value : undefined;
};

const emailFor = (nickname: string): string =>
  `${nickname.toLowerCase().replace(/[^a-z0-9._-]/g, '')}@suddenattack.local`;

const json = (value: MockSocialLinks | undefined): Prisma.InputJsonObject | undefined =>
  value && Object.keys(value).length > 0 ? value : undefined;

// ---------------------------------------------------------------------------------------
// Usuários: os mocks só têm 6 em MOCK_USERS; o resto aparece em times, convites, MIX e amigos.
// ---------------------------------------------------------------------------------------

interface UserDraft {
  mockId: string;
  nickname: string;
  name?: string;
  email?: string;
  avatars: string[];
  banner?: string;
  inGameRole?: InGameRole;
  status?: MockUserStatus;
  joinedAt?: string;
  knownAs?: string;
  accountId?: string;
  customUrl?: string;
  description?: string;
  socialLinks?: MockSocialLinks;
  userType?: UserType;
  accountActive?: boolean;
  kdRatio?: number;
  headshots?: number;
  mvps?: number;
}

function collectUsers(snapshot: FrontendMocksSnapshot): UserDraft[] {
  const drafts = new Map<string, UserDraft>();
  const merge = (
    mockId: string,
    data: Omit<Partial<UserDraft>, 'avatars' | 'mockId'> & { nickname: string; avatar?: string },
  ) => {
    let draft = drafts.get(mockId);
    if (!draft) {
      draft = { mockId, nickname: data.nickname, avatars: [] };
      drafts.set(mockId, draft);
    }
    const { avatar, ...fields } = data;
    for (const [key, value] of Object.entries(fields) as [keyof typeof fields, unknown][]) {
      if (value !== undefined && draft[key] === undefined) {
        (draft as unknown as Record<string, unknown>)[key] = value;
      }
    }
    if (avatar) draft.avatars.push(avatar);
  };

  for (const u of snapshot.users) {
    merge(u.id, {
      nickname: u.nickname,
      name: u.name,
      email: u.email,
      avatar: u.avatar,
      banner: u.banner,
      inGameRole: u.inGameRole,
      status: u.status,
      joinedAt: u.joinedAt,
      knownAs: u.knownAs,
      accountId: u.accountId,
      customUrl: u.customUrl,
      description: u.description,
      socialLinks: u.socialLinks,
      userType: u.userType,
      accountActive: u.accountActive,
      kdRatio: u.stats?.kdRatio,
      headshots: u.stats?.headshots,
      mvps: u.stats?.mvps,
    });
  }
  for (const team of snapshot.teams) {
    for (const m of team.members) {
      merge(m.userId, {
        nickname: m.nickname,
        name: m.name,
        avatar: m.avatar,
        inGameRole: m.inGameRole,
        status: m.status,
        joinedAt: m.joinedDate,
        kdRatio: parseKd(m.kd),
      });
    }
    for (const m of team.formerMembers ?? []) {
      merge(m.userId, {
        nickname: m.nickname,
        name: m.name,
        avatar: m.avatar,
        joinedAt: m.joinedDate,
      });
    }
    for (const invite of team.invites ?? []) {
      merge(invite.userId, { nickname: invite.nickname, avatar: invite.avatar });
    }
  }
  for (const tournament of snapshot.tournaments) {
    for (const p of tournament.playerEntries ?? []) {
      merge(p.userId, { nickname: p.nickname, avatar: p.avatar });
    }
  }
  for (const friend of snapshot.friends) {
    if (!friend.userId) continue;
    merge(friend.userId, {
      nickname: friend.nickname,
      name: friend.name,
      avatar: friend.avatar,
      status: friend.status,
    });
  }
  return [...drafts.values()];
}

/** Primeira URL externa entre as fontes; assets locais do frontend viram avatar gerado. */
function avatarFor(draft: UserDraft, nickname: string): string | null {
  const external = draft.avatars.find(isExternalUrl);
  if (external) return external;
  return draft.avatars.length > 0 ? userAvatarFallback(nickname) : null;
}

// ---------------------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------------------

export interface SeedSummary {
  users: number;
  teams: number;
  memberships: number;
  maps: number;
  tournaments: number;
  entries: number;
  matches: number;
  friendships: number;
  directMessages: number;
  feedPosts: number;
}

export async function seedDatabase(
  tx: Tx,
  snapshot: FrontendMocksSnapshot,
  options: SeedOptions,
): Promise<SeedSummary> {
  const { now, passwordHash, warn } = options;

  await truncateAll(tx);

  // --- Usuários ------------------------------------------------------------------------
  const userIds = new Map<string, string>();
  const userIdByNickname = new Map<string, string>();
  const takenNicknames = new Set<string>();
  const drafts = collectUsers(snapshot);

  for (const [index, draft] of drafts.entries()) {
    const nickname = uniqueNickname(draft.nickname, takenNicknames);
    if (nickname !== draft.nickname) {
      warn(
        `Nickname "${draft.nickname}" repetido (${draft.mockId}) foi gravado como "${nickname}".`,
      );
    }
    const user = await tx.user.create({
      data: {
        name: draft.name ?? draft.nickname,
        nickname,
        email: (draft.email ?? emailFor(nickname)).toLowerCase(),
        passwordHash,
        avatarUrl: avatarFor(draft, nickname),
        bannerUrl: isExternalUrl(draft.banner) ? draft.banner : null,
        socialLinks: json(draft.socialLinks),
        inGameRole: draft.inGameRole ?? null,
        // O primeiro usuário dos mocks é o "usuário logado" do protótipo.
        userType: index === 0 ? 'admin_master' : (draft.userType ?? 'player'),
        accountActive: draft.accountActive ?? true,
        status: toUserStatus(draft.status),
        knownAs: draft.knownAs ?? null,
        accountId: draft.accountId ?? null,
        customUrl: draft.customUrl?.toLowerCase() ?? null,
        description: draft.description ?? null,
        kdRatio: draft.kdRatio ?? 0,
        headshots: draft.headshots ?? 0,
        mvps: draft.mvps ?? 0,
        createdAt: parseMockDate(draft.joinedAt, { now }) ?? now,
      },
    });
    userIds.set(draft.mockId, user.id);
    userIdByNickname.set(draft.nickname.toLowerCase(), user.id);
  }
  const adminId = userIds.get(drafts[0]!.mockId)!;
  const userId = (mockId: string, context: string): string | undefined => {
    const id = userIds.get(mockId);
    if (!id) warn(`${context}: usuário "${mockId}" não existe nos mocks; ignorado.`);
    return id;
  };

  // --- Mapas ---------------------------------------------------------------------------
  const mapIds = new Map<string, string>();
  const mapIdByKey = new Map<string, string>();
  for (const map of snapshot.maps) {
    const created = await tx.gameMap.create({
      data: { name: map.name, nameKey: normalizeMapName(map.name), imageUrl: map.image },
    });
    mapIds.set(map.id, created.id);
    mapIdByKey.set(created.nameKey, created.id);
  }
  const mapIdByName = (name: string, context: string): string | undefined => {
    const id = mapIdByKey.get(normalizeMapName(name));
    if (!id) warn(`${context}: mapa "${name}" não está no catálogo; ignorado.`);
    return id;
  };

  // --- Times ---------------------------------------------------------------------------
  const teamIds = new Map<string, string>();
  for (const team of snapshot.teams) {
    const captainId = userIds.get(team.captainId);
    if (!captainId) throw new Error(`Time ${team.id}: capitão ${team.captainId} não encontrado.`);

    const created = await tx.team.create({
      data: {
        name: team.name,
        tag: team.tag.toUpperCase(),
        logoUrl: isExternalUrl(team.logo) ? team.logo : teamLogoFallback(team.name),
        bannerUrl: isExternalUrl(team.banner) ? team.banner : null,
        description: team.description || null,
        socialLinks: json(team.socialLinks),
        maxMembers: team.maxMembers,
        captainId,
        createdAt: parseMockDate(team.createdAt, { now }) ?? now,
      },
    });
    teamIds.set(team.id, created.id);

    const members = team.members.map((m) => {
      let role = toTeamRole(m.role);
      if (m.userId === team.captainId) role = 'CAPITAO';
      else if (role === 'CAPITAO') {
        warn(
          `Time ${team.id}: ${m.nickname} marcado como capitão sem ser o captainId; virou PLAYER.`,
        );
        role = 'PLAYER';
      }
      return {
        teamId: created.id,
        userId: userIds.get(m.userId)!,
        role,
        rosterSlot: rosterSlotFor(m.role, m.rosterSlot),
        joinedAt: parseMockDate(m.joinedDate, { now }) ?? now,
      };
    });
    if (!team.members.some((m) => m.userId === team.captainId)) {
      warn(`Time ${team.id}: capitão fora da lista de membros; adicionado.`);
      members.push({
        teamId: created.id,
        userId: captainId,
        role: 'CAPITAO',
        rosterSlot: 'LINEUP',
        joinedAt: created.createdAt,
      });
    }
    const former = (team.formerMembers ?? []).map((m) => ({
      teamId: created.id,
      userId: userIds.get(m.userId)!,
      role: toTeamRole(m.role) === 'CAPITAO' ? ('PLAYER' as const) : toTeamRole(m.role),
      rosterSlot: 'FORA' as const,
      joinedAt: requireMockDate(m.joinedDate, { now }),
      leftAt: requireMockDate(m.leftDate, { now }),
      kickReason: m.kickReason ?? null,
    }));
    await tx.teamMembership.createMany({ data: [...members, ...former] });

    const invites = (team.invites ?? []).flatMap((invite) => {
      const invitedUser = userId(invite.userId, `Convite ${invite.id}`);
      return invitedUser
        ? [
            {
              teamId: created.id,
              userId: invitedUser,
              invitedById: captainId,
              createdAt: parseMockDate(invite.sentAt, { now }) ?? now,
            },
          ]
        : [];
    });
    if (invites.length > 0) await tx.teamInvite.createMany({ data: invites });
  }

  // --- Torneios ------------------------------------------------------------------------
  let matchCount = 0;
  let entryCount = 0;
  const defaultedLineups = { count: 0 };
  const teamRosters = new Map(
    snapshot.teams.map((team) => {
      const slotOf = (m: (typeof team.members)[number]) => rosterSlotFor(m.role, m.rosterSlot);
      return [
        team.id,
        {
          lineup: team.members
            .filter((m) => slotOf(m) === 'LINEUP')
            .slice(0, 5)
            .map((m) => m.userId),
          reserve: team.members
            .filter((m) => slotOf(m) === 'RESERVA')
            .slice(0, 2)
            .map((m) => m.userId),
        },
      ];
    }),
  );
  for (const tournament of snapshot.tournaments) {
    const counts = await seedTournament(tx, tournament, {
      now,
      warn,
      adminId,
      userIds,
      userIdByNickname,
      teamIds,
      mapIds,
      mapIdByName,
      userId,
      teamRosters,
      defaultedLineups,
    });
    matchCount += counts.matches;
    entryCount += counts.entries;
  }
  if (defaultedLineups.count > 0) {
    warn(
      `${defaultedLineups.count} inscrições sem escalação nos mocks receberam o elenco atual do time.`,
    );
  }

  // --- Amigos e mensagens diretas (do ponto de vista do primeiro usuário, o "me") -------
  const friendUserIds = new Map<string, string>();
  let friendships = 0;
  for (const friend of snapshot.friends) {
    if (!friend.userId) continue;
    const friendId = userIds.get(friend.userId);
    if (!friendId || friendId === adminId) continue;
    friendUserIds.set(friend.id, friendId);
    const [userAId, userBId] = [adminId, friendId].sort() as [string, string];
    await tx.friendship.create({ data: { userAId, userBId } });
    friendships += 1;
  }

  let directMessages = 0;
  for (const [friendKey, messages] of Object.entries(snapshot.chats)) {
    const friendId = friendUserIds.get(friendKey);
    if (!friendId || messages.length === 0) {
      warn(`Conversa "${friendKey}" sem amigo correspondente; ignorada.`);
      continue;
    }
    const pair = [adminId, friendId].sort() as [string, string];
    const rows = messages.map((m) => ({
      senderId: m.fromId === 'me' ? adminId : friendId,
      text: m.text,
      createdAt: timeOfDayBefore(m.time, now),
    }));
    const last = rows.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
    const conversation = await tx.conversation.create({
      data: {
        directKey: pair.join(':'),
        lastMessageAt: last.createdAt,
        participants: {
          create: pair.map((id) => ({
            userId: id,
            // Quem mandou a última mensagem já leu tudo; o outro tem mensagens não lidas.
            lastReadAt: id === last.senderId ? last.createdAt : null,
          })),
        },
      },
    });
    await tx.directMessage.createMany({
      data: rows.map((row) => ({ ...row, conversationId: conversation.id })),
    });
    directMessages += rows.length;
  }

  // --- Feed ----------------------------------------------------------------------------
  // Datas do feed são relativas ("há 52 min"): desloca do instante da exportação para agora.
  const shift = now.getTime() - Date.parse(snapshot.exportedAt);
  const shifted = (iso: string) => new Date(Date.parse(iso) + shift);
  const linkPreviewIds = new Map<string, string>();
  let feedPosts = 0;

  for (const post of snapshot.feed) {
    const authorId = userId(post.authorId, `Post ${post.id}`);
    if (!authorId) continue;
    const createdAt = shifted(post.createdAt);

    let linkPreviewId: string | undefined;
    if (post.link) {
      linkPreviewId = linkPreviewIds.get(post.link.url);
      if (!linkPreviewId) {
        const preview = await tx.linkPreview.create({
          data: {
            url: post.link.url,
            provider: post.link.provider,
            kind: post.link.kind,
            title: post.link.title,
            author: post.link.author ?? null,
            thumbnailUrl: post.link.thumbnail ?? null,
            embedUrl: post.link.embedUrl ?? null,
            vertical: post.link.vertical ?? false,
            fetchedAt: createdAt,
          },
        });
        linkPreviewId = preview.id;
        linkPreviewIds.set(post.link.url, preview.id);
      }
    }

    const created = await tx.feedPost.create({
      data: {
        authorId,
        text: post.text,
        linkPreviewId: linkPreviewId ?? null,
        createdAt,
        images: {
          create: post.images
            .filter(isExternalUrl)
            .slice(0, 4)
            .map((url, order) => ({ url, order })),
        },
      },
    });
    feedPosts += 1;

    if (post.poll) {
      await tx.feedPoll.create({
        data: { postId: created.id, endsAt: shifted(post.poll.endsAt) },
      });
      const voted = new Set<string>();
      for (const [order, option] of post.poll.options.entries()) {
        const createdOption = await tx.feedPollOption.create({
          data: { postId: created.id, text: option.text, order },
        });
        const votes = option.voterIds.flatMap((voterMockId) => {
          const voterId = userIds.get(voterMockId);
          if (!voterId || voted.has(voterId)) return [];
          voted.add(voterId);
          return [{ postId: created.id, userId: voterId, optionId: createdOption.id, createdAt }];
        });
        if (votes.length > 0) await tx.feedPollVote.createMany({ data: votes });
      }
    }

    const likes = post.likedBy.flatMap((id) => {
      const likerId = userIds.get(id);
      return likerId ? [{ postId: created.id, userId: likerId, createdAt }] : [];
    });
    if (likes.length > 0) await tx.feedPostLike.createMany({ data: likes });

    // Respostas têm um nível: resposta de resposta é anexada à raiz (regra do FeedContext).
    const commentIds = new Map<string, string>();
    const rootOf = new Map(post.comments.map((c) => [c.id, c.parentId]));
    const ordered = [...post.comments].sort((a, b) => Number(!!a.parentId) - Number(!!b.parentId));
    for (const comment of ordered) {
      const commentAuthor = userId(comment.authorId, `Comentário ${comment.id}`);
      if (!commentAuthor) continue;
      const parentMockId = comment.parentId
        ? (rootOf.get(comment.parentId) ?? comment.parentId)
        : undefined;
      const createdComment = await tx.feedComment.create({
        data: {
          postId: created.id,
          authorId: commentAuthor,
          parentId: parentMockId ? (commentIds.get(parentMockId) ?? null) : null,
          text: comment.text,
          createdAt: shifted(comment.createdAt),
        },
      });
      commentIds.set(comment.id, createdComment.id);
      const commentLikes = comment.likedBy.flatMap((id) => {
        const likerId = userIds.get(id);
        return likerId ? [{ commentId: createdComment.id, userId: likerId }] : [];
      });
      if (commentLikes.length > 0) await tx.feedCommentLike.createMany({ data: commentLikes });
    }
  }

  return {
    users: drafts.length,
    teams: teamIds.size,
    memberships: await tx.teamMembership.count(),
    maps: mapIds.size,
    tournaments: snapshot.tournaments.length,
    entries: entryCount,
    matches: matchCount,
    friendships,
    directMessages,
    feedPosts,
  };
}

/** Limpa todas as tabelas do schema (menos o histórico de migrations). */
async function truncateAll(tx: Tx): Promise<void> {
  const tables = await tx.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  await tx.$executeRawUnsafe(
    `TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} CASCADE`,
  );
}

// ---------------------------------------------------------------------------------------
// Torneio: inscrições, grupos, partidas (com o grafo da chave) e resultados
// ---------------------------------------------------------------------------------------

interface TournamentContext {
  now: Date;
  warn: (message: string) => void;
  adminId: string;
  userIds: Map<string, string>;
  userIdByNickname: Map<string, string>;
  teamIds: Map<string, string>;
  mapIds: Map<string, string>;
  mapIdByName: (name: string, context: string) => string | undefined;
  userId: (mockId: string, context: string) => string | undefined;
  /** Elenco atual de cada time (mock id): usado quando a inscrição não traz escalação. */
  teamRosters: Map<string, { lineup: string[]; reserve: string[] }>;
  /** Quantas inscrições receberam a escalação padrão. */
  defaultedLineups: { count: number };
}

type UnifiedMatch =
  | { kind: 'group'; mock: MockTournamentMatch; groupId: string }
  | { kind: 'bracket'; mock: MockBracketGame | MockTournamentMatch; round: MockBracketRound };

async function seedTournament(
  tx: Tx,
  t: MockTournament,
  ctx: TournamentContext,
): Promise<{ matches: number; entries: number }> {
  const { now, warn } = ctx;
  const startDate = requireMockDate(t.startDate, { now });
  const year = new Date(startDate.getTime() - 3 * 3_600_000).getUTCFullYear();
  const structure = t.structure ?? 'single_elim';
  const isMix = structure === 'mix_single_elim';
  const isDoubleElim = structure === 'double_elim' || structure === 'groups_double_elim';
  const formats: PhaseFormats = {
    groupFormat: t.phaseFormats?.groups ?? 'MD1',
    knockoutFormat: t.phaseFormats?.knockout ?? t.format ?? 'MD3',
    finalFormat: t.phaseFormats?.final ?? 'MD5',
    winnersFinalFormat: t.phaseFormats?.winnersFinal ?? null,
    losersFinalFormat: t.phaseFormats?.losersFinal ?? null,
  };

  const tournament = await tx.tournament.create({
    data: {
      name: t.name,
      tag: t.tag,
      description: t.description || null,
      bannerUrl: isExternalUrl(t.banner) ? t.banner : null,
      status: t.status,
      structure,
      ...formats,
      groupCount: t.groupCount ?? null,
      qualifyPerGroup: t.qualifyPerGroup ?? null,
      startDate,
      endDate: requireMockDate(t.endDate, { now }),
      prizePool: t.prizePool || null,
      maxTeams: t.maxTeams,
      maxPlayers: t.maxPlayers ?? null,
      server: t.server || null,
      createdById: ctx.adminId,
    },
  });
  const tournamentId = tournament.id;

  // Premiação: prizeTiers quando existe; senão, 1º/2º/3º lugar dos campos legados.
  const tierInputs =
    t.prizeTiers && t.prizeTiers.length > 0
      ? t.prizeTiers.map((tier) => ({
          type: tier.type,
          fromPlace: tier.from,
          toPlace: tier.to,
          reward: tier.reward,
          points: tier.points ?? 0,
        }))
      : [t.firstPlacePrize, t.secondPlacePrize, t.thirdPlacePrize].flatMap((reward, i) =>
          reward
            ? [{ type: 'single' as const, fromPlace: i + 1, toPlace: i + 1, reward, points: 0 }]
            : [],
        );
  const tiers = [];
  for (const tier of tierInputs) {
    tiers.push(await tx.tournamentPrizeTier.create({ data: { tournamentId, ...tier } }));
  }

  if (t.rules.length > 0) {
    await tx.tournamentRuleTopic.createMany({
      data: t.rules.map((rule, order) => ({
        tournamentId,
        title: rule.title,
        items: rule.items,
        order,
      })),
    });
  }

  const pool = (t.mapIds ?? []).flatMap((mockMapId, order) => {
    const mapId = ctx.mapIds.get(mockMapId);
    return mapId ? [{ tournamentId, mapId, order }] : [];
  });
  if (pool.length > 0) await tx.tournamentMap.createMany({ data: pool });

  // Inscrições
  const entryIds = new Map<string, string>();
  const refs = new Map(t.registeredTeams.map((ref) => [ref.id, ref]));
  const ensureEntry = async (teamMockId: string, context: string): Promise<string> => {
    const existing = entryIds.get(teamMockId);
    if (existing) return existing;
    const ref = refs.get(teamMockId);
    if (!ref)
      warn(
        `Torneio ${t.id}: ${context} cita ${teamMockId}, que não está inscrito; inscrição criada.`,
      );
    const teamId = ctx.teamIds.get(teamMockId);
    if (!teamId && !isMix) throw new Error(`Torneio ${t.id}: time ${teamMockId} não existe.`);
    const entry = await tx.tournamentTeamEntry.create({
      data: {
        tournamentId,
        teamId: teamId ?? null,
        isMixTeam: !teamId,
        seed: ref?.seed ?? null,
        confirmed: ref ? ref.confirmed !== false : true,
        registeredAt: parseMockDate(ref?.registeredAt, { now }) ?? now,
      },
    });
    entryIds.set(teamMockId, entry.id);
    return entry.id;
  };

  for (const ref of t.registeredTeams) {
    const entryId = await ensureEntry(ref.id, 'inscrição');
    // Times sorteados do MIX não têm escalação própria: o elenco vem de mixTeamEntryId.
    if (isMix && !ctx.teamIds.has(ref.id)) continue;
    // Os mocks só trazem escalação em parte das inscrições; nas demais vale o elenco atual do
    // time (até 5 na lineup e 2 reservas), como o modal de inscrição do frontend pré-preenche.
    const declared = ref.lineupPlayerIds !== undefined || ref.reservePlayerIds !== undefined;
    const roster = declared
      ? { lineup: ref.lineupPlayerIds ?? [], reserve: ref.reservePlayerIds ?? [] }
      : (ctx.teamRosters.get(ref.id) ?? { lineup: [], reserve: [] });
    if (!declared && roster.lineup.length > 0) ctx.defaultedLineups.count += 1;
    const lineup = [
      ...roster.lineup.map((id) => ({ id, slot: 'LINEUP' as const })),
      ...roster.reserve.map((id) => ({ id, slot: 'RESERVA' as const })),
    ].flatMap(({ id, slot }) => {
      const player = ctx.userId(id, `Torneio ${t.id}, escalação de ${ref.id}`);
      return player ? [{ entryId, tournamentId, userId: player, slot }] : [];
    });
    if (lineup.length > 0) await tx.tournamentEntryPlayer.createMany({ data: lineup });
  }

  const playerEntries = (t.playerEntries ?? []).flatMap((p) => {
    const player = ctx.userId(p.userId, `Torneio ${t.id}, inscrição MIX`);
    return player
      ? [
          {
            tournamentId,
            userId: player,
            confirmed: p.confirmed,
            registeredAt: parseMockDate(p.registeredAt, { now }) ?? now,
            mixTeamEntryId: p.mixTeamId ? (entryIds.get(p.mixTeamId) ?? null) : null,
          },
        ]
      : [];
  });
  if (playerEntries.length > 0) await tx.tournamentPlayerEntry.createMany({ data: playerEntries });

  // Grupos (a classificação não é gravada: é calculada a partir das partidas)
  const groupIdByName = new Map<string, string>();
  const groupIdByTeam = new Map<string, string>();
  for (const [order, group] of (t.groups ?? []).entries()) {
    const created = await tx.tournamentGroup.create({
      data: { tournamentId, name: group.name, order },
    });
    groupIdByName.set(group.name, created.id);
    for (const standing of group.standings) {
      const entryId = await ensureEntry(standing.teamId, group.name);
      await tx.tournamentGroupTeam.create({ data: { groupId: created.id, entryId } });
      groupIdByTeam.set(standing.teamId, created.id);
    }
  }

  // Partidas: TournamentMatch (grupos) e MatchBracketGame (chave) viram Match.
  const unified: UnifiedMatch[] = [];
  for (const match of [...(t.matches ?? [])].sort((a, b) => a.matchNumber - b.matchNumber)) {
    if (isBracketRound(match.phase)) {
      unified.push({ kind: 'bracket', mock: match, round: match.phase });
      continue;
    }
    let groupId = groupIdByName.get(match.phase);
    if (!groupId) {
      groupId = groupIdByTeam.get(match.team1.id) ?? groupIdByTeam.get(match.team2.id);
      if (!groupId) throw new Error(`Torneio ${t.id}: partida ${match.id} sem grupo.`);
      warn(
        `Torneio ${t.id}: partida ${match.id} ("${match.phase}") associada ao grupo de ${match.team1.id}.`,
      );
    }
    unified.push({ kind: 'group', mock: match, groupId });
  }
  const bracketGames = [...t.brackets].sort(
    (a, b) =>
      BRACKET_ROUNDS.indexOf(a.round) - BRACKET_ROUNDS.indexOf(b.round) ||
      a.matchNumber - b.matchNumber,
  );
  for (const game of bracketGames) unified.push({ kind: 'bracket', mock: game, round: game.round });

  const matchIds = new Map<string, string>();
  const bracketRefs: BracketGameRef[] = [];
  for (const [index, item] of unified.entries()) {
    const { mock } = item;
    const sideEntry = async (teamMockId: string) =>
      isPlaceholderTeam(teamMockId) ? null : ensureEntry(teamMockId, `partida ${mock.id}`);
    const team1EntryId = await sideEntry(mock.team1.id);
    const team2EntryId = await sideEntry(mock.team2.id);
    const winnerEntryId = mock.team1.isWinner
      ? team1EntryId
      : mock.team2.isWinner
        ? team2EntryId
        : null;
    const isBye =
      mock.status === 'COMPLETED' && (team1EntryId === null) !== (team2EntryId === null);
    const bracketSide =
      item.kind === 'bracket'
        ? sideOf({
            round: item.round,
            bracketSide: 'bracketSide' in mock ? mock.bracketSide : undefined,
          })
        : null;
    const declaredFormat = 'format' in mock ? mock.format : undefined;
    const format =
      declaredFormat === 'MD1' || declaredFormat === 'MD3' || declaredFormat === 'MD5'
        ? declaredFormat
        : matchFormatFor(
            formats,
            isDoubleElim,
            item.kind === 'group' ? { stage: 'GROUP' } : { stage: 'BRACKET', round: item.round },
          );

    const created = await tx.match.create({
      data: {
        tournamentId,
        stage: item.kind === 'group' ? 'GROUP' : 'BRACKET',
        groupId: item.kind === 'group' ? item.groupId : null,
        round: item.kind === 'bracket' ? item.round : null,
        bracketSide,
        matchNumber: index + 1,
        team1EntryId,
        team2EntryId,
        team1Score: mock.team1.score,
        team2Score: mock.team2.score,
        winnerEntryId,
        status: mock.status,
        wo: 'wo' in mock ? Boolean(mock.wo) : false,
        isBye,
        scheduledAt: parseMockDate(mock.date, { now, year }),
        streamUrl: 'streamUrl' in mock ? (mock.streamUrl ?? null) : null,
        server: 'server' in mock ? (mock.server ?? null) : null,
        format,
        adminCalledAt: mock.adminCalled
          ? (parseMockDate(mock.adminCalledAt, { now, year }) ?? now)
          : null,
        adminCalledById: mock.adminCalledBy
          ? (ctx.userIdByNickname.get(mock.adminCalledBy.toLowerCase()) ?? null)
          : null,
      },
    });
    matchIds.set(mock.id, created.id);

    if (item.kind === 'bracket') {
      bracketRefs.push({
        id: mock.id,
        round: item.round,
        bracketSide: bracketSide ?? undefined,
        matchNumber: index + 1,
        team1Id: isPlaceholderTeam(mock.team1.id) ? null : mock.team1.id,
        team2Id: isPlaceholderTeam(mock.team2.id) ? null : mock.team2.id,
        winnerId: mock.team1.isWinner ? mock.team1.id : mock.team2.isWinner ? mock.team2.id : null,
      });
    }

    await seedMatchDetails(tx, mock, created.id, { ...ctx, year });
  }

  for (const [mockId, link] of linkBracket(bracketRefs)) {
    await tx.match.update({
      where: { id: matchIds.get(mockId)! },
      data: { nextMatchId: matchIds.get(link.nextMatchId)!, nextMatchSlot: link.slot },
    });
  }

  // Campeão e colocações (alimentam histórico do time e ranking)
  if (t.championTeam) {
    const championEntryId = await ensureEntry(t.championTeam.id, 'championTeam');
    await tx.tournament.update({ where: { id: tournamentId }, data: { championEntryId } });

    if (isDoubleElim) {
      warn(`Torneio ${t.id}: colocações de dupla eliminação não são derivadas pelo seed.`);
    } else {
      for (const [teamMockId, placement] of singleElimPlacements(bracketRefs)) {
        const tier = tiers.find((x) => x.fromPlace <= placement && placement <= x.toPlace);
        await tx.tournamentResult.create({
          data: {
            tournamentId,
            entryId: entryIds.get(teamMockId)!,
            placement,
            prizeTierId: tier?.id ?? null,
            points: tier?.points ?? 0,
          },
        });
      }
    }
  }

  return { matches: unified.length, entries: entryIds.size };
}

async function seedMatchDetails(
  tx: Tx,
  mock: MockBracketGame | MockTournamentMatch,
  matchId: string,
  ctx: TournamentContext & { year: number },
): Promise<void> {
  const { now, year, warn } = ctx;
  const context = `Partida ${mock.id}`;

  // Mapas: mapas jogados > mapa único da partida de grupo > veto.
  const maps: {
    mapId: string;
    order: number;
    status: MatchMapStatus;
    s1: number | null;
    s2: number | null;
  }[] = [];
  if (mock.playedMaps?.length) {
    for (const played of mock.playedMaps) {
      if (played.status === 'VETO') {
        warn(`${context}: mapa vetado "${played.map}" sem indicação do time; ignorado.`);
        continue;
      }
      const mapId = ctx.mapIdByName(played.map, context);
      if (mapId) {
        maps.push({
          mapId,
          order: played.order,
          status: played.status,
          s1: played.team1Score,
          s2: played.team2Score,
        });
      }
    }
  } else if ('map' in mock && mock.map) {
    const mapId = ctx.mapIdByName(mock.map, context);
    if (mapId) {
      maps.push({ mapId, order: 1, status: 'PICKED', s1: mock.team1.score, s2: mock.team2.score });
    }
  } else if ('mapVeto' in mock && mock.mapVeto?.length) {
    // Só as decisões viram linha (mapa sem linha = disponível); a ordem do mock vira a sequência.
    for (const veto of mock.mapVeto) {
      if (veto.status === 'AVAILABLE') continue;
      const mapId = ctx.mapIdByName(veto.map, context);
      if (mapId) {
        maps.push({ mapId, order: maps.length + 1, status: veto.status, s1: null, s2: null });
      }
    }
  }
  if (maps.length > 0) {
    await tx.matchMap.createMany({
      data: maps.map((m) => ({
        matchId,
        mapId: m.mapId,
        order: m.order,
        status: m.status,
        team1Score: m.s1,
        team2Score: m.s2,
      })),
    });
  }

  const chat = (mock.chatMessages ?? []).flatMap<Prisma.MatchChatMessageCreateManyInput>(
    (message) => {
      const createdAt = parseMockDate(message.sentAt, { now, year }) ?? now;
      if (message.system || message.userId === 'system') {
        return [{ matchId, userId: null, system: true, text: message.text, createdAt }];
      }
      const author = ctx.userId(message.userId, `${context}, chat`);
      return author
        ? [{ matchId, userId: author, system: false, text: message.text, createdAt }]
        : [];
    },
  );
  if (chat.length > 0) await tx.matchChatMessage.createMany({ data: chat });

  const evidence = (mock.evidence ?? []).flatMap((item) => {
    const uploader = item.uploadedBy
      ? ctx.userIdByNickname.get(item.uploadedBy.toLowerCase())
      : undefined;
    if (!uploader || !isExternalUrl(item.imageUrl)) {
      warn(`${context}: prova ${item.id} sem autor conhecido ou com imagem local; ignorada.`);
      return [];
    }
    return [
      {
        matchId,
        imageUrl: item.imageUrl,
        comment: item.comment,
        uploadedById: uploader,
        createdAt: parseMockDate(item.uploadedAt, { now, year }) ?? now,
      },
    ];
  });
  if (evidence.length > 0) await tx.matchEvidence.createMany({ data: evidence });
}
