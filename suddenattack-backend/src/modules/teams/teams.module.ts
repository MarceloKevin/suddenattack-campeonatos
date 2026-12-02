import { Module } from '@nestjs/common';
import { UploadsModule } from '../uploads/uploads.module';
import { TeamMembershipService } from './team-membership.service';
import {
  InvitesController,
  JoinRequestsController,
  MyInvitesController,
  TeamsController,
} from './teams.controller';
import { TeamsService } from './teams.service';

@Module({
  imports: [UploadsModule],
  controllers: [TeamsController, MyInvitesController, InvitesController, JoinRequestsController],
  providers: [TeamsService, TeamMembershipService],
  exports: [TeamsService],
})
export class TeamsModule {}
