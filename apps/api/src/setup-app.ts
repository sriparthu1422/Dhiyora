import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { WHITEBOARD_UPDATE_CONTENT_TYPE } from '@dhiyora/types';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import type { Env } from './config/env.js';

/** Global HTTP configuration shared by the running server and the integration tests. */
export function setupApp(app: NestExpressApplication): void {
  // All routes live under /api so the web app can forward /api/* without rewriting paths.
  app.setGlobalPrefix('api');
  // Who may say which address a request came from (X-Forwarded-For): nobody, unless TRUST_PROXY
  // names a proxy that writes the header itself. The Next.js /api forwarding passes on the
  // browser's own header, so trusting it would let any client choose its address.
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  app.set('trust proxy', config.get('TRUST_PROXY', { infer: true }));
  app.use(helmet());
  app.use(cookieParser());
  // LiveKit's webhook (Sprint 13) is signed over its exact body, so it is read as text.
  app.useBodyParser('text', { type: 'application/webhook+json', limit: '1mb' });
  // Whiteboard changes (Sprint 17) are Yjs updates sent as raw bytes. The service allows 256 KB
  // and says so; this outer limit only stops anything far larger before it is read.
  app.useBodyParser('raw', { type: WHITEBOARD_UPDATE_CONTENT_TYPE, limit: '1mb' });
  app.enableShutdownHooks();
}
