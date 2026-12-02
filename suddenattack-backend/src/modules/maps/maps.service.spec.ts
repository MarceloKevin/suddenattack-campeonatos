import '../../config/zod-locale';
import type { AuthUser } from '../../common/auth/auth-user';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import type { UploadsService } from '../uploads/uploads.service';
import { createMapSchema, updateMapSchema } from './dto/map.dto';
import { MapsService } from './maps.service';

const NOW = new Date('2026-10-31T22:00:00.000Z');
const admin: AuthUser = { id: 'admin-1', sessionId: 's', nickname: 'ADM', userType: 'admin' };
const IMAGE = 'http://s3/bucket/map_image/admin-1/crossport.png';

const mapRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'map-1',
  name: 'Crossport',
  nameKey: 'crossport',
  imageUrl: 'https://images.unsplash.com/crossport',
  active: true,
  createdAt: NOW,
  updatedAt: NOW,
  ...overrides,
});

async function expectAppError(promise: Promise<unknown>, code: string, message?: string) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppException);
  expect((error as AppException).code).toBe(code);
  if (message) expect((error as AppException).message).toBe(message);
}

describe('MapsService', () => {
  const prisma = {
    gameMap: { findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
    auditLog: { create: jest.fn() },
    $transaction: jest.fn(),
  };
  const uploads = { assertUsableUpload: jest.fn() };
  const service = new MapsService(
    prisma as unknown as PrismaService,
    uploads as unknown as UploadsService,
  );
  const audited = () =>
    (prisma.auditLog.create.mock.calls as [{ data: { action: string } }][]).map(
      ([arg]) => arg.data.action,
    );

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
    prisma.gameMap.findMany.mockResolvedValue([mapRow()]);
    prisma.gameMap.create.mockImplementation(({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve(mapRow({ id: 'map-new', ...data })),
    );
    prisma.gameMap.update.mockImplementation(({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve(mapRow(data)),
    );
  });

  describe('list', () => {
    it('público vê só os ativos, em ordem alfabética', async () => {
      await expect(service.list(false)).resolves.toEqual([
        expect.objectContaining({ id: 'map-1', createdAt: NOW.toISOString() }),
      ]);
      expect(prisma.gameMap.findMany).toHaveBeenCalledWith({
        where: { active: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
    });

    it('desativados só para admin', async () => {
      await expectAppError(service.list(true), 'FORBIDDEN');
      await expectAppError(service.list(true, { ...admin, userType: 'streamer' }), 'FORBIDDEN');

      await service.list(true, admin);
      expect(prisma.gameMap.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }));
    });
  });

  describe('create (createMap)', () => {
    it('grava o nome com a chave normalizada e valida a imagem como upload do admin', async () => {
      prisma.gameMap.findUnique.mockResolvedValue(null);

      const map = await service.create(admin, { name: 'Third Supply_Base', imageUrl: IMAGE });

      expect(uploads.assertUsableUpload).toHaveBeenCalledWith(IMAGE, 'admin-1', 'map_image');
      expect(prisma.gameMap.create).toHaveBeenCalledWith({
        data: { name: 'Third Supply_Base', nameKey: 'thirdsupplybase', imageUrl: IMAGE },
      });
      expect(map).toMatchObject({ id: 'map-new', name: 'Third Supply_Base', active: true });
      expect(audited()).toEqual(['map.created']);
    });

    it('nome igual depois da normalização', async () => {
      prisma.gameMap.findUnique.mockResolvedValue({ active: true });

      await expectAppError(
        service.create(admin, { name: 'CROSS-PORT', imageUrl: IMAGE }),
        'MAP_NAME_TAKEN',
        'Já existe um mapa com esse nome.',
      );
      expect(prisma.gameMap.findUnique).toHaveBeenCalledWith({
        where: { nameKey: 'crossport' },
        select: { active: true },
      });
      expect(prisma.gameMap.create).not.toHaveBeenCalled();
    });

    it('nome de um mapa desativado sugere reativar', async () => {
      prisma.gameMap.findUnique.mockResolvedValue({ active: false });

      await expectAppError(
        service.create(admin, { name: 'Crossport', imageUrl: IMAGE }),
        'MAP_NAME_TAKEN',
        'Já existe um mapa desativado com esse nome. Reative-o em vez de criar outro.',
      );
    });

    it('nome só com espaços, "_" ou "-"', async () => {
      await expectAppError(
        service.create(admin, { name: '_ - _', imageUrl: IMAGE }),
        'MAP_NAME_REQUIRED',
        'Informe o nome do mapa.',
      );
    });

    it('imagem que não é upload próprio', async () => {
      prisma.gameMap.findUnique.mockResolvedValue(null);
      uploads.assertUsableUpload.mockRejectedValue(new AppException(Errors.UPLOAD_INVALID));

      await expectAppError(
        service.create(admin, { name: 'Provence', imageUrl: 'https://fora/x.png' }),
        'UPLOAD_INVALID',
      );
      expect(prisma.gameMap.create).not.toHaveBeenCalled();
    });

    it('criação simultânea do mesmo nome cai no índice único', async () => {
      prisma.gameMap.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ active: true });
      prisma.gameMap.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 't' }),
      );

      await expectAppError(
        service.create(admin, { name: 'Provence', imageUrl: IMAGE }),
        'MAP_NAME_TAKEN',
      );
    });
  });

  describe('update (updateMap)', () => {
    beforeEach(() => {
      prisma.gameMap.findUnique.mockResolvedValueOnce(mapRow()).mockResolvedValue(null);
    });

    it('mapa inexistente', async () => {
      prisma.gameMap.findUnique.mockReset().mockResolvedValue(null);

      await expectAppError(
        service.update(admin, 'x', { name: 'X' }),
        'MAP_NOT_FOUND',
        'Mapa não encontrado.',
      );
    });

    it('renomear para a mesma chave (só maiúsculas/espaços) não conflita consigo mesmo', async () => {
      await service.update(admin, 'map-1', { name: 'CROSSPORT' });

      expect(prisma.gameMap.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.gameMap.update).toHaveBeenCalledWith({
        where: { id: 'map-1' },
        data: { name: 'CROSSPORT', nameKey: 'crossport', imageUrl: undefined, active: undefined },
      });
    });

    it('renomear para o nome de outro mapa', async () => {
      prisma.gameMap.findUnique
        .mockReset()
        .mockResolvedValueOnce(mapRow())
        .mockResolvedValueOnce({ active: true });

      await expectAppError(service.update(admin, 'map-1', { name: 'Old Town' }), 'MAP_NAME_TAKEN');
    });

    it('imagem atual não é revalidada; nova é', async () => {
      await service.update(admin, 'map-1', { imageUrl: 'https://images.unsplash.com/crossport' });
      expect(uploads.assertUsableUpload).not.toHaveBeenCalled();

      prisma.gameMap.findUnique.mockResolvedValueOnce(mapRow());
      await service.update(admin, 'map-1', { imageUrl: IMAGE });
      expect(uploads.assertUsableUpload).toHaveBeenCalledWith(IMAGE, 'admin-1', 'map_image');
    });

    it('reativar', async () => {
      prisma.gameMap.findUnique.mockReset().mockResolvedValue(mapRow({ active: false }));

      const map = await service.update(admin, 'map-1', { active: true });

      expect(map.active).toBe(true);
      expect(audited()).toEqual(['map.updated']);
    });
  });

  describe('deactivate', () => {
    it('soft delete: active=false e AuditLog', async () => {
      prisma.gameMap.findUnique.mockResolvedValue(mapRow());

      await service.deactivate(admin, 'map-1');

      expect(prisma.gameMap.update).toHaveBeenCalledWith({
        where: { id: 'map-1' },
        data: { active: false },
      });
      expect(audited()).toEqual(['map.deactivated']);
    });

    it('já desativado: nada a fazer', async () => {
      prisma.gameMap.findUnique.mockResolvedValue(mapRow({ active: false }));

      await service.deactivate(admin, 'map-1');

      expect(prisma.gameMap.update).not.toHaveBeenCalled();
    });

    it('mapa inexistente', async () => {
      prisma.gameMap.findUnique.mockResolvedValue(null);

      await expectAppError(service.deactivate(admin, 'x'), 'MAP_NOT_FOUND');
    });
  });
});

describe('DTOs de mapa', () => {
  it.each([
    [{ imageUrl: IMAGE }, 'Informe o nome do mapa.'],
    [{ name: '  ', imageUrl: IMAGE }, 'Informe o nome do mapa.'],
    [{ name: 'Provence' }, 'Adicione uma imagem do mapa.'],
    [{ name: 'Provence', imageUrl: '' }, 'Adicione uma imagem do mapa.'],
    [{ name: 'Provence', imageUrl: 'data:image/png;base64,AAAA' }, 'Informe a URL de uma imagem'],
  ])('createMap recusa %o', (input, message) => {
    expect(createMapSchema.safeParse(input).error?.issues[0]?.message).toContain(message);
  });

  it('nome é aparado', () => {
    expect(createMapSchema.parse({ name: '  Provence ', imageUrl: IMAGE }).name).toBe('Provence');
  });

  it('updateMap exige ao menos um campo e recusa campos desconhecidos', () => {
    expect(updateMapSchema.safeParse({}).success).toBe(false);
    expect(updateMapSchema.safeParse({ nameKey: 'x' }).success).toBe(false);
    expect(updateMapSchema.parse({ active: true })).toEqual({ active: true });
  });
});
