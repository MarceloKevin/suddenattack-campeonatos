import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { UploadsController } from './uploads.controller';
import { UPLOADS_QUEUE, UploadsProcessor, UploadsScheduler } from './uploads.processor';
import { UploadsService } from './uploads.service';

@Module({
  imports: [BullModule.registerQueue({ name: UPLOADS_QUEUE })],
  controllers: [UploadsController],
  providers: [UploadsService, UploadsProcessor, UploadsScheduler],
  exports: [UploadsService],
})
export class UploadsModule {}
