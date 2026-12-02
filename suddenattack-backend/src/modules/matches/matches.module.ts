import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { TournamentEngineModule } from '../tournament-engine/tournament-engine.module';
import { UploadsModule } from '../uploads/uploads.module';
import { MatchVetoService } from './match-veto.service';
import { MatchesController } from './matches.controller';
import { MatchesService } from './matches.service';

@Module({
  imports: [TournamentEngineModule, UploadsModule, NotificationsModule],
  controllers: [MatchesController],
  providers: [MatchesService, MatchVetoService],
  exports: [MatchesService],
})
export class MatchesModule {}
