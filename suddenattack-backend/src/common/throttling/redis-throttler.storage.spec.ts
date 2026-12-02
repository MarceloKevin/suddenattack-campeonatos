import { Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { RedisThrottlerStorage, THROTTLE_KEY_PREFIX } from './redis-throttler.storage';

describe('RedisThrottlerStorage', () => {
  const evalMock = jest.fn();
  const storage = new RedisThrottlerStorage({ eval: evalMock } as unknown as Redis);

  beforeEach(() => {
    evalMock.mockReset();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('usa chaves com prefixo e converte os tempos para segundos', async () => {
    evalMock.mockResolvedValue([2, 59_500, 0, 0]);

    const record = await storage.increment('abc', 60_000, 5, 60_000, 'default');

    expect(evalMock).toHaveBeenCalledWith(
      expect.any(String),
      2,
      `${THROTTLE_KEY_PREFIX}default:abc`,
      `${THROTTLE_KEY_PREFIX}default:abc:blocked`,
      60_000,
      5,
      60_000,
    );
    expect(record).toEqual({
      totalHits: 2,
      timeToExpire: 60,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
  });

  it('informa o bloqueio', async () => {
    evalMock.mockResolvedValue([6, 30_000, 1, 60_000]);

    await expect(storage.increment('abc', 60_000, 5, 60_000, 'default')).resolves.toMatchObject({
      isBlocked: true,
      timeToBlockExpire: 60,
    });
  });

  it('libera a requisição quando o Redis está fora do ar', async () => {
    evalMock.mockRejectedValue(new Error('Connection is closed.'));

    await expect(storage.increment('abc', 60_000, 5, 60_000, 'default')).resolves.toMatchObject({
      totalHits: 0,
      isBlocked: false,
    });
    expect(Logger.prototype.warn).toHaveBeenCalled();
  });
});
