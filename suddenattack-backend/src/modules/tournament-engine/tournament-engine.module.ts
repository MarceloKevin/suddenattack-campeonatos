import { Module } from '@nestjs/common';
import { TournamentsModule } from '../tournaments/tournaments.module';
import { TournamentEngineController } from './tournament-engine.controller';
import { TournamentEngineService } from './tournament-engine.service';

@Module({
  imports: [TournamentsModule],
  controllers: [TournamentEngineController],
  providers: [TournamentEngineService],
  exports: [TournamentEngineService],
})
export class TournamentEngineModule {}
