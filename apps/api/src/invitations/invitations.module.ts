import { Module } from '@nestjs/common';
import { MyInvitationsController, SchoolInvitationsController } from './invitations.controller.js';
import { InvitationsService } from './invitations.service.js';

@Module({
  controllers: [SchoolInvitationsController, MyInvitationsController],
  providers: [InvitationsService],
})
export class InvitationsModule {}
