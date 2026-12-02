import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import type { UploadsService } from '../uploads/uploads.service';
import type { TeamDetail } from './dto/team.dto';
import { TeamsService } from './teams.service';
import {
  activeTeam,
  actor,
  auditedActions,
  createPrismaMock,
  expectAppError,
  NOW,
  resetPrismaMock,
} from './test-helpers';

describe('TeamsService', () => {
  const prisma = createPrismaMock();
  const uploads = { assertUsableUpload: jest.fn() };
  const service = new TeamsService(
    prisma as unknown as PrismaService,
    uploads as unknown as UploadsService,
    { now: () => new Date(NOW) },
  );
  const detail = { id: 'team-1' } as TeamDetail;

  beforeEach(() => {
    resetPrismaMock(prisma);
    jest.spyOn(service, 'getDetail').mockResolvedValue(detail);
    prisma.team.findFirst.mockResolvedValue(activeTeam());
    prisma.teamMembership.findFirst.mockResolvedValue(null);
    prisma.team.create.mockResolvedValue({ id: 'team-1' });
    prisma.teamMembership.updateMany.mockResolvedValue({ count: 1 });
  });

  it('time inexistente ou excluído', async () => {
    prisma.team.findFirst.mockResolvedValue(null);

    await expectAppError(
      service.update(actor(), 'x', { name: 'X' }),
      'TEAM_NOT_FOUND',
      'Time não encontrado.',
    );
  });

  describe('create', () => {
    const dto = { name: 'teamfrost', tag: 'FROST', description: 'Line' };

    beforeEach(() => prisma.team.findFirst.mockResolvedValue(null));

    it('cria com o criador como capitão na Lineup e limite de 10 membros', async () => {
      await expect(service.create(actor(), dto)).resolves.toBe(detail);

      expect(prisma.team.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            name: 'teamfrost',
            tag: 'FROST',
            captainId: 'captain',
            maxMembers: 10,
            memberships: {
              create: { userId: 'captain', role: 'CAPITAO', rosterSlot: 'LINEUP', joinedAt: NOW },
            },
          }) as unknown,
        }),
      );
      expect(prisma.teamInvite.updateMany).toHaveBeenCalledWith({
        where: { userId: 'captain', status: 'PENDING' },
        data: { status: 'CANCELLED', respondedAt: NOW },
      });
      expect(auditedActions(prisma)).toEqual(['team.created']);
    });

    it('quem já tem time não cria outro', async () => {
      prisma.teamMembership.findFirst.mockResolvedValue({ id: 'm', teamId: 'outro' });

      await expectAppError(service.create(actor(), dto), 'TEAM_ALREADY_IN_TEAM');
      expect(prisma.team.create).not.toHaveBeenCalled();
    });

    it('TAG e nome únicos entre times ativos', async () => {
      prisma.team.findFirst.mockResolvedValueOnce({ id: 'outro' }).mockResolvedValueOnce(null);
      await expectAppError(service.create(actor(), dto), 'TEAM_TAG_TAKEN');

      prisma.team.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'outro' });
      await expectAppError(service.create(actor(), dto), 'TEAM_NAME_TAKEN');

      expect(prisma.team.findFirst).toHaveBeenCalledWith({
        where: { deletedAt: null, tag: 'FROST' },
        select: { id: true },
      });
    });

    it('logo e banner precisam ser uploads do capitão', async () => {
      await service.create(actor(), {
        ...dto,
        logoUrl: 'http://s3/b/team_logo/captain/l.png',
        bannerUrl: 'http://s3/b/team_banner/captain/b.png',
      });

      expect(uploads.assertUsableUpload).toHaveBeenCalledWith(
        'http://s3/b/team_logo/captain/l.png',
        'captain',
        'team_logo',
      );
      expect(uploads.assertUsableUpload).toHaveBeenCalledWith(
        'http://s3/b/team_banner/captain/b.png',
        'captain',
        'team_banner',
      );
    });
  });

  describe('update', () => {
    beforeEach(() => {
      prisma.team.findUniqueOrThrow.mockResolvedValue({
        logoUrl: 'http://s3/atual.png',
        bannerUrl: null,
      });
      prisma.team.findFirst.mockResolvedValueOnce(activeTeam()).mockResolvedValue(null);
    });

    it('só o capitão edita', async () => {
      await expectAppError(
        service.update(actor('outro'), 'team-1', { name: 'X' }),
        'TEAM_CAPTAIN_REQUIRED',
        'Apenas o capitão pode gerenciar o time.',
      );
    });

    it('não revalida a logo atual; valida a nova; socialLinks null apaga', async () => {
      await service.update(actor(), 'team-1', {
        logoUrl: 'http://s3/atual.png',
        bannerUrl: 'http://s3/b/team_banner/captain/novo.png',
        socialLinks: null,
      });

      expect(uploads.assertUsableUpload).toHaveBeenCalledTimes(1);
      expect(uploads.assertUsableUpload).toHaveBeenCalledWith(
        'http://s3/b/team_banner/captain/novo.png',
        'captain',
        'team_banner',
      );
      expect(prisma.team.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ socialLinks: Prisma.DbNull }) as unknown,
        }),
      );
      expect(auditedActions(prisma)).toEqual(['team.updated']);
    });

    it('TAG de outro time ativo', async () => {
      prisma.team.findFirst
        .mockReset()
        .mockResolvedValueOnce(activeTeam())
        .mockResolvedValueOnce({ id: 'outro' });

      await expectAppError(service.update(actor(), 'team-1', { tag: 'DW' }), 'TEAM_TAG_TAKEN');
      expect(prisma.team.findFirst).toHaveBeenLastCalledWith({
        where: { deletedAt: null, id: { not: 'team-1' }, tag: 'DW' },
        select: { id: true },
      });
    });
  });

  describe('delete', () => {
    const entry = (id: string, status: string, matches = 0) => ({
      id,
      tournament: { id: `tour-${id}`, status },
      _count: { matchesAsTeam1: matches, matchesAsTeam2: 0 },
    });

    it('capitão ou admin', async () => {
      await expectAppError(
        service.delete(actor('outro'), 'team-1'),
        'TEAM_CAPTAIN_REQUIRED',
        'Apenas o capitão pode excluir o time.',
      );

      prisma.tournamentTeamEntry.findMany.mockResolvedValue([]);
      await expect(service.delete(actor('staff', 'admin'), 'team-1')).resolves.toBeUndefined();
    });

    it.each([
      ['torneio em andamento', [entry('e1', 'active')]],
      ['torneio aberto com partidas já geradas', [entry('e1', 'open', 2)]],
    ])('bloqueia com %s', async (_label, entries) => {
      prisma.tournamentTeamEntry.findMany.mockResolvedValue(entries);

      await expectAppError(service.delete(actor(), 'team-1'), 'TEAM_IN_ACTIVE_TOURNAMENT');
      expect(prisma.team.update).not.toHaveBeenCalled();
    });

    it('soft delete: encerra memberships, cancela convites e tira de torneios não iniciados', async () => {
      prisma.tournamentTeamEntry.findMany.mockResolvedValue([
        entry('aberto', 'open'),
        entry('rascunho', 'draft'),
        entry('encerrado', 'finished'),
      ]);

      await service.delete(actor(), 'team-1');

      expect(prisma.team.update).toHaveBeenCalledWith({
        where: { id: 'team-1' },
        data: { deletedAt: NOW },
      });
      expect(prisma.teamMembership.updateMany).toHaveBeenCalledWith({
        where: { teamId: 'team-1', leftAt: null },
        data: { leftAt: NOW },
      });
      expect(prisma.teamInvite.updateMany).toHaveBeenCalledWith({
        where: { teamId: 'team-1', status: 'PENDING' },
        data: { status: 'CANCELLED', respondedAt: NOW },
      });
      expect(prisma.tournamentTeamEntry.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['aberto', 'rascunho'] } },
      });
      expect(auditedActions(prisma)).toEqual(['team.deleted']);
    });
  });

  describe('removeMember', () => {
    it('só o capitão remove', async () => {
      await expectAppError(
        service.removeMember(actor('outro'), 'team-1', 'p1', undefined),
        'TEAM_CAPTAIN_REQUIRED',
        'Apenas o capitão pode remover jogadores.',
      );
    });

    it('o capitão não pode ser removido', async () => {
      await expectAppError(
        service.removeMember(actor(), 'team-1', 'captain', undefined),
        'TEAM_CAPTAIN_CANNOT_BE_REMOVED',
        'O capitão não pode ser removido do time.',
      );
    });

    it('jogador que não está no time', async () => {
      prisma.teamMembership.updateMany.mockResolvedValue({ count: 0 });

      await expectAppError(
        service.removeMember(actor(), 'team-1', 'p1', undefined),
        'TEAM_MEMBER_NOT_FOUND',
        'Jogador não encontrado no time.',
      );
    });

    it('vira ex-membro com o motivo', async () => {
      await service.removeMember(actor(), 'team-1', 'p1', 'Inativo');

      expect(prisma.teamMembership.updateMany).toHaveBeenCalledWith({
        where: { teamId: 'team-1', userId: 'p1', leftAt: null },
        data: { leftAt: NOW, kickReason: 'Inativo' },
      });
      expect(auditedActions(prisma)).toEqual(['team.member_removed']);
    });
  });

  describe('updateRosterSlot', () => {
    const members = (lineup: number) => [
      { id: 'm-cap', userId: 'captain', role: 'CAPITAO', rosterSlot: 'LINEUP' },
      ...Array.from({ length: lineup - 1 }, (_, i) => ({
        id: `m${i}`,
        userId: `l${i}`,
        role: 'PLAYER',
        rosterSlot: 'LINEUP',
      })),
      { id: 'm-bench', userId: 'bench', role: 'COACH', rosterSlot: 'FORA' },
    ];

    it('aplica canAssignRosterSlot com as mensagens do frontend', async () => {
      prisma.teamMembership.findMany.mockResolvedValue(members(5));

      await expectAppError(
        service.updateRosterSlot(actor(), 'team-1', 'bench', 'LINEUP'),
        'ROSTER_LINEUP_FULL',
        'A Lineup já está completa (5/5).',
      );
      await expectAppError(
        service.updateRosterSlot(actor(), 'team-1', 'ninguem', 'LINEUP'),
        'ROSTER_PLAYER_NOT_FOUND',
        'Jogador não encontrado.',
      );
      expect(prisma.$queryRaw).toHaveBeenCalled(); // trava a linha do time
    });

    it('troca o slot e ajusta o papel', async () => {
      prisma.teamMembership.findMany.mockResolvedValue(members(3));

      await service.updateRosterSlot(actor(), 'team-1', 'bench', 'LINEUP');

      expect(prisma.teamMembership.update).toHaveBeenCalledWith({
        where: { id: 'm-bench' },
        data: { rosterSlot: 'LINEUP', role: 'PLAYER' },
      });
      expect(auditedActions(prisma)).toEqual(['team.roster_slot_changed']);
    });

    it('mesmo slot não grava nada', async () => {
      prisma.teamMembership.findMany.mockResolvedValue(members(3));

      await service.updateRosterSlot(actor(), 'team-1', 'l0', 'LINEUP');

      expect(prisma.teamMembership.update).not.toHaveBeenCalled();
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
    });

    it('só o capitão mexe na escalação', async () => {
      await expectAppError(
        service.updateRosterSlot(actor('outro'), 'team-1', 'bench', 'LINEUP'),
        'TEAM_CAPTAIN_REQUIRED',
      );
    });
  });

  describe('leave e transferCaptain', () => {
    it('capitão precisa transferir antes de sair', async () => {
      await expectAppError(service.leave(actor(), 'team-1'), 'TEAM_CAPTAIN_MUST_TRANSFER');
    });

    it('quem não é membro não sai', async () => {
      prisma.teamMembership.updateMany.mockResolvedValue({ count: 0 });

      await expectAppError(service.leave(actor('p1'), 'team-1'), 'TEAM_NOT_A_MEMBER');
    });

    it('membro sai e vira ex-membro', async () => {
      await service.leave(actor('p1'), 'team-1');

      expect(prisma.teamMembership.updateMany).toHaveBeenCalledWith({
        where: { teamId: 'team-1', userId: 'p1', leftAt: null },
        data: { leftAt: NOW },
      });
      expect(auditedActions(prisma)).toEqual(['team.member_left']);
    });

    it('transferência: só o capitão, para outro membro atual', async () => {
      await expectAppError(
        service.transferCaptain(actor('p1'), 'team-1', 'p2'),
        'TEAM_CAPTAIN_REQUIRED',
      );
      await expectAppError(
        service.transferCaptain(actor(), 'team-1', 'captain'),
        'TEAM_ALREADY_CAPTAIN',
      );
      prisma.teamMembership.findFirst.mockResolvedValue(null);
      await expectAppError(
        service.transferCaptain(actor(), 'team-1', 'fora-do-time'),
        'TEAM_MEMBER_NOT_FOUND',
      );
    });

    it('rebaixa o capitão antes de promover o novo (índice de um capitão por time)', async () => {
      prisma.teamMembership.findFirst.mockResolvedValue({ id: 'm-p1' });

      await service.transferCaptain(actor(), 'team-1', 'p1');

      const demote = prisma.teamMembership.updateMany.mock.invocationCallOrder[0]!;
      const promote = prisma.teamMembership.update.mock.invocationCallOrder[0]!;
      expect(demote).toBeLessThan(promote);
      expect(prisma.teamMembership.updateMany).toHaveBeenCalledWith({
        where: { teamId: 'team-1', userId: 'captain', leftAt: null },
        data: { role: 'PLAYER' },
      });
      expect(prisma.teamMembership.update).toHaveBeenCalledWith({
        where: { id: 'm-p1' },
        data: { role: 'CAPITAO' },
      });
      expect(prisma.team.update).toHaveBeenCalledWith({
        where: { id: 'team-1' },
        data: { captainId: 'p1' },
      });
      expect(auditedActions(prisma)).toEqual(['team.captain_transferred']);
    });
  });

  it('erros de imagem do upload interrompem a criação', async () => {
    prisma.team.findFirst.mockResolvedValue(null);
    uploads.assertUsableUpload.mockRejectedValueOnce(new AppException(Errors.UPLOAD_INVALID));

    await expectAppError(
      service.create(actor(), { name: 'X', tag: 'XX', logoUrl: 'https://fora/x.png' }),
      'UPLOAD_INVALID',
    );
    expect(prisma.team.create).not.toHaveBeenCalled();
  });
});
