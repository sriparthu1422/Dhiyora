import { Module } from '@nestjs/common';
import { ClassAccessService } from './class-access.service.js';
import {
  ClassController,
  JoinController,
  MyClassesController,
  SchoolClassesController,
} from './classes.controller.js';
import { ClassesService } from './classes.service.js';
import { EnrollmentsService } from './enrollments.service.js';

@Module({
  controllers: [ClassController, SchoolClassesController, MyClassesController, JoinController],
  providers: [ClassAccessService, ClassesService, EnrollmentsService],
  exports: [ClassAccessService, EnrollmentsService],
})
export class ClassesModule {}
