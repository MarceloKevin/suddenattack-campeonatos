import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, TokenExpiredError } from '@nestjs/jwt';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth-user';
import { Clock } from '../../common/clock/clock';
import { AppException } from '../../common/errors/app.exception';
import { Errors } from '../../common/errors/error-catalog';
import type { Env } from '../../config/env';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { ACCESS_TOKEN_TTL_SECONDS, REFRESH_TOKEN_TTL_MS } from './auth.constants';
import type { LoginDto, Me, RegisterDto } from './dto/auth.dto';
import { toMe, withCurrentTeam } from '../users/user.mapper';
import { PasswordService } from './password.service';
import { generateRefreshToken, hashRefreshToken } from './refresh-token';

export interface RequestContext {
  userAgent?: string;
  ip?: string;
}

export interface IssuedTokens {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export type AuthResult = IssuedTokens & { user: Me };

const accessTokenPayloadSchema = z.object({ sub: z.string(), sid: z.string() });
type AccessTokenPayload = z.infer<typeof accessTokenPayloadSchema>;

type Db = Prisma.TransactionClient;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly refreshSecret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly passwords: PasswordService,
    private readonly clock: Clock,
    config: ConfigService<Env, true>,
  ) {
    this.refreshSecret = config.get('JWT_REFRESH_SECRET', { infer: true });
  }

  async register(dto: RegisterDto, context: RequestContext): Promise<AuthResult> {
    await this.assertEmailAndNicknameAvailable(dto.email, dto.nickname);
    const passwordHash = await this.passwords.hash(dto.password);

    let user;
    try {
      user = await this.prisma.user.create({
        data: {
          name: dto.name,
          nickname: dto.nickname,
          email: dto.email,
          passwordHash,
          knownAs: dto.knownAs ?? null,
          accountId: dto.accountId ?? null,
        },
        include: withCurrentTeam,
      });
    } catch (error) {
      // Cadastro simultâneo com o mesmo e-mail/nickname: descobre qual dos dois colidiu.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        await this.assertEmailAndNicknameAvailable(dto.email, dto.nickname);
      }
      throw error;
    }

    const tokens = await this.issueSession(user.id, context);
    return { ...tokens, user: toMe(user) };
  }

  async login(dto: LoginDto, context: RequestContext): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      include: withCurrentTeam,
    });
    if (!user) {
      await this.passwords.verifyAgainstDummy(dto.password);
      throw new AppException(Errors.AUTH_INVALID_CREDENTIALS);
    }
    if (!(await this.passwords.verify(user.passwordHash, dto.password))) {
      throw new AppException(Errors.AUTH_INVALID_CREDENTIALS);
    }
    // Só depois da senha correta, para não revelar quais e-mails existem.
    if (!user.accountActive) throw new AppException(Errors.AUTH_ACCOUNT_DISABLED);

    const tokens = await this.issueSession(user.id, context);
    return { ...tokens, user: toMe(user) };
  }

  /**
   * Rotação: a sessão do token apresentado é revogada e uma nova é criada. Um token já
   * revogado sendo usado de novo indica roubo — todas as sessões do usuário são encerradas.
   */
  async refresh(refreshToken: string | undefined, context: RequestContext): Promise<IssuedTokens> {
    if (!refreshToken) throw new AppException(Errors.AUTH_REFRESH_INVALID);
    const now = this.clock.now();

    const session = await this.prisma.session.findUnique({
      where: { refreshTokenHash: hashRefreshToken(refreshToken, this.refreshSecret) },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
        expiresAt: true,
        user: { select: { accountActive: true } },
      },
    });
    if (!session) throw new AppException(Errors.AUTH_REFRESH_INVALID);

    if (session.revokedAt) return this.handleReuse(session.userId, now);
    if (session.expiresAt <= now) {
      await this.prisma.session.update({ where: { id: session.id }, data: { revokedAt: now } });
      throw new AppException(Errors.AUTH_REFRESH_INVALID);
    }
    if (!session.user.accountActive) {
      await this.revokeAllSessions(session.userId, now);
      throw new AppException(Errors.AUTH_ACCOUNT_DISABLED);
    }

    const tokens = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.session.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: now, lastUsedAt: now },
      });
      // Outra requisição girou este mesmo token entre a leitura e agora.
      if (count === 0) return null;
      return this.issueSession(session.userId, context, tx);
    });
    return tokens ?? this.handleReuse(session.userId, now);
  }

  /** Encerra a sessão do refresh token (idempotente). */
  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    await this.prisma.session.updateMany({
      where: {
        refreshTokenHash: hashRefreshToken(refreshToken, this.refreshSecret),
        revokedAt: null,
      },
      data: { revokedAt: this.clock.now() },
    });
  }

  async logoutAll(userId: string): Promise<void> {
    await this.revokeAllSessions(userId, this.clock.now());
  }

  /** Troca a senha e encerra as outras sessões; a sessão atual continua válida. */
  async changePassword(
    user: AuthUser,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const { passwordHash } = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { passwordHash: true },
    });
    if (!(await this.passwords.verify(passwordHash, currentPassword))) {
      throw new AppException(Errors.USER_CURRENT_PASSWORD_INVALID);
    }
    if (await this.passwords.verify(passwordHash, newPassword)) {
      throw new AppException(Errors.USER_PASSWORD_UNCHANGED);
    }

    const newHash = await this.passwords.hash(newPassword);
    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash: newHash } });
      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null, id: { not: user.sessionId } },
        data: { revokedAt: now },
      });
    });
  }

  /** Valida o access token e a sessão dele (logout e desativação valem na hora). */
  async authenticate(accessToken: string): Promise<AuthUser> {
    let payload: AccessTokenPayload;
    try {
      payload = accessTokenPayloadSchema.parse(await this.jwt.verifyAsync<object>(accessToken));
    } catch (error) {
      throw new AppException(
        error instanceof TokenExpiredError
          ? Errors.AUTH_TOKEN_EXPIRED
          : Errors.AUTH_UNAUTHENTICATED,
      );
    }

    const session = await this.prisma.session.findUnique({
      where: { id: payload.sid },
      select: {
        userId: true,
        revokedAt: true,
        expiresAt: true,
        user: { select: { id: true, nickname: true, userType: true, accountActive: true } },
      },
    });
    if (
      !session ||
      session.userId !== payload.sub ||
      session.revokedAt ||
      session.expiresAt <= this.clock.now()
    ) {
      throw new AppException(Errors.AUTH_UNAUTHENTICATED);
    }
    if (!session.user.accountActive) throw new AppException(Errors.AUTH_ACCOUNT_DISABLED);

    return {
      id: session.user.id,
      sessionId: payload.sid,
      nickname: session.user.nickname,
      userType: session.user.userType,
    };
  }

  async getMe(userId: string): Promise<Me> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: withCurrentTeam,
    });
    if (!user) throw new AppException(Errors.AUTH_UNAUTHENTICATED);
    return toMe(user);
  }

  private async issueSession(
    userId: string,
    context: RequestContext,
    db: Db = this.prisma,
  ): Promise<IssuedTokens> {
    const now = this.clock.now();
    const refreshToken = generateRefreshToken();
    const refreshExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);

    const session = await db.session.create({
      data: {
        userId,
        refreshTokenHash: hashRefreshToken(refreshToken, this.refreshSecret),
        userAgent: context.userAgent?.slice(0, 512) ?? null,
        ip: context.ip ?? null,
        expiresAt: refreshExpiresAt,
        lastUsedAt: now,
      },
      select: { id: true },
    });

    const payload: AccessTokenPayload = { sub: userId, sid: session.id };
    const accessToken = await this.jwt.signAsync(payload);
    return { accessToken, expiresIn: ACCESS_TOKEN_TTL_SECONDS, refreshToken, refreshExpiresAt };
  }

  private async handleReuse(userId: string, now: Date): Promise<never> {
    await this.revokeAllSessions(userId, now);
    this.logger.warn(
      `Refresh token reutilizado: todas as sessões do usuário ${userId} foram revogadas.`,
    );
    throw new AppException(Errors.AUTH_REFRESH_REUSED);
  }

  private async revokeAllSessions(userId: string, now: Date): Promise<void> {
    await this.prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
  }

  private async assertEmailAndNicknameAvailable(email: string, nickname: string): Promise<void> {
    const [byEmail, byNickname] = await Promise.all([
      this.prisma.user.findUnique({ where: { email }, select: { id: true } }),
      this.prisma.user.findUnique({ where: { nickname }, select: { id: true } }),
    ]);
    if (byEmail) throw new AppException(Errors.USER_EMAIL_TAKEN);
    if (byNickname) throw new AppException(Errors.USER_NICKNAME_TAKEN);
  }
}
