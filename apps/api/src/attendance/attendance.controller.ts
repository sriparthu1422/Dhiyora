import type {
  AttendanceSheetResponse,
  AttendanceSummaryResponse,
  MyAttendanceResponse,
  SaveAttendanceRequest,
} from '@dhiyora/types';
import {
  attendanceRangeSchema,
  calendarDateSchema,
  saveAttendanceSchema,
} from '@dhiyora/validation';
import { Body, Controller, Get, Param, Put, Query, Req, Res } from '@nestjs/common';
import { AccountRateLimit } from '../common/rate-limits.js';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { requestContext } from '../auth/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { contentDisposition } from '../storage/file-storage.js';
import { AttendanceService } from './attendance.service.js';

export const SAVE_RATE_LIMIT = { limit: 60, ttl: 60_000 };
export const EXPORT_RATE_LIMIT = { limit: 20, ttl: 60_000 };

type Range = z.infer<typeof attendanceRangeSchema>;

/** Attendance (Phase 1.10, S10-1 to S10-5). */
@Controller()
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  /** The marking sheet for a day (default: today in the school's time zone). */
  @Get('classes/:classId/attendance')
  sheet(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Query('date', new ZodValidationPipe(calendarDateSchema.optional())) date?: string,
  ): Promise<AttendanceSheetResponse> {
    return this.attendance.sheet(auth.user, classId, date);
  }

  @Get('classes/:classId/attendance/summary')
  summary(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Query(new ZodValidationPipe(attendanceRangeSchema)) range: Range,
  ): Promise<AttendanceSummaryResponse> {
    return this.attendance.summary(auth.user, classId, range.from, range.to);
  }

  @Get('classes/:classId/attendance/export')
  @AccountRateLimit(EXPORT_RATE_LIMIT)
  async export(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Query(new ZodValidationPipe(attendanceRangeSchema)) range: Range,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const { fileName, csv } = await this.attendance.exportCsv(
      auth.user,
      classId,
      range.from,
      range.to,
      requestContext(req),
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', contentDisposition('attachment', fileName));
    res.setHeader('Cache-Control', 'private, no-store');
    return csv;
  }

  @Put('classes/:classId/attendance/:date')
  @AccountRateLimit(SAVE_RATE_LIMIT)
  save(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('date', new ZodValidationPipe(calendarDateSchema)) date: string,
    @Body(new ZodValidationPipe(saveAttendanceSchema)) body: SaveAttendanceRequest,
    @Req() req: Request,
  ): Promise<AttendanceSheetResponse> {
    return this.attendance.save(auth.user, classId, date, body, requestContext(req));
  }

  /** ATT-02: your own attendance. */
  @Get('me/attendance')
  mine(@CurrentAuth() auth: AuthContext): Promise<MyAttendanceResponse> {
    return this.attendance.mine(auth.user);
  }
}
