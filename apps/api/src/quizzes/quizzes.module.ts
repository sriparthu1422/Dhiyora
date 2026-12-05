import { Module } from '@nestjs/common';
import { ClassesModule } from '../classes/classes.module.js';
import { QuizAttemptsService } from './quiz-attempts.service.js';
import { QuizMarkingService } from './quiz-marking.service.js';
import { ClassQuizzesController, MyQuizzesController } from './quizzes.controller.js';
import { QuizzesService } from './quizzes.service.js';

/** Quizzes and assessments (Phase 1.9). */
@Module({
  imports: [ClassesModule],
  controllers: [ClassQuizzesController, MyQuizzesController],
  providers: [QuizzesService, QuizAttemptsService, QuizMarkingService],
  exports: [QuizMarkingService],
})
export class QuizzesModule {}
