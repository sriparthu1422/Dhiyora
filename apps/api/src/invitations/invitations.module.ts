import { Module } from '@nestjs/common';
import { ClassesModule } from '../classes/classes.module.js';
import {
  ClassInvitationsController,
  MyInvitationsController,
  SchoolInvitationsController,
} from './invitations.controller.js';
import { InvitationsService } from './invitations.service.js';

@Module({
  imports: [ClassesModule],
  controllers: [SchoolInvitationsController, MyInvitationsController, ClassInvitationsController],
  providers: [InvitationsService],
})
export class InvitationsModule {}
