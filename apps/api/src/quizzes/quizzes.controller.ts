import type {
  AdjustMarksRequest,
  AttemptResponse,
  ClassQuizzesResponse,
  CreateQuizRequest,
  MoveQuestionRequest,
  QuestionInput,
  QuizAttemptsResponse,
  QuizResponse,
  SaveAnswersRequest,
  StaffAttemptResponse,
  StudentQuizzesResponse,
  TeacherQuizzesResponse,
  UpdateQuizRequest,
} from '@dhiyora/types';
import {
  adjustMarksSchema,
  createQuizSchema,
  moveQuestionSchema,
  questionInputSchema,
  saveAnswersSchema,
  updateQuizSchema,
} from '@dhiyora/validation';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { AccountRateLimit } from '../common/rate-limits.js';
import type { Request } from 'express';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { requestContext } from '../auth/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { QuizAttemptsService } from './quiz-attempts.service.js';
import { QuizzesService } from './quizzes.service.js';

/** Autosave: about one save per second per student is plenty. */
export const ANSWER_RATE_LIMIT = { limit: 120, ttl: 60_000 };

/**
 * Quizzes of one class (Phase 1.9). The class's school is not in the URL: ClassAccessService
 * checks the user's roles against the class's own school on every request.
 */
@Controller('classes/:classId/quizzes')
export class ClassQuizzesController {
  constructor(
    private readonly quizzes: QuizzesService,
    private readonly attempts: QuizAttemptsService,
  ) {}

  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
  ): Promise<ClassQuizzesResponse> {
    return this.quizzes.listForClass(auth.user, classId);
  }

  @Post()
  async create(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Body(new ZodValidationPipe(createQuizSchema)) body: CreateQuizRequest,
    @Req() req: Request,
  ): Promise<QuizResponse> {
    return { quiz: await this.quizzes.create(auth.user, classId, body, requestContext(req)) };
  }

  @Get(':quizId')
  async detail(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('quizId') quizId: string,
  ): Promise<QuizResponse> {
    return { quiz: await this.quizzes.detail(auth.user, classId, quizId) };
  }

  @Patch(':quizId')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('quizId') quizId: string,
    @Body(new ZodValidationPipe(updateQuizSchema)) body: UpdateQuizRequest,
    @Req() req: Request,
  ): Promise<QuizResponse> {
    return {
      quiz: await this.quizzes.update(auth.user, classId, quizId, body, requestContext(req)),
    };
  }

  @Post(':quizId/publish')
  @HttpCode(HttpStatus.OK)
  async publish(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('quizId') quizId: string,
    @Req() req: Request,
  ): Promise<QuizResponse> {
    return { quiz: await this.quizzes.publish(auth.user, classId, quizId, requestContext(req)) };
  }

  @Post(':quizId/unpublish')
  @HttpCode(HttpStatus.OK)
  async unpublish(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('quizId') quizId: string,
    @Req() req: Request,
  ): Promise<QuizResponse> {
    return {
      quiz: await this.quizzes.unpublish(auth.user, classId, quizId, requestContext(req)),
    };
  }

  @Delete(':quizId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('quizId') quizId: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.quizzes.remove(auth.user, classId, quizId, requestContext(req));
  }

  // ── Questions (drafts only) ──────────────────────────────────────────

  @Post(':quizId/questions')
  async addQuestion(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('quizId') quizId: string,
    @Body(new ZodValidationPipe(questionInputSchema)) body: QuestionInput,
    @Req() req: Request,
  ): Promise<QuizResponse> {
    return {
      quiz: await this.quizzes.addQuestion(auth.user, classId, quizId, body, requestContext(req)),
    };
  }

  @Put(':quizId/questions/:questionId')
  async updateQuestion(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('quizId') quizId: string,
    @Param('questionId') questionId: string,
    @Body(new ZodValidationPipe(questionInputSchema)) body: QuestionInput,
    @Req() req: Request,
  ): Promise<QuizResponse> {
    return {
      quiz: await this.quizzes.updateQuestion(
        auth.user,
        classId,
        quizId,
        questionId,
        body,
        requestContext(req),
      ),
    };
  }

  @Delete(':quizId/questions/:questionId')
  async removeQuestion(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('quizId') quizId: string,
    @Param('questionId') questionId: string,
    @Req() req: Request,
  ): Promise<QuizResponse> {
    return {
      quiz: await this.quizzes.removeQuestion(
        auth.user,
        classId,
        quizId,
        questionId,
        requestContext(req),
      ),
    };
  }

  @Post(':quizId/questions/:questionId/move')
  @HttpCode(HttpStatus.OK)
  async moveQuestion(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('quizId') quizId: string,
    @Param('questionId') questionId: string,
    @Body(new ZodValidationPipe(moveQuestionSchema)) body: MoveQuestionRequest,
  ): Promise<QuizResponse> {
    return {
      quiz: await this.quizzes.moveQuestion(auth.user, classId, quizId, questionId, body.direction),
    };
  }

  // ── Attempts: student ────────────────────────────────────────────────

  @Post(':quizId/attempts')
  async start(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('quizId') quizId: string,
    @Req() req: Request,
  ): Promise<AttemptResponse> {
    return {
      attempt: await this.attempts.start(auth.user, classId, quizId, requestContext(req)),
    };
  }

  @Put(':quizId/attempts/:attemptId/answers')
  @AccountRateLimit(ANSWER_RATE_LIMIT)
  async save(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('quizId') quizId: string,
    @Param('attemptId') attemptId: string,
    @Body(new ZodValidationPipe(saveAnswersSchema)) body: SaveAnswersRequest,
  ): Promise<AttemptResponse> {
    return {
      attempt: await this.attempts.save(auth.user, classId, quizId, attemptId, body.answers),
    };
  }

  @Post(':quizId/attempts/:attemptId/submit')
  @HttpCode(HttpStatus.OK)
  async submit(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('quizId') quizId: string,
    @Param('attemptId') attemptId: string,
    @Body(new ZodValidationPipe(saveAnswersSchema)) body: SaveAnswersRequest,
    @Req() req: Request,
  ): Promise<AttemptResponse> {
    return {
      attempt: await this.attempts.submit(
        auth.user,
        classId,
        quizId,
        attemptId,
        body.answers,
        requestContext(req),
      ),
    };
  }

  // ── Attempts: teacher and school administrators ──────────────────────

  @Get(':quizId/attempts')
  listAttempts(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('quizId') quizId: string,
  ): Promise<QuizAttemptsResponse> {
    return this.attempts.list(auth.user, classId, quizId);
  }

  /** Students get their own attempt view; staff get the full review with correct answers. */
  @Get(':quizId/attempts/:attemptId')
  async attempt(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('quizId') quizId: string,
    @Param('attemptId') attemptId: string,
  ): Promise<AttemptResponse | StaffAttemptResponse> {
    const { viewerRole } = await this.quizzes.viewable(auth.user, classId, quizId);
    if (viewerRole === 'student') {
      return { attempt: await this.attempts.view(auth.user, classId, quizId, attemptId) };
    }
    return { attempt: await this.attempts.staffDetail(auth.user, classId, quizId, attemptId) };
  }

  @Put(':quizId/attempts/:attemptId/marks')
  async adjust(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('quizId') quizId: string,
    @Param('attemptId') attemptId: string,
    @Body(new ZodValidationPipe(adjustMarksSchema)) body: AdjustMarksRequest,
    @Req() req: Request,
  ): Promise<StaffAttemptResponse> {
    return {
      attempt: await this.attempts.adjust(
        auth.user,
        classId,
        quizId,
        attemptId,
        body.marks,
        requestContext(req),
      ),
    };
  }
}

@Controller('me')
export class MyQuizzesController {
  constructor(private readonly quizzes: QuizzesService) {}

  /** Quizzes in the classes you teach. */
  @Get('teaching-quizzes')
  async teaching(@CurrentAuth() auth: AuthContext): Promise<TeacherQuizzesResponse> {
    return { quizzes: await this.quizzes.listTeaching(auth.user) };
  }

  /** Published quizzes in the classes you are enrolled in, with your attempts. */
  @Get('quizzes')
  async enrolled(@CurrentAuth() auth: AuthContext): Promise<StudentQuizzesResponse> {
    return { quizzes: await this.quizzes.listEnrolled(auth.user) };
  }
}
