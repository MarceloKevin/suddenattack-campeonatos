import { Injectable } from '@nestjs/common';
import { audit } from '../../common/audit/audit';
import type { AuthUser } from '../../common/auth/auth-user';
import { isAdminUserType } from '../../common/auth/user-type';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import {
  cursorArgs,
  toPage,
  type Page,
  type PaginationQuery,
} from '../../common/pagination/pagination';
import type {
  MatchFormat,
  Prisma,
  TournamentStatus,
  TournamentStructure,
} from '../../generated/prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { DEFAULT_PHASE_FORMATS } from '../tournament-engine/domain/phase-formats';
import { UploadsService } from '../uploads/uploads.service';
import type { PrizeTierInput } from './domain/prize-tiers';
import {
  canTransition,
  DEFAULT_GROUP_COUNT,
  DEFAULT_QUALIFY_PER_GROUP,
  defaultTournamentTag,
  isDoubleElimStructure,
  isGroupsStructure,
  isMixStructure,
  MIX_MIN_PLAYERS,
  MIX_TEAM_SIZE,
  parseTournamentDate,
  settingsViolation,
  STATUS_LABELS,
  type TournamentShape,
} from './domain/tournament-settings';
import type {
  CreateTournamentInput,
  TournamentDetail,
  TournamentSummary,
  UpdateTournamentInput,
} from './dto/tournament.dto';
import {
  toTournamentDetail,
  toTournamentSummary,
  tournamentDetailInclude,
  tournamentSummarySelect,
  type RegistrationCounts,
} from './tournament.mapper';

/** Regulamento padrão do createTournament do frontend. */
const DEFAULT_RULES = [
  {
    title: 'Geral',
    items: [
      'Regras Padrão 5v5 Sudden Attack',
      'Gravação de partidas obrigatória',
      'Proibido softwares ilegais',
    ],
  },
];

type Db = Prisma.TransactionClient;

interface ShapeInput {
  structure: TournamentStructure;
  maxTeams: number | undefined;
  maxPlayers: number | null | undefined;
  groupCount: number | null | undefined;
  qualifyPerGroup: number | null | undefined;
  startDate: Date;
  endDate: Date;
}

interface StoredFormats {
  groupFormat: MatchFormat;
  knockoutFormat: MatchFormat;
  finalFormat: MatchFormat;
  winnersFinalFormat: MatchFormat | null;
  losersFinalFormat: MatchFormat | null;
}

const invalid = (message: string) => new AppException(Errors.TOURNAMENT_INVALID_SETTINGS(message));

/**
 * Completa os campos dependentes da estrutura (maxTeams do MIX, grupos) e valida a combinação.
 * `explicit` indica o que o cliente mandou, para recusar campos que não valem na estrutura.
 */
function resolveShape(input: ShapeInput, explicit: { maxTeams: boolean }): TournamentShape {
  const isMix = isMixStructure(input.structure);
  const hasGroups = isGroupsStructure(input.structure);
  if (isMix && explicit.maxTeams) {
    throw invalid('Em torneios MIX informe maxPlayers; o número de times é calculado.');
  }
  const maxPlayers = input.maxPlayers ?? null;
  const maxTeams = isMix ? Math.floor((maxPlayers ?? 0) / MIX_TEAM_SIZE) : input.maxTeams;
  if (maxTeams === undefined) throw invalid('Informe o número máximo de times.');

  const shape: TournamentShape = {
    structure: input.structure,
    maxTeams,
    maxPlayers,
    groupCount: hasGroups ? (input.groupCount ?? DEFAULT_GROUP_COUNT) : (input.groupCount ?? null),
    qualifyPerGroup: hasGroups
      ? (input.qualifyPerGroup ?? DEFAULT_QUALIFY_PER_GROUP)
      : (input.qualifyPerGroup ?? null),
    startDate: input.startDate,
    endDate: input.endDate,
  };
  const violation = settingsViolation(shape);
  if (violation) throw invalid(violation);
  return shape;
}

