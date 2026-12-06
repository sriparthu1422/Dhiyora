import {
  type UpdateWhiteboardRequest,
  WHITEBOARD_UPDATE_CONTENT_TYPE,
  type WhiteboardImageResponse,
  type WhiteboardResponse,
  type WhiteboardSettingsResponse,
  type WhiteboardSnapshotResponse,
  type WhiteboardSnapshotsResponse,
} from '@dhiyora/types';
import { updateWhiteboardSchema, WHITEBOARD_IMAGE_MAX_BYTES } from '@dhiyora/validation';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UnsupportedMediaTypeException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { requestContext } from '../auth/request-context.js';
import { ADDRESS_THROTTLER, AccountRateLimit } from '../common/rate-limits.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  removeTemporaryUploads,
  UPLOAD_RATE_LIMIT,
  UPLOAD_TEMP_DIR,
  type UploadedFileInfo,
} from '../storage/uploads.js';
import {
  WHITEBOARD_COPY_RATE_LIMIT,
  WHITEBOARD_UPDATE_RATE_LIMIT,
  WhiteboardService,
} from './whiteboard.service.js';

const imageInterceptor = FileInterceptor('file', {
  dest: UPLOAD_TEMP_DIR,
  limits: { fileSize: WHITEBOARD_IMAGE_MAX_BYTES, files: 1, fields: 2, fieldSize: 256, parts: 3 },
});

/**
 * The whiteboard of one live session (Sprint 17, ADR 0020). Signed in and CSRF-checked. Board
 * changes arrive as raw bytes (a Yjs update) with WHITEBOARD_UPDATE_CONTENT_TYPE.
 */
@Controller('live-sessions/:sessionId/whiteboard')
export class WhiteboardController {
  constructor(private readonly whiteboard: WhiteboardService) {}

  @Get()
  async board(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Query('since') since?: string,
  ): Promise<WhiteboardResponse> {
    return { board: await this.whiteboard.get(auth.user, sessionId, since) };
  }

  /**
   * One batch of changes. The per-address limit is skipped here: a person drawing sends about ten
   * a second, and a school lab shares one address. The per-account limit still applies.
   */
  @Post('updates')
  @HttpCode(HttpStatus.NO_CONTENT)
  @SkipThrottle({ [ADDRESS_THROTTLER]: true })
  @AccountRateLimit(WHITEBOARD_UPDATE_RATE_LIMIT)
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Query('epoch') epoch: string | undefined,
    @Body() body: unknown,
  ): Promise<void> {
    if (!Buffer.isBuffer(body)) {
      throw new UnsupportedMediaTypeException(
        `Send whiteboard changes as ${WHITEBOARD_UPDATE_CONTENT_TYPE}.`,
      );
    }
    if (!epoch || !/^\d{1,9}$/.test(epoch)) {
      throw new BadRequestException('Say which version of the board the change is for.');
    }
    await this.whiteboard.applyUpdate(auth.user, sessionId, Number(epoch), new Uint8Array(body));
  }

  @Patch()
  async settings(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Body(new ZodValidationPipe(updateWhiteboardSchema)) body: UpdateWhiteboardRequest,
    @Req() req: Request,
  ): Promise<WhiteboardSettingsResponse> {
    return {
      studentsCanDraw: await this.whiteboard.setStudentsCanDraw(
        auth.user,
        sessionId,
        body.studentsCanDraw,
        requestContext(req),
      ),
    };
  }

  @Get('snapshots')
  async snapshots(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
  ): Promise<WhiteboardSnapshotsResponse> {
    return { snapshots: await this.whiteboard.listSnapshots(auth.user, sessionId) };
  }

  @Post('snapshots')
  @AccountRateLimit(WHITEBOARD_COPY_RATE_LIMIT)
  async save(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Req() req: Request,
  ): Promise<WhiteboardSnapshotResponse> {
    return {
      snapshot: await this.whiteboard.saveSnapshot(auth.user, sessionId, requestContext(req)),
    };
  }

  @Post('snapshots/:snapshotId/restore')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AccountRateLimit(WHITEBOARD_COPY_RATE_LIMIT)
  restore(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Param('snapshotId') snapshotId: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.whiteboard.restore(auth.user, sessionId, snapshotId, requestContext(req));
  }

  @Post('images')
  @AccountRateLimit(UPLOAD_RATE_LIMIT)
  @UseInterceptors(imageInterceptor)
  async upload(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @UploadedFile() file: UploadedFileInfo | undefined,
  ): Promise<WhiteboardImageResponse> {
    try {
      return { image: await this.whiteboard.uploadImage(auth.user, sessionId, file) };
    } finally {
      await removeTemporaryUploads([file]);
    }
  }

  /** Served from the site's own address after the access check (D7), never cached publicly. */
  @Get('images/:fileId')
  async image(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId') sessionId: string,
    @Param('fileId') fileId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const image = await this.whiteboard.openImage(auth.user, sessionId, fileId);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    return new StreamableFile(image.stream, {
      type: image.mimeType,
      length: image.sizeBytes,
    });
  }
}
