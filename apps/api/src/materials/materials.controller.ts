import { mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  ClassMaterialsResponse,
  MaterialResponse,
  MaterialsResponse,
  UpdateMaterialRequest,
  UploadMaterialFields,
} from '@dhiyora/types';
import {
  MATERIAL_MAX_VIDEO_BYTES,
  updateMaterialSchema,
  uploadMaterialFieldsSchema,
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
  Redirect,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { requestContext } from '../auth/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { MaterialsService, type UploadedFileInfo } from './materials.service.js';

/** Uploads are written here first, checked, copied to storage and then removed. */
export const UPLOAD_TEMP_DIR = join(tmpdir(), 'dhiyora-uploads');
mkdirSync(UPLOAD_TEMP_DIR, { recursive: true });

/** Uploads allowed per client per minute. */
export const UPLOAD_RATE_LIMIT = { limit: 30, ttl: 60_000 };

const uploadInterceptor = FileInterceptor('file', {
  dest: UPLOAD_TEMP_DIR,
  // The largest allowed file (a video); smaller per-type limits are checked by the service.
  limits: { fileSize: MATERIAL_MAX_VIDEO_BYTES, files: 1, fields: 10, fieldSize: 4096, parts: 12 },
});

/**
 * Study materials of one class. The class's school is not in the URL: ClassAccessService checks the
 * user's roles against the class's own school on every request.
 */
@Controller('classes/:classId/materials')
export class ClassMaterialsController {
  constructor(private readonly materials: MaterialsService) {}

  @Post()
  @Throttle({ default: UPLOAD_RATE_LIMIT })
  @UseInterceptors(uploadInterceptor)
  async upload(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Body(new ZodValidationPipe(uploadMaterialFieldsSchema)) fields: UploadMaterialFields,
    @UploadedFile() file: UploadedFileInfo | undefined,
    @Req() req: Request,
  ): Promise<MaterialResponse> {
    try {
      return {
        material: await this.materials.upload(
          auth.user,
          classId,
          fields,
          file,
          requestContext(req),
        ),
      };
    } finally {
      if (file) await rm(file.path, { force: true });
    }
  }

  @Get()
  async list(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
  ): Promise<MaterialsResponse> {
    return { materials: await this.materials.listForClass(auth.user, classId) };
  }

  @Patch(':materialId')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('materialId') materialId: string,
    @Body(new ZodValidationPipe(updateMaterialSchema)) body: UpdateMaterialRequest,
    @Req() req: Request,
  ): Promise<MaterialResponse> {
    return {
      material: await this.materials.update(
        auth.user,
        classId,
        materialId,
        body,
        requestContext(req),
      ),
    };
  }

  @Delete(':materialId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('materialId') materialId: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.materials.remove(auth.user, classId, materialId, requestContext(req));
  }

  /** Redirects to a 5-minute link that shows the file in the browser (PDF, images, video). */
  @Get(':materialId/view')
  @Redirect()
  @Header('Cache-Control', 'no-store')
  async view(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('materialId') materialId: string,
  ) {
    return {
      url: await this.materials.link(auth.user, classId, materialId, 'view'),
      statusCode: HttpStatus.FOUND,
    };
  }

  /** Redirects to a 5-minute link that saves the file. */
  @Get(':materialId/download')
  @Redirect()
  @Header('Cache-Control', 'no-store')
  async download(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('materialId') materialId: string,
  ) {
    return {
      url: await this.materials.link(auth.user, classId, materialId, 'download'),
      statusCode: HttpStatus.FOUND,
    };
  }
}

@Controller('me')
export class MyMaterialsController {
  constructor(private readonly materials: MaterialsService) {}

  /** Materials in the classes you teach. */
  @Get('teaching-materials')
  async teaching(@CurrentAuth() auth: AuthContext): Promise<ClassMaterialsResponse> {
    return { materials: await this.materials.listTeaching(auth.user) };
  }

  /** Published materials in the classes you are enrolled in. */
  @Get('materials')
  async enrolled(@CurrentAuth() auth: AuthContext): Promise<ClassMaterialsResponse> {
    return { materials: await this.materials.listEnrolled(auth.user) };
  }
}
