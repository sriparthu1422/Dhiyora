import { Module } from '@nestjs/common';
import { ClassesModule } from '../classes/classes.module.js';
import { AttendanceController } from './attendance.controller.js';
import { AttendanceService } from './attendance.service.js';

/** Attendance (Phase 1.10). */
@Module({
  imports: [ClassesModule],
  controllers: [AttendanceController],
  providers: [AttendanceService],
})
export class AttendanceModule {}
