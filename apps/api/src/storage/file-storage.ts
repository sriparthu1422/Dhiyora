import type { Readable } from 'node:stream';

/** How a browser should handle a file link: show it, or save it. */
export type FileDisposition = 'inline' | 'attachment';

export interface SignedUrlOptions {
  disposition: FileDisposition;
  /** The name the browser shows or saves the file as. */
  fileName: string;
  /** The content type the file is served with (never guessed by the browser). */
  contentType: string;
  /** How long the link works. */
  expiresInSeconds: number;
}

/**
 * Where uploaded files are kept (S7-1). Every object is private: users reach a file only through a
 * short-lived signed link issued after the API has checked their access.
 *
 * Implementations: LocalFileStorage (development and automated tests) and GcsFileStorage
 * (Google Cloud Storage, required in production).
 */
export abstract class FileStorage {
  /** Copies the file at `sourcePath` into storage under `key`. */
  abstract save(key: string, sourcePath: string, contentType: string): Promise<void>;

  /** Removes the object. Removing an object that does not exist is not an error. */
  abstract delete(key: string): Promise<void>;

  /** A link to the object that stops working after `expiresInSeconds`. */
  abstract signedUrl(key: string, options: SignedUrlOptions): Promise<string>;

  /**
   * The object's content, for the API to serve itself after checking access (Sprint 17:
   * whiteboard images are served from the site's own address so the board can be exported).
   */
  abstract read(key: string): Promise<Readable>;
}

/** How long file links work (S7 plan: 5 minutes). */
export const FILE_LINK_TTL_SECONDS = 5 * 60;

const encodeRfc5987 = (value: string) =>
  encodeURIComponent(value).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/**
 * A Content-Disposition header value with a plain ASCII fallback name and the exact UTF-8 name
 * (RFC 6266 / RFC 5987), so names with quotes or non-English letters are safe and preserved.
 */
export function contentDisposition(disposition: FileDisposition, fileName: string): string {
  const fallback = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\%]/g, '_');
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encodeRfc5987(fileName)}`;
}

/**
 * The uploaded file name made safe for storing and showing: no folders, no control characters,
 * at most 200 characters (the extension is kept).
 */
export function safeFileName(original: string): string {
  const base = original.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex -- removing control characters is the point
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (cleaned.length <= 200) return cleaned || 'file';
  const dot = cleaned.lastIndexOf('.');
  const ext = dot > 0 && cleaned.length - dot <= 10 ? cleaned.slice(dot) : '';
  return cleaned.slice(0, 200 - ext.length) + ext;
}
