import type {
  AssignmentFileResponse,
  AssignmentResponse,
  ClassAssignmentsResponse,
  CreateAssignmentRequest,
  GradeSubmissionRequest,
  MySubmissionResponse,
  StudentAssignmentsResponse,
  SubmissionResponse,
  SubmissionsResponse,
  SubmitAssignmentFields,
  TeacherAssignmentsResponse,
  UpdateAssignmentRequest,
} from '@dhiyora/types';
import {
  ASSIGNMENT_MAX_FILE_BYTES,
  ASSIGNMENT_MAX_FILES,
  createAssignmentSchema,
  gradeSubmissionSchema,
  submitAssignmentFieldsSchema,
  updateAssignmentSchema,
} from '@dhiyora/validation';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Redirect,
  Req,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { AccountRateLimit } from '../common/rate-limits.js';
import type { Request } from 'express';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { requestContext } from '../auth/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  removeTemporaryUploads,
  UPLOAD_RATE_LIMIT,
  UPLOAD_TEMP_DIR,
  type UploadedFileInfo,
} from '../storage/uploads.js';
import { AssignmentsService } from './assignments.service.js';
import { SubmissionsService } from './submissions.service.js';

/** One teacher attachment per request. */
const attachmentInterceptor = FileInterceptor('file', {
  dest: UPLOAD_TEMP_DIR,
  limits: { fileSize: ASSIGNMENT_MAX_FILE_BYTES, files: 1, fields: 0, parts: 2 },
});

/** A hand-in: the answer text, the files to keep and up to 5 new files. */
const handInInterceptor = FilesInterceptor('files', ASSIGNMENT_MAX_FILES, {
  dest: UPLOAD_TEMP_DIR,
  limits: {
    fileSize: ASSIGNMENT_MAX_FILE_BYTES,
    files: ASSIGNMENT_MAX_FILES,
    fields: ASSIGNMENT_MAX_FILES + 1,
    // 20,000 characters of up to 4 bytes each.
    fieldSize: 80_000,
    parts: ASSIGNMENT_MAX_FILES * 2 + 1,
  },
});

/**
 * Assignments of one class (Phase 1.8). The class's school is not in the URL: ClassAccessService
 * checks the user's roles against the class's own school on every request.
 */
