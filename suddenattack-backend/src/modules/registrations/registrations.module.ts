import { Module } from '@nestjs/common';
import { TournamentEngineModule } from '../tournament-engine/tournament-engine.module';
import { MixEntriesService } from './mix-entries.service';
import { RegistrationsController } from './registrations.controller';
import { TeamEntriesService } from './team-entries.service';

@Module({
  imports: [TournamentEngineModule],
  controllers: [RegistrationsController],
  providers: [TeamEntriesService, MixEntriesService],
  exports: [TeamEntriesService, MixEntriesService],
})
export class RegistrationsModule {}
