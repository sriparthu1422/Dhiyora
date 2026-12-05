import type { ClassResultsResponse, MyResultsResponse } from '@dhiyora/types';
import { Controller, Get, Param } from '@nestjs/common';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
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

  /** Your own results in the classes you are enrolled in. */
  @Get('me/results')
  mine(@CurrentAuth() auth: AuthContext): Promise<MyResultsResponse> {
    return this.results.mine(auth.user);
  }
}
