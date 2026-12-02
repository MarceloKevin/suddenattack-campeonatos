import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import { TeamMembershipService } from './team-membership.service';
import type { TeamsService } from './teams.service';
import {
  activeTeam,
  actor,
  auditedActions,
  createPrismaMock,
  expectAppError,
  NOW,
  resetPrismaMock,
} from './test-helpers';

const uniqueViolation = () =>
  new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'test' });

describe('TeamMembershipService', () => {
  const prisma = createPrismaMock();
  const teams = { getDetail: jest.fn() };
  const service = new TeamMembershipService(
    prisma as unknown as PrismaService,
    teams as unknown as TeamsService,
    { now: () => new Date(NOW) },
  );

  beforeEach(() => {
    resetPrismaMock(prisma);
    teams.getDetail.mockResolvedValue({ id: 'team-1' });
    prisma.team.findFirst.mockResolvedValue(activeTeam());
    prisma.teamMembership.findFirst.mockResolvedValue(null);
    prisma.teamMembership.count.mockResolvedValue(3);
    prisma.teamInvite.findFirst.mockResolvedValue(null);
    prisma.teamInvite.create.mockResolvedValue({ id: 'invite-1' });
    prisma.teamInvite.updateMany.mockResolvedValue({ count: 1 });
    prisma.user.findUnique.mockResolvedValue({
      id: 'p1',
      nickname: 'GHOST_BR',
      accountActive: true,
    });
  });

  describe('invite (sendTeamInvite)', () => {
    it('só o capitão convida', async () => {
      await expectAppError(
        service.invite(actor('outro'), 'team-1', 'GHOST_BR'),
        'TEAM_CAPTAIN_REQUIRED',
        'Apenas o capitão pode convidar jogadores.',
      );
    });

    it.each([
      ['inexistente', null],
      ['com conta desativada', { id: 'p1', nickname: 'GHOST_BR', accountActive: false }],
    ])('jogador %s', async (_label, user) => {
      prisma.user.findUnique.mockResolvedValue(user);

      await expectAppError(
        service.invite(actor(), 'team-1', 'ghost_br'),
        'TEAM_PLAYER_NOT_FOUND',
        'Nenhum jogador encontrado com esse nickname.',
      );
    });

    it('jogador já é do time', async () => {
      prisma.teamMembership.findFirst.mockResolvedValue({ teamId: 'team-1' });

      await expectAppError(
        service.invite(actor(), 'team-1', 'ghost_br'),
        'TEAM_PLAYER_ALREADY_MEMBER',
        'GHOST_BR já faz parte do time.',
      );
    });

    it('jogador está em outro time', async () => {
      prisma.teamMembership.findFirst.mockResolvedValue({ teamId: 'team-2' });

      await expectAppError(
        service.invite(actor(), 'team-1', 'ghost_br'),
        'TEAM_PLAYER_IN_OTHER_TEAM',
        'GHOST_BR já faz parte de outro time.',
      );
    });

    it('convite pendente vem antes de "time cheio", como no frontend', async () => {
      prisma.teamInvite.findFirst.mockResolvedValue({ id: 'existente' });
      prisma.teamMembership.count.mockResolvedValue(10);

      await expectAppError(
        service.invite(actor(), 'team-1', 'ghost_br'),
        'TEAM_INVITE_ALREADY_PENDING',
        'GHOST_BR já tem um convite pendente.',
      );
    });

    it('time cheio', async () => {
      prisma.teamMembership.count.mockResolvedValue(10);

      await expectAppError(
        service.invite(actor(), 'team-1', 'ghost_br'),
        'TEAM_FULL',
        'O time já atingiu o limite de 10 jogadores.',
      );
    });

    it('convite simultâneo cai no índice de pendente único', async () => {
      prisma.teamInvite.create.mockRejectedValue(uniqueViolation());

      await expectAppError(
        service.invite(actor(), 'team-1', 'ghost_br'),
        'TEAM_INVITE_ALREADY_PENDING',
      );
    });

    it('cria o convite e registra no AuditLog', async () => {
      await service.invite(actor(), 'team-1', 'ghost_br');

      expect(prisma.teamInvite.create).toHaveBeenCalledWith({
        data: { teamId: 'team-1', userId: 'p1', invitedById: 'captain', createdAt: NOW },
        select: { id: true },
      });
      expect(auditedActions(prisma)).toEqual(['team.invite_sent']);
    });

    it('cancelar convite que não está pendente', async () => {
      prisma.teamInvite.updateMany.mockResolvedValue({ count: 0 });

      await expectAppError(service.cancelInvite(actor(), 'team-1', 'x'), 'TEAM_INVITE_NOT_FOUND');
    });
  });

  describe('acceptInvite', () => {
    beforeEach(() =>
      prisma.teamInvite.findFirst.mockResolvedValue({ id: 'invite-1', teamId: 'team-1' }),
    );

    it('entra como PLAYER fora da escalação e cancela os outros pendentes', async () => {
      await service.acceptInvite(actor('p1'), 'invite-1');

      expect(prisma.teamInvite.update).toHaveBeenCalledWith({
        where: { id: 'invite-1' },
        data: { status: 'ACCEPTED', respondedAt: NOW },
      });
      expect(prisma.$queryRaw).toHaveBeenCalled(); // trava o time antes de contar vagas
      expect(prisma.teamMembership.create).toHaveBeenCalledWith({
        data: { teamId: 'team-1', userId: 'p1', role: 'PLAYER', rosterSlot: 'FORA', joinedAt: NOW },
      });
      expect(prisma.teamInvite.updateMany).toHaveBeenCalledWith({
        where: { userId: 'p1', status: 'PENDING' },
        data: { status: 'CANCELLED', respondedAt: NOW },
      });
      expect(prisma.teamJoinRequest.updateMany).toHaveBeenCalledWith({
        where: { userId: 'p1', status: 'PENDING' },
        data: { status: 'CANCELLED', respondedAt: NOW },
      });
      expect(auditedActions(prisma)).toEqual(['team.invite_accepted']);
    });

    it('convite de outro usuário ou já respondido', async () => {
      prisma.teamInvite.findFirst.mockResolvedValue(null);

      await expectAppError(service.acceptInvite(actor('p1'), 'invite-1'), 'TEAM_INVITE_NOT_FOUND');
    });

    it('quem já tem time não aceita', async () => {
      prisma.teamMembership.findFirst.mockResolvedValue({ teamId: 'team-2' });

      await expectAppError(service.acceptInvite(actor('p1'), 'invite-1'), 'TEAM_ALREADY_IN_TEAM');
    });

    it('time cheio no momento do aceite', async () => {
      prisma.teamMembership.count.mockResolvedValue(10);

      await expectAppError(service.acceptInvite(actor('p1'), 'invite-1'), 'TEAM_FULL');
      expect(prisma.teamMembership.create).not.toHaveBeenCalled();
    });

    it('entrada simultânea em dois times cai no índice de um time ativo', async () => {
      prisma.teamMembership.create.mockRejectedValue(uniqueViolation());

      await expectAppError(service.acceptInvite(actor('p1'), 'invite-1'), 'TEAM_ALREADY_IN_TEAM');
    });

    it('recusar', async () => {
      await service.declineInvite(actor('p1'), 'invite-1');

      expect(prisma.teamInvite.update).toHaveBeenCalledWith({
        where: { id: 'invite-1' },
        data: { status: 'DECLINED', respondedAt: NOW },
      });
    });
  });

  describe('pedidos de entrada', () => {
    const request = {
      id: 'req-1',
      teamId: 'team-1',
      userId: 'p1',
      user: { nickname: 'GHOST_BR' },
    };

    it('quem já tem time não pede', async () => {
      prisma.teamMembership.findFirst.mockResolvedValue({ teamId: 'team-2' });

      await expectAppError(service.requestJoin(actor('p1'), 'team-1'), 'TEAM_ALREADY_IN_TEAM');
    });

    it('time cheio', async () => {
      prisma.teamMembership.count.mockResolvedValue(10);

      await expectAppError(service.requestJoin(actor('p1'), 'team-1'), 'TEAM_FULL');
    });

    it('pedido repetido', async () => {
      prisma.teamJoinRequest.create.mockRejectedValue(uniqueViolation());

      await expectAppError(
        service.requestJoin(actor('p1'), 'team-1'),
        'TEAM_JOIN_REQUEST_ALREADY_PENDING',
      );
    });

    it('só o capitão lista e responde', async () => {
      await expectAppError(
        service.listJoinRequests(actor('p1'), 'team-1'),
        'TEAM_CAPTAIN_REQUIRED',
      );
      prisma.teamJoinRequest.findFirst.mockResolvedValue(request);
      await expectAppError(
        service.acceptJoinRequest(actor('p2'), 'req-1'),
        'TEAM_CAPTAIN_REQUIRED',
        'Apenas o capitão pode responder solicitações.',
      );
    });

    it('não aceita quem entrou em outro time nesse meio-tempo', async () => {
      prisma.teamJoinRequest.findFirst.mockResolvedValue(request);
      prisma.teamMembership.findFirst.mockResolvedValue({ teamId: 'team-2' });

      await expectAppError(
        service.acceptJoinRequest(actor(), 'req-1'),
        'TEAM_PLAYER_IN_OTHER_TEAM',
        'GHOST_BR já faz parte de outro time.',
      );
    });

    it('aceitar coloca o jogador no time', async () => {
      prisma.teamJoinRequest.findFirst.mockResolvedValue(request);

      await service.acceptJoinRequest(actor(), 'req-1');

      expect(prisma.teamJoinRequest.update).toHaveBeenCalledWith({
        where: { id: 'req-1' },
        data: { status: 'ACCEPTED', respondedAt: NOW },
      });
      expect(prisma.teamMembership.create).toHaveBeenCalledWith({
        data: { teamId: 'team-1', userId: 'p1', role: 'PLAYER', rosterSlot: 'FORA', joinedAt: NOW },
      });
      expect(auditedActions(prisma)).toEqual(['team.join_request_accepted']);
    });

    it('pedido inexistente ou já respondido', async () => {
      prisma.teamJoinRequest.findFirst.mockResolvedValue(null);

      await expectAppError(service.declineJoinRequest(actor(), 'x'), 'TEAM_JOIN_REQUEST_NOT_FOUND');
    });
  });
});
