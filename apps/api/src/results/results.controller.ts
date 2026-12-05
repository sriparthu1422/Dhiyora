import type { ClassResultsResponse, MyResultsResponse } from '@dhiyora/types';
import { Controller, Get, Param, Req, Res } from '@nestjs/common';
import { AccountRateLimit } from '../common/rate-limits.js';
import type { Request, Response } from 'express';
import { sendCsv } from '../admin/csv-response.js';
import { EXPORT_RATE_LIMIT } from '../attendance/attendance.controller.js';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { requestContext } from '../auth/request-context.js';
import { ResultsService } from './results.service.js';

/** Results (S9-6), read-only. */
@Controller()
export class ResultsController {
  constructor(private readonly results: ResultsService) {}

  /** The class's results: the class's teacher and school administrators. */
  @Get('classes/:classId/results')
  forClass(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
  ): Promise<ClassResultsResponse> {
    return this.results.forClass(auth.user, classId);
  }

  /** S11-4: the class's results as CSV (the class's teacher and school administrators). */
  @Get('classes/:classId/results/export')
  @AccountRateLimit(EXPORT_RATE_LIMIT)
  async export(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    return sendCsv(res, await this.results.exportClassCsv(auth.user, classId, requestContext(req)));
  }

  /** Your own results in the classes you are enrolled in. */
  @Get('me/results')
  mine(@CurrentAuth() auth: AuthContext): Promise<MyResultsResponse> {
    return this.results.mine(auth.user);
  }
}