@Controller('classes/:classId/assignments')
export class ClassAssignmentsController {
  constructor(
    private readonly assignments: AssignmentsService,
    private readonly submissions: SubmissionsService,
  ) {}

  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
  ): Promise<ClassAssignmentsResponse> {
    return this.assignments.listForClass(auth.user, classId);
  }

  @Post()
  async create(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Body(new ZodValidationPipe(createAssignmentSchema)) body: CreateAssignmentRequest,
    @Req() req: Request,
  ): Promise<AssignmentResponse> {
    return {
      assignment: await this.assignments.create(auth.user, classId, body, requestContext(req)),
    };
  }

  @Get(':assignmentId')
  async detail(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
  ): Promise<AssignmentResponse> {
    return { assignment: await this.assignments.detail(auth.user, classId, assignmentId) };
  }

  @Patch(':assignmentId')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Body(new ZodValidationPipe(updateAssignmentSchema)) body: UpdateAssignmentRequest,
    @Req() req: Request,
  ): Promise<AssignmentResponse> {
    return {
      assignment: await this.assignments.update(
        auth.user,
        classId,
        assignmentId,
        body,
        requestContext(req),
      ),
    };
  }

  @Post(':assignmentId/publish')
  @HttpCode(HttpStatus.OK)
  async publish(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Req() req: Request,
  ): Promise<AssignmentResponse> {
    return {
      assignment: await this.assignments.publish(
        auth.user,
        classId,
        assignmentId,
        requestContext(req),
      ),
    };
  }

  @Post(':assignmentId/unpublish')
  @HttpCode(HttpStatus.OK)
  async unpublish(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Req() req: Request,
  ): Promise<AssignmentResponse> {
    return {
      assignment: await this.assignments.unpublish(
        auth.user,
        classId,
        assignmentId,
        requestContext(req),
      ),
    };
  }

  @Delete(':assignmentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.assignments.remove(auth.user, classId, assignmentId, requestContext(req));
  }

  // ── Teacher attachments ──────────────────────────────────────────────

  @Post(':assignmentId/attachments')
  @AccountRateLimit(UPLOAD_RATE_LIMIT)
  @UseInterceptors(attachmentInterceptor)
  async addAttachment(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @UploadedFile() file: UploadedFileInfo | undefined,
    @Req() req: Request,
  ): Promise<AssignmentFileResponse> {
    try {
      return {
        file: await this.assignments.addAttachment(
          auth.user,
          classId,
          assignmentId,
          file,
          requestContext(req),
        ),
      };
    } finally {
      await removeTemporaryUploads([file]);
    }
  }

  @Delete(':assignmentId/attachments/:fileId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeAttachment(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Param('fileId') fileId: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.assignments.removeAttachment(
      auth.user,
      classId,
      assignmentId,
      fileId,
      requestContext(req),
    );
  }

  /** Redirects to a 5-minute link that shows the file in the browser (PDF, images). */
  @Get(':assignmentId/files/:fileId/view')
  @Redirect()
  @Header('Cache-Control', 'no-store')
  async viewFile(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Param('fileId') fileId: string,
  ) {
    return {
      url: await this.assignments.fileLink(auth.user, classId, assignmentId, fileId, 'view'),
      statusCode: HttpStatus.FOUND,
    };
  }

  /** Redirects to a 5-minute link that saves the file. */
  @Get(':assignmentId/files/:fileId/download')
  @Redirect()
  @Header('Cache-Control', 'no-store')
  async downloadFile(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Param('fileId') fileId: string,
  ) {
    return {
      url: await this.assignments.fileLink(auth.user, classId, assignmentId, fileId, 'download'),
      statusCode: HttpStatus.FOUND,
    };
  }

  // ── Student hand-in ──────────────────────────────────────────────────

  @Post(':assignmentId/submission')
  @HttpCode(HttpStatus.OK)
  @AccountRateLimit(UPLOAD_RATE_LIMIT)
  @UseInterceptors(handInInterceptor)
  async handIn(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Body(new ZodValidationPipe(submitAssignmentFieldsSchema))
    fields: Required<SubmitAssignmentFields>,
    @UploadedFiles() files: UploadedFileInfo[] | undefined,
    @Req() req: Request,
  ): Promise<MySubmissionResponse> {
    try {
      return {
        submission: await this.submissions.handIn(
          auth.user,
          classId,
          assignmentId,
          fields,
          files ?? [],
          requestContext(req),
        ),
      };
    } finally {
      await removeTemporaryUploads(files ?? []);
    }
  }

  // ── Teacher: submissions ─────────────────────────────────────────────

  @Get(':assignmentId/submissions')
  listSubmissions(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
  ): Promise<SubmissionsResponse> {
    return this.submissions.list(auth.user, classId, assignmentId);
  }

  @Get(':assignmentId/submissions/:submissionId')
  async submission(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Param('submissionId') submissionId: string,
  ): Promise<SubmissionResponse> {
    return {
      submission: await this.submissions.detail(auth.user, classId, assignmentId, submissionId),
    };
  }

  @Put(':assignmentId/submissions/:submissionId/grade')
  async grade(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('assignmentId') assignmentId: string,
    @Param('submissionId') submissionId: string,
    @Body(new ZodValidationPipe(gradeSubmissionSchema)) body: GradeSubmissionRequest,
    @Req() req: Request,
  ): Promise<SubmissionResponse> {
    return {
      submission: await this.submissions.grade(
        auth.user,
        classId,
        assignmentId,
        submissionId,
        body,
        requestContext(req),
      ),
    };
  }
}

@Controller('me')
export class MyAssignmentsController {
  constructor(private readonly assignments: AssignmentsService) {}

  /** Assignments in the classes you teach. */
  @Get('teaching-assignments')
  async teaching(@CurrentAuth() auth: AuthContext): Promise<TeacherAssignmentsResponse> {
    return { assignments: await this.assignments.listTeaching(auth.user) };
  }

  /** Published assignments in the classes you are enrolled in, with your hand-in status. */
  @Get('assignments')
  async enrolled(@CurrentAuth() auth: AuthContext): Promise<StudentAssignmentsResponse> {
    return { assignments: await this.assignments.listEnrolled(auth.user) };
  }
}
