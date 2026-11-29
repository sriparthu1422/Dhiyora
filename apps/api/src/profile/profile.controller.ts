import type { MyAccessResponse, ProfileResponse, UpdateProfileRequest } from '@dhiyora/types';
import { updateProfileSchema } from '@dhiyora/validation';
import { Body, Controller, Get, Patch } from '@nestjs/common';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { ProfileService } from './profile.service.js';

@Controller('me')
export class ProfileController {
  constructor(private readonly profiles: ProfileService) {}

  @Get('profile')
  async get(@CurrentAuth() auth: AuthContext): Promise<ProfileResponse> {
    return { profile: await this.profiles.get(auth.user.id) };
  }

  @Patch('profile')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(updateProfileSchema)) body: UpdateProfileRequest,
  ): Promise<ProfileResponse> {
    return { profile: await this.profiles.update(auth.user, body) };
  }

  @Get('access')
  async access(@CurrentAuth() auth: AuthContext): Promise<MyAccessResponse> {
    return { memberships: await this.profiles.memberships(auth.user) };
  }
}
