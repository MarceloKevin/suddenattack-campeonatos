import { isAdminUserType } from '../../common/auth/user-type';
import { parseSocialLinks } from '../../common/schemas/social-links';
import type { Prisma, UserStatus } from '../../generated/prisma/client';
import type { Me, UserSummary } from './dto/user.dto';

/** Membership ativa (no máximo uma, garantido por índice parcial) em time não excluído. */
export const withCurrentTeam = {
  teamMemberships: {
    where: { leftAt: null, team: { deletedAt: null } },
    take: 1,
    include: {
      team: { select: { id: true, name: true, tag: true, logoUrl: true, captainId: true } },
    },
  },
} satisfies Prisma.UserInclude;

export type UserWithTeam = Prisma.UserGetPayload<{ include: typeof withCurrentTeam }>;

export const toApiStatus = (status: UserStatus): Me['status'] =>
  status === 'in_game' ? 'in-game' : status;

export function toCurrentTeam(user: UserWithTeam): Me['team'] {
  const membership = user.teamMemberships[0];
  if (!membership) return null;
  return {
    id: membership.team.id,
    name: membership.team.name,
    tag: membership.team.tag,
    logoUrl: membership.team.logoUrl,
    role: membership.role,
    rosterSlot: membership.rosterSlot,
    isCaptain: membership.team.captainId === user.id,
  };
}

export function toMe(user: UserWithTeam): Me {
  return {
    id: user.id,
    name: user.name,
    nickname: user.nickname,
    knownAs: user.knownAs,
    accountId: user.accountId,
    customUrl: user.customUrl,
    description: user.description,
    email: user.email,
    avatarUrl: user.avatarUrl,
    bannerUrl: user.bannerUrl,
    socialLinks: parseSocialLinks(user.socialLinks),
    inGameRole: user.inGameRole,
    userType: user.userType,
    isAdmin: isAdminUserType(user.userType),
    accountActive: user.accountActive,
    status: toApiStatus(user.status),
    createdAt: user.createdAt.toISOString(),
    team: toCurrentTeam(user),
  };
}

export function toUserSummary(user: UserWithTeam): UserSummary {
  const team = toCurrentTeam(user);
  return {
    id: user.id,
    nickname: user.nickname,
    name: user.name,
    knownAs: user.knownAs,
    customUrl: user.customUrl,
    avatarUrl: user.avatarUrl,
    inGameRole: user.inGameRole,
    status: toApiStatus(user.status),
    team: team && { id: team.id, name: team.name, tag: team.tag, logoUrl: team.logoUrl },
  };
}
