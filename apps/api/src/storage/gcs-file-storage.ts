import type { Readable } from 'node:stream';
import { type Bucket, Storage } from '@google-cloud/storage';
import { contentDisposition, FileStorage, type SignedUrlOptions } from './file-storage.js';

/**
 * Google Cloud Storage (S7-1). The bucket must be private (public access prevention on, uniform
 * bucket-level access). Credentials come from Application Default Credentials, e.g.
 * GOOGLE_APPLICATION_CREDENTIALS pointing to a service-account key kept outside the repository.
 * Links are V4 signed URLs that fix the content type and disposition.
 */
export class GcsFileStorage extends FileStorage {
  private readonly bucket: Bucket;

  constructor(bucketName: string, projectId?: string, storage = new Storage({ projectId })) {
    super();
    this.bucket = storage.bucket(bucketName);
  }

  async save(key: string, sourcePath: string, contentType: string): Promise<void> {
    await this.bucket.upload(sourcePath, {
      destination: key,
      contentType,
      resumable: true,
      // Never overwrite an existing object (keys are random, so a clash is a bug).
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: { cacheControl: 'private, max-age=0' },
    });
  }

  async delete(key: string): Promise<void> {
    await this.bucket.file(key).delete({ ignoreNotFound: true });
  }

  read(key: string): Promise<Readable> {
    return Promise.resolve(this.bucket.file(key).createReadStream());
  }

  async signedUrl(key: string, options: SignedUrlOptions): Promise<string> {
    const [url] = await this.bucket.file(key).getSignedUrl({
      version: 'v4',
      action: 'read',
      expires: Date.now() + options.expiresInSeconds * 1000,
      responseDisposition: contentDisposition(options.disposition, options.fileName),
      responseType: options.contentType,
    });
    return url;
  }
}
