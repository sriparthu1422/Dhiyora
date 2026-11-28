import type { INestApplication } from '@nestjs/common';

/** Global HTTP configuration shared by the running server and the integration tests. */
export function setupApp(app: INestApplication): void {
  // All routes live under /api so the web app can forward /api/* without rewriting paths.
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
}
