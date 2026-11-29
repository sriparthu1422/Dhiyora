import { Global, Module } from '@nestjs/common';
import { MembershipService } from './membership.service.js';
import { PermissionsGuard } from './permissions.guard.js';

@Global()
@Module({
  providers: [MembershipService, PermissionsGuard],
  exports: [MembershipService, PermissionsGuard],
})
export class AccessModule {}
