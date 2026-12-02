import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ZodSerializerInterceptor, ZodValidationPipe } from 'nestjs-zod';
import { ClockModule } from './common/clock/clock';
import { RandomModule } from './common/random/random';
import { AllExceptionsFilter } from './common/errors/all-exceptions.filter';
import { LoggingModule } from './common/logging/logging.module';
import { ThrottlingModule } from './common/throttling/throttling.module';
import { validateEnv } from './config/env';
import { PrismaModule } from './infra/prisma/prisma.module';
import { QueueModule } from './infra/queue/queue.module';
import { RedisModule } from './infra/redis/redis.module';
import { StorageModule } from './infra/storage/storage.module';
import { AuthModule } from './modules/auth/auth.module';
import { HealthModule } from './modules/health/health.module';
import { MapsModule } from './modules/maps/maps.module';
import { MatchesModule } from './modules/matches/matches.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { RegistrationsModule } from './modules/registrations/registrations.module';
import { TeamsModule } from './modules/teams/teams.module';
import { TournamentEngineModule } from './modules/tournament-engine/tournament-engine.module';
import { TournamentsModule } from './modules/tournaments/tournaments.module';
import { UploadsModule } from './modules/uploads/uploads.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
    LoggingModule,
    ClockModule,
    RandomModule,
    PrismaModule,
    RedisModule,
    StorageModule,
    QueueModule,
    ThrottlingModule,
    AuthModule,
    UploadsModule,
    UsersModule,
    TeamsModule,
    MapsModule,
    TournamentsModule,
    RegistrationsModule,
    TournamentEngineModule,
    MatchesModule,
    NotificationsModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
