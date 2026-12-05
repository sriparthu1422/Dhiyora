import { Module } from '@nestjs/common';
import { ClassesModule } from '../classes/classes.module.js';
import { ClassAssignmentsController, MyAssignmentsController } from './assignments.controller.js';
import { AssignmentsService } from './assignments.service.js';
import { SubmissionsService } from './submissions.service.js';

/** Assignments and submissions (Phase 1.8). File storage comes from the global StorageModule. */
@Module({
  imports: [ClassesModule],
  controllers: [ClassAssignmentsController, MyAssignmentsController],
  providers: [AssignmentsService, SubmissionsService],
})
export class AssignmentsModule {}
