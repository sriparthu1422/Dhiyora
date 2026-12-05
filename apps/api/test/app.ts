import { UnauthorizedException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import {
  GoogleIdentityVerifier,
  type VerifiedGoogleIdentity,
} from '../src/auth/google-identity.verifier.js';
import { DomainEvents } from '../src/events/domain-events.js';
import { JobsService } from '../src/jobs/jobs.service.js';
import { setupApp } from '../src/setup-app.js';

/** Test apps that are running, so a database reset can wait for their background work. */
const runningApps = new Set<NestExpressApplication>();

/**
 * Waits until every running test app has finished its domain events and queued jobs. A job left
 * over from the previous test (e.g. sending notifications) must not write while the tables are
 * being emptied: the two would deadlock.
 */
export async function drainBackgroundWork(): Promise<void> {
  for (const app of runningApps) {
    await app.get(DomainEvents).settled();
    await app.get(JobsService).idle();
  }
}

/** Test double: accepts only credentials registered with `register()`. No calls to Google. */
export class FakeGoogleVerifier extends GoogleIdentityVerifier {
  private readonly identities = new Map<string, VerifiedGoogleIdentity>();

  register(credential: string, identity: Partial<VerifiedGoogleIdentity> & { email: string }) {
    this.identities.set(credential, {
      subject: `sub-${credential}`,
      emailVerified: true,
      name: identity.email.split('@')[0] ?? 'User',
      picture: null,
      hostedDomain: null,
      ...identity,
    });
  }

  verify(idToken: string): Promise<VerifiedGoogleIdentity> {
    const identity = this.identities.get(idToken);
    return identity
      ? Promise.resolve(identity)
      : Promise.reject(new UnauthorizedException('Invalid Google credential'));
  }
}

/** Boots the full API (real database, real guards) with the fake Google verifier. */
export async function createTestApp(
  google = new FakeGoogleVerifier(),
): Promise<{ app: NestExpressApplication; google: FakeGoogleVerifier }> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(GoogleIdentityVerifier)
    .useValue(google)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.init();
  runningApps.add(app);
  const close = app.close.bind(app);
  app.close = async () => {
    runningApps.delete(app);
    await close();
  };
  return { app, google };
}
