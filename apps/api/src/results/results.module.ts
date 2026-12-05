import { Module } from '@nestjs/common';
import { ClassesModule } from '../classes/classes.module.js';
import { QuizzesModule } from '../quizzes/quizzes.module.js';
import { ResultsController } from './results.controller.js';
import { ResultsService } from './results.service.js';

/** Results of assignments and quizzes (S9-6). */
@Module({
  imports: [ClassesModule, QuizzesModule],
  controllers: [ResultsController],
  providers: [ResultsService],
})
export class ResultsModule {}
