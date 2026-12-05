import { mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MaterialFileType } from '@dhiyora/validation';
import {
  BadRequestException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { detectFileType } from './file-signature.js';

/** Uploads are written here first, checked, copied to storage and then removed. */
export const UPLOAD_TEMP_DIR = join(tmpdir(), 'dhiyora-uploads');
mkdirSync(UPLOAD_TEMP_DIR, { recursive: true });

/** Uploads allowed per client per minute. */
export const UPLOAD_RATE_LIMIT = { limit: 30, ttl: 60_000 };

/** The parts of an uploaded file (written to UPLOAD_TEMP_DIR by the upload interceptor). */
export interface UploadedFileInfo {
  path: string;
  originalname: string;
  mimetype: string;
  size: number;
}

/** Content types a browser may report when it does not know a file's type. */
const UNDECLARED_TYPES = new Set(['', 'application/octet-stream']);

export interface FileRules {
  /** The allowed type for a file name, or undefined when the type is not allowed. */
  typeForName: (fileName: string) => MaterialFileType | undefined;
  /** Message when the extension is not allowed. */
  notAllowed: string;
  /** Message when the file is larger than its type allows. */
  tooLarge: (type: MaterialFileType) => string;
}

/**
 * S7-3 / S8-4: the extension must be allowed, the browser's declared type (if any) must match it,
 * and the content must really be that type. The size limit depends on the type.
 */
export async function checkUploadedFile(
  file: UploadedFileInfo,
  fileName: string,
  rules: FileRules,
): Promise<MaterialFileType> {
  const type = rules.typeForName(fileName);
  if (!type) throw new UnsupportedMediaTypeException(rules.notAllowed);
  if (file.size === 0) throw new BadRequestException('This file is empty.');
  if (file.size > type.maxBytes) throw new PayloadTooLargeException(rules.tooLarge(type));
  const declared = file.mimetype.toLowerCase();
  const detected = await detectFileType(file.path);
  if (
    (!UNDECLARED_TYPES.has(declared) && declared !== type.mimeType) ||
    detected !== type.mimeType
  ) {
    throw new UnsupportedMediaTypeException(
      'The file’s content does not match its name. Check the file and try again.',
    );
  }
  return type;
}

/** Removes temporary upload files (after they were copied to storage, or rejected). */
export async function removeTemporaryUploads(files: (UploadedFileInfo | undefined)[]) {
  await Promise.all(
    files.filter((file) => file !== undefined).map((file) => rm(file.path, { force: true })),
  );
}
