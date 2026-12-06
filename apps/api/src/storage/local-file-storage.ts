import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, copyFile, mkdir, rm } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { dirname, resolve, sep } from 'node:path';
import { type FileDisposition, FileStorage, type SignedUrlOptions } from './file-storage.js';

/** What a local file link grants: one object, served one way, until `exp` (ms since epoch). */
export interface LocalLinkPayload {
  k: string;
  exp: number;
  d: FileDisposition;
  n: string;
  t: string;
}

/**
 * Development and test storage (S7-1): files in a folder on this machine. Links imitate signed
 * cloud-storage URLs: an HMAC-signed token naming the object, how to serve it and when it expires,
 * checked by LocalFilesController. Refused in production (see config/env.ts).
 */
export class LocalFileStorage extends FileStorage {
  readonly root: string;
  private readonly secret: Buffer;

  constructor(root: string, secret?: string) {
    super();
    this.root = resolve(root);
    this.secret = secret ? Buffer.from(secret) : randomBytes(32);
  }

  /** The absolute path of `key`, refusing keys that would leave the storage folder. */
  pathFor(key: string): string {
    const path = resolve(this.root, key);
    if (!path.startsWith(this.root + sep)) throw new Error('Invalid storage key');
    return path;
  }

  async save(key: string, sourcePath: string): Promise<void> {
    const target = this.pathFor(key);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(sourcePath, target);
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }

  async read(key: string): Promise<Readable> {
    const path = this.pathFor(key);
    await access(path); // a missing file fails here, not later while streaming
    return createReadStream(path);
  }

  signedUrl(key: string, options: SignedUrlOptions): Promise<string> {
    const payload: LocalLinkPayload = {
      k: key,
      exp: Date.now() + options.expiresInSeconds * 1000,
      d: options.disposition,
      n: options.fileName,
      t: options.contentType,
    };
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return Promise.resolve(`/api/files/local/${body}.${this.sign(body)}`);
  }

  /** The link's payload if its signature is valid and it has not expired; otherwise null. */
  verify(token: string, now = Date.now()): LocalLinkPayload | null {
    const [body, signature] = token.split('.');
    if (!body || !signature) return null;
    const expected = Buffer.from(this.sign(body));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    try {
      const payload = JSON.parse(Buffer.from(body, 'base64url').toString()) as LocalLinkPayload;
      return payload.exp > now ? payload : null;
    } catch {
      return null;
    }
  }

  private sign(body: string): string {
    return createHmac('sha256', this.secret).update(body).digest('base64url');
  }
}
