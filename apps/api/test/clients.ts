import { CSRF_HEADER } from '@dhiyora/types';
import { meResponseSchema } from '@dhiyora/validation';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';

let clientNumber = 0;

/**
 * Signs in through the test-mode login as a separate browser (own cookies, own client IP so rate
 * limits are per client) and returns request helpers for that user.
 */
export async function signIn(
  app: NestExpressApplication,
  email: string,
  name = email.split('@')[0]!,
  /** A shared address, e.g. several students in one school lab. */
  address?: string,
) {
  clientNumber += 1;
  const agent = request
    .agent(app.getHttpServer())
    .set(
      'X-Forwarded-For',
      address ?? `10.2.${Math.floor(clientNumber / 250)}.${(clientNumber % 250) + 1}`,
    );
  const csrf = ((await agent.get('/api/auth/csrf')).body as { csrfToken: string }).csrfToken;
  await agent.post('/api/auth/test-login').set(CSRF_HEADER, csrf).send({ email, name }).expect(200);
  return {
    email,
    get: (path: string) => agent.get(`/api${path}`),
    post: (path: string, body?: object) =>
      agent
        .post(`/api${path}`)
        .set(CSRF_HEADER, csrf)
        .send(body ?? {}),
    patch: (path: string, body: object) =>
      agent.patch(`/api${path}`).set(CSRF_HEADER, csrf).send(body),
    put: (path: string, body: object) => agent.put(`/api${path}`).set(CSRF_HEADER, csrf).send(body),
    /** A POST whose body is raw bytes (e.g. a whiteboard change, Sprint 17). */
    postBytes: (path: string, bytes: Uint8Array, contentType: string) =>
      agent
        .post(`/api${path}`)
        .set(CSRF_HEADER, csrf)
        .set('Content-Type', contentType)
        .send(Buffer.from(bytes)),
    delete: (path: string) => agent.delete(`/api${path}`).set(CSRF_HEADER, csrf),
    /** Multipart upload: text fields plus one file in the `file` field. */
    upload: (
      path: string,
      fields: Record<string, string>,
      file?: { content: Buffer; name: string; contentType?: string },
    ) => {
      let req = agent.post(`/api${path}`).set(CSRF_HEADER, csrf);
      for (const [key, value] of Object.entries(fields)) req = req.field(key, value);
      if (file) {
        req = req.attach('file', file.content, {
          filename: file.name,
          contentType: file.contentType ?? 'application/octet-stream',
        });
      }
      return req;
    },
    /** Multipart upload: text fields (repeated when an array) plus files in the `files` field. */
    uploadMany: (
      path: string,
      fields: Record<string, string | string[]>,
      files: { content: Buffer; name: string; contentType?: string }[] = [],
    ) => {
      let req = agent.post(`/api${path}`).set(CSRF_HEADER, csrf);
      for (const [key, value] of Object.entries(fields)) {
        for (const item of Array.isArray(value) ? value : [value]) req = req.field(key, item);
      }
      for (const file of files) {
        req = req.attach('files', file.content, {
          filename: file.name,
          contentType: file.contentType ?? 'application/octet-stream',
        });
      }
      return req;
    },
    /** A GET without the session (e.g. following a signed file link from elsewhere). */
    anonymous: (url: string) => request(app.getHttpServer()).get(url),
    roles: async () => meResponseSchema.parse((await agent.get('/api/auth/me')).body).user.roles,
  };
}

export type Client = Awaited<ReturnType<typeof signIn>>;
