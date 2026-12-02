import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import {
  NOTIFICATIONS_QUEUE,
  NOTIFY_ADMINS_JOB,
  NotificationsService,
  type NotifyAdminsJob,
} from './notifications.service';

@Processor(NOTIFICATIONS_QUEUE)
export class NotificationsProcessor extends WorkerHost {
  constructor(private readonly notifications: NotificationsService) {
    super();
  }

  async process(job: Job<NotifyAdminsJob>): Promise<{ delivered: number }> {
    if (job.name !== NOTIFY_ADMINS_JOB) throw new Error(`Job desconhecido: ${job.name}`);
    return { delivered: await this.notifications.deliverToAdmins(job.data) };
  }
}
