import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { UploadsService } from './uploads.service';

export const UPLOADS_QUEUE = 'uploads';
export const CLEANUP_ORPHANS_JOB = 'cleanup-orphans';
export const CLEANUP_ORPHANS_SCHEDULER = 'cleanup-orphan-uploads';
/** Todo dia às 4h (horário de Brasília). */
export const CLEANUP_ORPHANS_CRON = '0 4 * * *';

@Processor(UPLOADS_QUEUE)
export class UploadsProcessor extends WorkerHost {
  constructor(private readonly uploads: UploadsService) {
    super();
  }

  async process(job: Job): Promise<{ deleted: number; failed: number }> {
    if (job.name !== CLEANUP_ORPHANS_JOB) throw new Error(`Job desconhecido: ${job.name}`);
    return this.uploads.cleanupOrphans();
  }
}

/** Agenda o job diário. upsertJobScheduler é idempotente: várias instâncias não duplicam. */
@Injectable()
export class UploadsScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(UploadsScheduler.name);

  constructor(@InjectQueue(UPLOADS_QUEUE) private readonly queue: Queue) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.queue.upsertJobScheduler(
        CLEANUP_ORPHANS_SCHEDULER,
        { pattern: CLEANUP_ORPHANS_CRON, tz: 'America/Sao_Paulo' },
        {
          name: CLEANUP_ORPHANS_JOB,
          opts: { removeOnComplete: 30, removeOnFail: 100, attempts: 3, backoff: 60_000 },
        },
      );
    } catch (error) {
      this.logger.warn(
        `Não foi possível agendar a limpeza de uploads: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
