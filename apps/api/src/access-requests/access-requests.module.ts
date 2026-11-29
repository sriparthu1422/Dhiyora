import { Module } from '@nestjs/common';
import {
  MyAccessRequestsController,
  SchoolAccessRequestsController,
} from './access-requests.controller.js';
import { AccessRequestsService } from './access-requests.service.js';

@Module({
  controllers: [MyAccessRequestsController, SchoolAccessRequestsController],
  providers: [AccessRequestsService],
})
export class AccessRequestsModule {}
