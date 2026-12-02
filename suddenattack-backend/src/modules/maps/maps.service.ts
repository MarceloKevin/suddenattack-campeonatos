import { Injectable } from '@nestjs/common';
import { audit } from '../../common/audit/audit';
import type { AuthUser } from '../../common/auth/auth-user';
import { isAdminUserType } from '../../common/auth/user-type';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import { Prisma, type GameMap } from '../../generated/prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { UploadsService } from '../uploads/uploads.service';
import { normalizeMapName } from './domain/map-name';
import type { CreateMapDto, GameMapView, UpdateMapDto } from './dto/map.dto';

const toView = (map: GameMap): GameMapView => ({
  id: map.id,
  name: map.name,
  imageUrl: map.imageUrl,
  active: map.active,
  createdAt: map.createdAt.toISOString(),
  updatedAt: map.updatedAt.toISOString(),
});

/** Catálogo de mapas (veto e partidas). Escrita só por admins. */
@Injectable()
export class MapsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService,
  ) {}

  async list(includeInactive: boolean, viewer?: AuthUser): Promise<GameMapView[]> {
    if (includeInactive && !(viewer && isAdminUserType(viewer.userType))) {
      throw new AppException(Errors.FORBIDDEN);
    }
    const maps = await this.prisma.gameMap.findMany({
      where: includeInactive ? {} : { active: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return maps.map(toView);
  }

  async create(actor: AuthUser, dto: CreateMapDto): Promise<GameMapView> {
    const nameKey = this.nameKeyOf(dto.name);
    await this.assertNameAvailable(nameKey);
    await this.uploads.assertUsableUpload(dto.imageUrl, actor.id, 'map_image');

    const map = await this.withNameConflict(nameKey, () =>
      this.prisma.$transaction(async (tx) => {
        const created = await tx.gameMap.create({
          data: { name: dto.name, nameKey, imageUrl: dto.imageUrl },
        });
        await audit(tx, {
          actorId: actor.id,
          action: 'map.created',
          entity: 'GameMap',
          entityId: created.id,
          metadata: { name: dto.name },
        });
        return created;
      }),
    );
    return toView(map);
  }

  /** Renomear, trocar a imagem ou reativar (active: true). */
  async update(actor: AuthUser, mapId: string, dto: UpdateMapDto): Promise<GameMapView> {
    const current = await this.findOrThrow(mapId);
    const nameKey = dto.name !== undefined ? this.nameKeyOf(dto.name) : undefined;
    if (nameKey && nameKey !== current.nameKey) await this.assertNameAvailable(nameKey);
    if (dto.imageUrl && dto.imageUrl !== current.imageUrl) {
      await this.uploads.assertUsableUpload(dto.imageUrl, actor.id, 'map_image');
    }

    const map = await this.withNameConflict(nameKey, () =>
      this.prisma.$transaction(async (tx) => {
        const updated = await tx.gameMap.update({
          where: { id: mapId },
          data: { name: dto.name, nameKey, imageUrl: dto.imageUrl, active: dto.active },
        });
        await audit(tx, {
          actorId: actor.id,
          action: 'map.updated',
          entity: 'GameMap',
          entityId: mapId,
          metadata: { fields: Object.keys(dto), previousName: current.name },
        });
        return updated;
      }),
    );
    return toView(map);
  }

  /**
   * Desativa (soft delete): o mapa some do catálogo público e não entra em novos pools, mas
   * continua nas partidas e pools existentes. Idempotente.
   */
  async deactivate(actor: AuthUser, mapId: string): Promise<void> {
    const map = await this.findOrThrow(mapId);
    if (!map.active) return;
    await this.prisma.$transaction(async (tx) => {
      await tx.gameMap.update({ where: { id: mapId }, data: { active: false } });
      await audit(tx, {
        actorId: actor.id,
        action: 'map.deactivated',
        entity: 'GameMap',
        entityId: mapId,
        metadata: { name: map.name },
      });
    });
  }

  // -------------------------------------------------------------------------------------

  private async findOrThrow(mapId: string): Promise<GameMap> {
    const map = await this.prisma.gameMap.findUnique({ where: { id: mapId } });
    if (!map) throw new AppException(Errors.MAP_NOT_FOUND);
    return map;
  }

  /** Nome só com espaços, "_" ou "-" não gera chave. */
  private nameKeyOf(name: string): string {
    const key = normalizeMapName(name);
    if (!key) throw new AppException(Errors.MAP_NAME_REQUIRED);
    return key;
  }

  private async assertNameAvailable(nameKey: string): Promise<void> {
    const existing = await this.prisma.gameMap.findUnique({
      where: { nameKey },
      select: { active: true },
    });
    if (existing) throw new AppException(Errors.MAP_NAME_TAKEN(!existing.active));
  }

  /** Dois admins criando o mesmo nome ao mesmo tempo: o índice único decide. */
  private async withNameConflict<T>(
    nameKey: string | undefined,
    run: () => Promise<T>,
  ): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (
        nameKey &&
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        await this.assertNameAvailable(nameKey);
      }
      throw error;
    }
  }
}
