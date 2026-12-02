import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { isAdminUserType, USER_TYPES } from '../../common/auth/user-type';
import { PrismaService } from '../../infra/prisma/prisma.service';
import {
  notificationPayloadSchemas,
  type NotifiableType,
  type NotificationPayload,
} from './notification-payloads';

export const NOTIFICATIONS_QUEUE = 'notifications';
export const NOTIFY_ADMINS_JOB = 'notify-admins';

export interface NotifyAdminsJob {
  type: NotifiableType;
  payload: Record<string, unknown>;
}

const ADMIN_TYPES = USER_TYPES.filter(isAdminUserType);

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectQueue(NOTIFICATIONS_QUEUE) private readonly queue: Queue<NotifyAdminsJob>,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Enfileira a notificação para todos os admins ativos. Chamado depois do commit; `dedupKey`
   * vira o jobId, então repetir a chamada não duplica. Fila fora do ar não derruba a requisição.
   */
  async notifyAdmins<T extends NotifiableType>(
    type: T,
    payload: NotificationPayload<T>,
    dedupKey: string,
  ): Promise<void> {
    const data = notificationPayloadSchemas[type].parse(payload) as Record<string, unknown>;
    try {
      await this.queue.add(
        NOTIFY_ADMINS_JOB,
        { type, payload: data },
        {
          jobId: `${type}-${dedupKey}`,
          attempts: 5,
          backoff: { type: 'exponential', delay: 5_000 },
          removeOnComplete: 100,
          removeOnFail: 500,
        },
      );
    } catch (error) {
      this.logger.warn(
        `Não foi possível enfileirar ${type}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Executado pelo worker: uma notificação por admin ativo. */
  async deliverToAdmins(job: NotifyAdminsJob): Promise<number> {
    const admins = await this.prisma.user.findMany({
      where: { accountActive: true, userType: { in: ADMIN_TYPES } },
      select: { id: true },
    });
    if (admins.length === 0) return 0;
    const { count } = await this.prisma.notification.createMany({
      data: admins.map((admin) => ({
        userId: admin.id,
        type: job.type,
        payload: job.payload as never,
      })),
    });
    return count;
  }
}
