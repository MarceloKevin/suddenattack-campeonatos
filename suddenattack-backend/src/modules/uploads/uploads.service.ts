import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuthUser } from '../../common/auth/auth-user';
import { Clock } from '../../common/clock/clock';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import { Prisma, type UploadKind } from '../../generated/prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { StorageService } from '../../infra/storage/storage.service';
import type { PresignedUpload, PresignUploadDto } from './dto/upload.dto';
import { notReferencedSql } from './upload-references';
import {
  EXTENSION_BY_MIME,
  matchesImageSignature,
  ORPHAN_MAX_AGE_HOURS,
  PRESIGN_TTL_SECONDS,
  SIGNATURE_LENGTH,
  UPLOAD_MAX_BYTES,
} from './upload-rules';

const CLEANUP_BATCH = 200;

@Injectable()
export class UploadsService {
  private readonly logger = new Logger(UploadsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly clock: Clock,
  ) {}

  /** Registra o upload e devolve a URL pré-assinada para o cliente enviar o arquivo. */
  async presign(owner: AuthUser, dto: PresignUploadDto): Promise<PresignedUpload> {
    const key = `${dto.kind}/${owner.id}/${randomUUID()}.${EXTENSION_BY_MIME[dto.mimeType]}`;
    const publicUrl = this.storage.publicUrl(key);
    const expiresAt = new Date(this.clock.now().getTime() + PRESIGN_TTL_SECONDS * 1000);

    const uploadUrl = await this.storage.presignPut(
      key,
      dto.mimeType,
      dto.size,
      PRESIGN_TTL_SECONDS,
    );
    const upload = await this.prisma.upload.create({
      data: {
        ownerId: owner.id,
        key,
        url: publicUrl,
        kind: dto.kind,
        mimeType: dto.mimeType,
        size: dto.size,
      },
      select: { id: true },
    });

    return {
      uploadId: upload.id,
      uploadUrl,
      method: 'PUT',
      headers: { 'Content-Type': dto.mimeType },
      publicUrl,
      key,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /**
   * Garante que a URL recebida por outro módulo é um upload deste bucket, do usuário, do tipo
   * certo e que o arquivo foi de fato enviado e é a imagem declarada.
   */
  async assertUsableUpload(url: string, ownerId: string, kind: UploadKind): Promise<void> {
    const key = this.storage.keyFromPublicUrl(url);
    const upload = key ? await this.prisma.upload.findUnique({ where: { key } }) : null;
    if (!key || !upload || upload.ownerId !== ownerId || upload.kind !== kind) {
      throw new AppException(Errors.UPLOAD_INVALID);
    }

    const head = await this.storage.headObject(key);
    if (!head) throw new AppException(Errors.UPLOAD_NOT_SENT);

    const consistent =
      head.contentLength === upload.size &&
      head.contentType === upload.mimeType &&
      upload.size <= UPLOAD_MAX_BYTES[kind] &&
      matchesImageSignature(upload.mimeType, await this.storage.readPrefix(key, SIGNATURE_LENGTH));
    if (!consistent) {
      this.logger.warn(`Upload ${upload.id} não confere com o declarado (${key}).`);
      throw new AppException(Errors.UPLOAD_INVALID);
    }
  }

  /**
   * Apaga uploads com mais de 24 h que não são usados em nenhum recurso (inclui os que foram
   * pré-assinados e nunca enviados). Roda diariamente (UploadsProcessor).
   */
  async cleanupOrphans(): Promise<{ deleted: number; failed: number }> {
    const cutoff = new Date(this.clock.now().getTime() - ORPHAN_MAX_AGE_HOURS * 3_600_000);
    const failedIds: string[] = [];
    let deleted = 0;

    for (;;) {
      const orphans = await this.prisma.$queryRaw<{ id: string; key: string }[]>`
        SELECT u.id, u.key FROM uploads u
        WHERE u.created_at < ${cutoff}
          AND ${Prisma.raw(notReferencedSql('u'))}
          ${failedIds.length > 0 ? Prisma.sql`AND u.id NOT IN (${Prisma.join(failedIds)})` : Prisma.empty}
        ORDER BY u.created_at
        LIMIT ${CLEANUP_BATCH}`;
      if (orphans.length === 0) break;

      for (const orphan of orphans) {
        try {
          await this.storage.deleteObject(orphan.key);
          await this.prisma.upload.delete({ where: { id: orphan.id } });
          deleted += 1;
        } catch (error) {
          failedIds.push(orphan.id);
          this.logger.warn(
            `Falha ao apagar o upload órfão ${orphan.id}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }

    this.logger.log(
      `Limpeza de uploads órfãos: ${deleted} apagado(s), ${failedIds.length} falha(s).`,
    );
    return { deleted, failed: failedIds.length };
  }
}
