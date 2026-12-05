import { open } from 'node:fs/promises';

/**
 * Detects a file's real type from its content ("magic bytes"), for the types allowed as study
 * materials (S7-3). Returns the content type, or null when the content is not one of them.
 * Written in-house (S7-2) instead of adding a file-type detection package.
 */
export async function detectFileType(path: string): Promise<string | null> {
  const file = await open(path, 'r');
  try {
    const { size } = await file.stat();
    const head = Buffer.alloc(Math.min(size, 64));
    await file.read(head, 0, head.length, 0);
    const simple = detectFromHead(head);
    if (simple) return simple;
    if (startsWith(head, [0x50, 0x4b, 0x03, 0x04])) {
      return officeTypeFromNames(await readZipEntryNames(file, size));
    }
    return null;
  } finally {
    await file.close();
  }
}

function startsWith(buf: Buffer, bytes: number[], offset = 0): boolean {
  return bytes.every((b, i) => buf[offset + i] === b);
}

const ascii = (buf: Buffer, start: number, end: number) => buf.toString('latin1', start, end);

/** MP4 "ftyp" brands accepted as MP4 video (QuickTime `qt  ` and still-image brands are not). */
const MP4_BRANDS = /^(isom|iso[2-9]|mp41|mp42|avc1|M4V |dash|mmp4|MSNV)$/;

export function detectFromHead(head: Buffer): string | null {
  if (ascii(head, 0, 5) === '%PDF-') return 'application/pdf';
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (ascii(head, 0, 6) === 'GIF87a' || ascii(head, 0, 6) === 'GIF89a') return 'image/gif';
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return 'image/webp';
  if (ascii(head, 4, 8) === 'ftyp' && MP4_BRANDS.test(ascii(head, 8, 12))) return 'video/mp4';
  // WebM: an EBML header whose DocType is "webm" (Matroska .mkv uses "matroska").
  if (startsWith(head, [0x1a, 0x45, 0xdf, 0xa3]) && head.includes('webm', 0, 'latin1')) {
    return 'video/webm';
  }
  return null;
}

/**
 * Word, PowerPoint and Excel files are ZIP archives; their folder names tell them apart.
 * Macro-enabled files (with a VBA project) are refused.
 */
export function officeTypeFromNames(names: string[] | null): string | null {
  if (!names?.includes('[Content_Types].xml')) return null;
  if (names.some((n) => n.toLowerCase().endsWith('vbaproject.bin'))) return null;
  const has = (prefix: string) => names.some((n) => n.startsWith(prefix));
  if (has('word/')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (has('ppt/')) {
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  }
  if (has('xl/')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  return null;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_ENTRY_SIGNATURE = 0x02014b50;
const MAX_CENTRAL_DIRECTORY_BYTES = 4 * 1024 * 1024;

/** Reads the entry names from a ZIP file's central directory, or null if it is not readable. */
async function readZipEntryNames(
  file: Awaited<ReturnType<typeof open>>,
  size: number,
): Promise<string[] | null> {
  // The end-of-central-directory record is in the last 22 bytes plus an optional comment.
  const tailLength = Math.min(size, 22 + 0xffff);
  const tail = Buffer.alloc(tailLength);
  await file.read(tail, 0, tailLength, size - tailLength);
  let eocd = -1;
  for (let i = tailLength - 22; i >= 0; i -= 1) {
    if (tail.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const cdSize = tail.readUInt32LE(eocd + 12);
  const cdOffset = tail.readUInt32LE(eocd + 16);
  if (cdSize > MAX_CENTRAL_DIRECTORY_BYTES || cdOffset + cdSize > size) return null;

  const cd = Buffer.alloc(cdSize);
  await file.read(cd, 0, cdSize, cdOffset);
  const names: string[] = [];
  let p = 0;
  while (p + 46 <= cd.length && cd.readUInt32LE(p) === CENTRAL_ENTRY_SIGNATURE) {
    const nameLength = cd.readUInt16LE(p + 28);
    const extraLength = cd.readUInt16LE(p + 30);
    const commentLength = cd.readUInt16LE(p + 32);
    // Some Windows ZIP tools write folder separators as backslashes.
    names.push(cd.toString('utf8', p + 46, p + 46 + nameLength).replaceAll('\\', '/'));
    p += 46 + nameLength + extraLength + commentLength;
  }
  return names;
}
