import { z } from 'zod';
import type { NotificationType } from '../../generated/prisma/client';

/** Payload de cada tipo de notificação: só IDs; o frontend busca o resto. */
export const notificationPayloadSchemas = {
  MATCH_ADMIN_CALLED: z.object({
    tournamentId: z.string(),
    matchId: z.string(),
    calledById: z.string(),
  }),
} satisfies Partial<Record<NotificationType, z.ZodType>>;

export type NotifiableType = keyof typeof notificationPayloadSchemas;
export type NotificationPayload<T extends NotifiableType> = z.infer<
  (typeof notificationPayloadSchemas)[T]
>;
