import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';

/** Global HTTP configuration shared by the running server and the integration tests. */
export function setupApp(app: NestExpressApplication): void {
  // All routes live under /api so the web app can forward /api/* without rewriting paths.
  app.setGlobalPrefix('api');
  // Requests arrive through the Next.js server on the same machine: trust its X-Forwarded-For
  // so rate limits and session records use the real client IP.
  app.set('trust proxy', 'loopback');
  app.use(helmet());
  app.use(cookieParser());
  app.enableShutdownHooks();
}