function resolveFormats(
  structure: TournamentStructure,
  input: CreateTournamentInput['phaseFormats'],
  current: StoredFormats,
): StoredFormats {
  const double = isDoubleElimStructure(structure);
  return {
    groupFormat: input?.groups ?? current.groupFormat,
    knockoutFormat: input?.knockout ?? current.knockoutFormat,
    finalFormat: input?.final ?? current.finalFormat,
    winnersFinalFormat: double ? (input?.winnersFinal ?? current.winnersFinalFormat) : null,
    losersFinalFormat: double ? (input?.losersFinal ?? current.losersFinalFormat) : null,
  };
}

const tierRows = (tournamentId: string, tiers: readonly PrizeTierInput[]) =>
  tiers.map((t) => ({ tournamentId, ...t }));

const ruleRows = (tournamentId: string, rules: readonly { title: string; items: string[] }[]) =>
  rules.map((r, order) => ({ tournamentId, title: r.title, items: r.items, order }));

@Injectable()
export class TournamentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService,
  ) {}

  /** Listagem paginada; rascunhos só para admins. */
  async list(
    query: PaginationQuery & {
      status?: TournamentStatus;
      structure?: TournamentStructure;
      search?: string;
    },
    viewer?: AuthUser,
  ): Promise<Page<TournamentSummary>> {
    const isAdmin = Boolean(viewer && isAdminUserType(viewer.userType));
    if (query.status === 'draft' && !isAdmin) return { items: [], nextCursor: null };

    const contains = query.search
      ? { contains: query.search, mode: 'insensitive' as const }
      : undefined;
    const rows = await this.prisma.tournament.findMany({
      where: {
        status: query.status ?? (isAdmin ? undefined : { not: 'draft' }),
        structure: query.structure,
        ...(contains ? { OR: [{ name: contains }, { tag: contains }] } : {}),
      },
      select: tournamentSummarySelect,
      orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
      ...cursorArgs(query),
    });

    const counts = await this.registrationCounts(rows.map((r) => r.id));
    return toPage(rows, query, (row) => toTournamentSummary(row, counts(row.id)));
  }

  async getDetail(tournamentId: string, viewer?: AuthUser): Promise<TournamentDetail> {
    const tournament = await this.prisma.tournament.findUnique({
      where: { id: tournamentId },
      include: tournamentDetailInclude,
    });
    const isAdmin = Boolean(viewer && isAdminUserType(viewer.userType));
    if (!tournament || (tournament.status === 'draft' && !isAdmin)) {
      throw new AppException(Errors.TOURNAMENT_NOT_FOUND);
    }
    return toTournamentDetail(tournament);
  }

  async create(actor: AuthUser, dto: CreateTournamentInput): Promise<TournamentDetail> {
    const shape = resolveShape(
      {
        structure: dto.structure,
        maxTeams: dto.maxTeams,
        maxPlayers: dto.maxPlayers,
        groupCount: dto.groupCount,
        qualifyPerGroup: dto.qualifyPerGroup,
        startDate: parseTournamentDate(dto.startDate, 'start'),
        endDate: parseTournamentDate(dto.endDate, 'end'),
      },
      { maxTeams: dto.maxTeams !== undefined },
    );
    const formats = resolveFormats(dto.structure, dto.phaseFormats, {
      groupFormat: DEFAULT_PHASE_FORMATS.groups,
      knockoutFormat: DEFAULT_PHASE_FORMATS.knockout,
      finalFormat: DEFAULT_PHASE_FORMATS.final,
      winnersFinalFormat: DEFAULT_PHASE_FORMATS.winnersFinal,
      losersFinalFormat: DEFAULT_PHASE_FORMATS.losersFinal,
    });
    if (dto.bannerUrl) {
      await this.uploads.assertUsableUpload(dto.bannerUrl, actor.id, 'tournament_banner');
    }
    const mapIds = dto.mapIds ?? (await this.activeMapIds());
    await this.assertMapsAvailable(mapIds, []);

    const id = await this.prisma.$transaction(async (tx) => {
      const tournament = await tx.tournament.create({
        data: {
          name: dto.name,
          tag: dto.tag ?? defaultTournamentTag(dto.name),
          description: dto.description || null,
          bannerUrl: dto.bannerUrl ?? null,
          status: dto.status,
          ...shape,
          ...formats,
          prizePool: dto.prizePool || null,
          server: dto.server || null,
          createdById: actor.id,
        },
        select: { id: true },
      });
      await tx.tournamentPrizeTier.createMany({ data: tierRows(tournament.id, dto.prizeTiers) });
      await tx.tournamentRuleTopic.createMany({
        data: ruleRows(tournament.id, dto.rules ?? DEFAULT_RULES),
      });
      await this.writeMapPool(tx, tournament.id, mapIds);
      await audit(tx, {
        actorId: actor.id,
        action: 'tournament.created',
        entity: 'Tournament',
        entityId: tournament.id,
        metadata: { name: dto.name, structure: dto.structure },
      });
      return tournament.id;
    });
    return this.getDetail(id, actor);
  }

  async update(
    actor: AuthUser,
    tournamentId: string,
    dto: UpdateTournamentInput,
  ): Promise<TournamentDetail> {
    const current = await this.findOrThrow(tournamentId);
    const structure = dto.structure ?? current.structure;
    const isMix = isMixStructure(structure);

    const shape = resolveShape(
      {
        structure,
        maxTeams: dto.maxTeams ?? current.maxTeams,
        maxPlayers:
          dto.maxPlayers !== undefined ? dto.maxPlayers : isMix ? current.maxPlayers : null,
        groupCount:
          dto.groupCount !== undefined
            ? dto.groupCount
            : isGroupsStructure(structure)
              ? current.groupCount
              : null,
        qualifyPerGroup:
          dto.qualifyPerGroup !== undefined
            ? dto.qualifyPerGroup
            : isGroupsStructure(structure)
              ? current.qualifyPerGroup
              : null,
        startDate: dto.startDate ? parseTournamentDate(dto.startDate, 'start') : current.startDate,
        endDate: dto.endDate ? parseTournamentDate(dto.endDate, 'end') : current.endDate,
      },
      { maxTeams: dto.maxTeams !== undefined },
    );
    const formats = resolveFormats(structure, dto.phaseFormats, current);

    const structuralChange =
      shape.structure !== current.structure ||
      shape.maxTeams !== current.maxTeams ||
      shape.maxPlayers !== current.maxPlayers ||
      shape.groupCount !== current.groupCount ||
      shape.qualifyPerGroup !== current.qualifyPerGroup ||
      (Object.keys(formats) as (keyof StoredFormats)[]).some((k) => formats[k] !== current[k]);
    if (structuralChange) await this.assertStructureEditable(current, shape);

    if (dto.bannerUrl && dto.bannerUrl !== current.bannerUrl) {
      await this.uploads.assertUsableUpload(dto.bannerUrl, actor.id, 'tournament_banner');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.tournament.update({
        where: { id: tournamentId },
        data: {
          name: dto.name,
          tag: dto.tag,
          description: dto.description === undefined ? undefined : dto.description || null,
          bannerUrl: dto.bannerUrl,
          prizePool: dto.prizePool === undefined ? undefined : dto.prizePool || null,
          server: dto.server === undefined ? undefined : dto.server || null,
          ...shape,
          ...formats,
        },
      });
      await audit(tx, {
        actorId: actor.id,
        action: 'tournament.updated',
        entity: 'Tournament',
        entityId: tournamentId,
        metadata: { fields: Object.keys(dto) },
      });
    });
    return this.getDetail(tournamentId, actor);
  }

  /** Substitui a tabela de premiação. Bloqueado em torneio encerrado (pontos já distribuídos). */
  async replacePrizeTiers(
    actor: AuthUser,
    tournamentId: string,
    tiers: PrizeTierInput[],
  ): Promise<TournamentDetail> {
    const current = await this.findOrThrow(tournamentId);
    if (current.status === 'finished') throw new AppException(Errors.TOURNAMENT_FINISHED_LOCKED);

    await this.prisma.$transaction(async (tx) => {
      await tx.tournamentPrizeTier.deleteMany({ where: { tournamentId } });
      await tx.tournamentPrizeTier.createMany({ data: tierRows(tournamentId, tiers) });
      await audit(tx, {
        actorId: actor.id,
        action: 'tournament.prize_tiers_replaced',
        entity: 'Tournament',
        entityId: tournamentId,
        metadata: { tiers: tiers.length },
      });
    });
    return this.getDetail(tournamentId, actor);
  }

  async replaceRules(
    actor: AuthUser,
    tournamentId: string,
    rules: { title: string; items: string[] }[],
  ): Promise<TournamentDetail> {
    await this.findOrThrow(tournamentId);
    await this.prisma.$transaction(async (tx) => {
      await tx.tournamentRuleTopic.deleteMany({ where: { tournamentId } });
      await tx.tournamentRuleTopic.createMany({ data: ruleRows(tournamentId, rules) });
      await audit(tx, {
        actorId: actor.id,
        action: 'tournament.rules_replaced',
        entity: 'Tournament',
        entityId: tournamentId,
        metadata: { topics: rules.length },
      });
    });
    return this.getDetail(tournamentId, actor);
  }

  /** Mapas novos no pool precisam estar ativos; os que já estavam podem continuar. */
  async replaceMaps(
    actor: AuthUser,
    tournamentId: string,
    mapIds: string[],
  ): Promise<TournamentDetail> {
    await this.findOrThrow(tournamentId);
    const currentPool = await this.prisma.tournamentMap.findMany({
      where: { tournamentId },
      select: { mapId: true },
    });
    await this.assertMapsAvailable(
      mapIds,
      currentPool.map((m) => m.mapId),
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.tournamentMap.deleteMany({ where: { tournamentId } });
      await this.writeMapPool(tx, tournamentId, mapIds);
      await audit(tx, {
        actorId: actor.id,
        action: 'tournament.maps_replaced',
        entity: 'Tournament',
        entityId: tournamentId,
        metadata: { mapIds },
      });
    });
    return this.getDetail(tournamentId, actor);
  }

  /** draft → open → active → finished (open pode voltar a draft sem inscrições). */
  async changeStatus(
    actor: AuthUser,
    tournamentId: string,
    status: TournamentStatus,
  ): Promise<TournamentDetail> {
    const current = await this.findOrThrow(tournamentId);
    if (current.status === status) return this.getDetail(tournamentId, actor);
    if (!canTransition(current.status, status)) {
      throw new AppException(
        Errors.TOURNAMENT_INVALID_TRANSITION(STATUS_LABELS[current.status], STATUS_LABELS[status]),
      );
    }

    if (status === 'draft') {
      const [teams, players] = await Promise.all([
        this.prisma.tournamentTeamEntry.count({ where: { tournamentId } }),
        this.prisma.tournamentPlayerEntry.count({ where: { tournamentId } }),
      ]);
      if (teams + players > 0) throw new AppException(Errors.TOURNAMENT_HAS_REGISTRATIONS);
    }
    if (status === 'active') {
      if (isMixStructure(current.structure)) {
        const confirmed = await this.prisma.tournamentPlayerEntry.count({
          where: { tournamentId, confirmed: true },
        });
        if (confirmed < MIX_MIN_PLAYERS) {
          throw new AppException(Errors.TOURNAMENT_NOT_ENOUGH_PLAYERS);
        }
      } else {
        const confirmed = await this.prisma.tournamentTeamEntry.count({
          where: { tournamentId, confirmed: true },
        });
        if (confirmed < 2) throw new AppException(Errors.TOURNAMENT_NOT_ENOUGH_TEAMS);
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.tournament.update({ where: { id: tournamentId }, data: { status } });
      await audit(tx, {
        actorId: actor.id,
        action: 'tournament.status_changed',
        entity: 'Tournament',
        entityId: tournamentId,
        metadata: { from: current.status, to: status },
      });
    });
    return this.getDetail(tournamentId, actor);
  }

  /** Exclusão definitiva, só antes de começar e sem partidas (resultados viram histórico). */
  async delete(actor: AuthUser, tournamentId: string): Promise<void> {
    const current = await this.findOrThrow(tournamentId);
    const matches = await this.prisma.match.count({ where: { tournamentId } });
    if (!['draft', 'open'].includes(current.status) || matches > 0) {
      throw new AppException(Errors.TOURNAMENT_NOT_DELETABLE);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.tournament.delete({ where: { id: tournamentId } });
      await audit(tx, {
        actorId: actor.id,
        action: 'tournament.deleted',
        entity: 'Tournament',
        entityId: tournamentId,
        metadata: { name: current.name },
      });
    });
  }

  // -------------------------------------------------------------------------------------

  private async findOrThrow(tournamentId: string) {
    const tournament = await this.prisma.tournament.findUnique({ where: { id: tournamentId } });
    if (!tournament) throw new AppException(Errors.TOURNAMENT_NOT_FOUND);
    return tournament;
  }

  /**
   * Estrutura, limites e formatos só mudam antes de a tabela existir; o limite não pode ficar
   * abaixo das inscrições confirmadas; MIX ↔ times só sem inscrições.
   */
  private async assertStructureEditable(
    current: { id: string; status: TournamentStatus; structure: TournamentStructure },
    next: TournamentShape,
  ): Promise<void> {
    const tournamentId = current.id;
    const [matches, teams, confirmedTeams, players, confirmedPlayers] = await Promise.all([
      this.prisma.match.count({ where: { tournamentId } }),
      this.prisma.tournamentTeamEntry.count({ where: { tournamentId, isMixTeam: false } }),
      this.prisma.tournamentTeamEntry.count({
        where: { tournamentId, isMixTeam: false, confirmed: true },
      }),
      this.prisma.tournamentPlayerEntry.count({ where: { tournamentId } }),
      this.prisma.tournamentPlayerEntry.count({ where: { tournamentId, confirmed: true } }),
    ]);
    if (['active', 'finished'].includes(current.status) || matches > 0) {
      throw new AppException(Errors.TOURNAMENT_LOCKED);
    }
    if (
      isMixStructure(current.structure) !== isMixStructure(next.structure) &&
      teams + players > 0
    ) {
      throw invalid('Não é possível trocar entre MIX e torneio de times com inscrições já feitas.');
    }
    const [limit, confirmed] = isMixStructure(next.structure)
      ? [next.maxPlayers ?? 0, confirmedPlayers]
      : [next.maxTeams, confirmedTeams];
    if (limit < confirmed) {
      throw invalid(
        `O limite não pode ser menor que o número de inscrições já confirmadas (${confirmed}).`,
      );
    }
  }

  private async activeMapIds(): Promise<string[]> {
    const maps = await this.prisma.gameMap.findMany({
      where: { active: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    return maps.map((m) => m.id);
  }

  private async assertMapsAvailable(mapIds: string[], alreadyInPool: string[]): Promise<void> {
    const maps = await this.prisma.gameMap.findMany({
      where: { id: { in: mapIds } },
      select: { id: true, active: true },
    });
    const byId = new Map(maps.map((m) => [m.id, m.active]));
    const unavailable = mapIds.some(
      (id) => !byId.has(id) || (!byId.get(id) && !alreadyInPool.includes(id)),
    );
    if (unavailable) throw new AppException(Errors.TOURNAMENT_MAP_UNAVAILABLE);
  }

  private async writeMapPool(tx: Db, tournamentId: string, mapIds: string[]): Promise<void> {
    if (mapIds.length === 0) return;
    await tx.tournamentMap.createMany({
      data: mapIds.map((mapId, order) => ({ tournamentId, mapId, order })),
    });
  }

  /** Contagem de inscrições (times e jogadores) dos torneios da página. */
  private async registrationCounts(ids: string[]): Promise<(id: string) => RegistrationCounts> {
    const empty = (): RegistrationCounts => ({
      teams: { registered: 0, confirmed: 0 },
      players: { registered: 0, confirmed: 0 },
    });
    const byTournament = new Map<string, RegistrationCounts>();
    if (ids.length > 0) {
      const [teams, players] = await Promise.all([
        this.prisma.tournamentTeamEntry.groupBy({
          by: ['tournamentId', 'confirmed'],
          where: { tournamentId: { in: ids }, isMixTeam: false },
          _count: { _all: true },
        }),
        this.prisma.tournamentPlayerEntry.groupBy({
          by: ['tournamentId', 'confirmed'],
          where: { tournamentId: { in: ids } },
          _count: { _all: true },
        }),
      ]);
      const add = (
        kind: 'teams' | 'players',
        rows: { tournamentId: string; confirmed: boolean; _count: { _all: number } }[],
      ) => {
        for (const row of rows) {
          const counts = byTournament.get(row.tournamentId) ?? empty();
          counts[kind].registered += row._count._all;
          if (row.confirmed) counts[kind].confirmed += row._count._all;
          byTournament.set(row.tournamentId, counts);
        }
      };
      add('teams', teams);
      add('players', players);
    }
    return (id) => byTournament.get(id) ?? empty();
  }
}
