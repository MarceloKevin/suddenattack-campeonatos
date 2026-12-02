import type { UserType } from '../../generated/prisma/client';

export const USER_TYPES = [
  'admin_master',
  'admin_full',
  'admin',
  'streamer',
  'player',
] as const satisfies readonly UserType[];

/** Hierarquia de tipos de conta: admin_master > admin_full > admin > streamer > player. */
export const USER_TYPE_RANK: Record<UserType, number> = {
  player: 0,
  streamer: 1,
  admin: 2,
  admin_full: 3,
  admin_master: 4,
};

export const hasMinUserType = (actual: UserType, required: UserType): boolean =>
  USER_TYPE_RANK[actual] >= USER_TYPE_RANK[required];

export const isAdminUserType = (type: UserType): boolean => hasMinUserType(type, 'admin');
