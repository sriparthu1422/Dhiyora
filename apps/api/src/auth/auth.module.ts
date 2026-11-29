import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { CsrfGuard } from './csrf.guard.js';
import { GoogleAuthLibraryVerifier, GoogleIdentityVerifier } from './google-identity.verifier.js';
import { SessionGuard } from './session.guard.js';
import { SessionService } from './session.service.js';
import { TestAuthController } from './test-auth.controller.js';

@Module({
  controllers: [AuthController, TestAuthController],
  providers: [
    AuthService,
    SessionService,
    CsrfGuard,
    SessionGuard,
    { provide: GoogleIdentityVerifier, useClass: GoogleAuthLibraryVerifier },
  ],
  exports: [SessionService, CsrfGuard, SessionGuard],
})
export class AuthModule {}
