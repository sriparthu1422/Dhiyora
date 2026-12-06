import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sampleFiles, zipWithEntries } from '../../test/files.js';
import { detectFileType } from './file-signature.js';
import { contentDisposition, safeFileName } from './file-storage.js';
import { LocalFileStorage } from './local-file-storage.js';

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'dhiyora-storage-spec-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function detect(bytes: Buffer): Promise<string | null> {
  const path = join(dir, `f-${Math.random().toString(36).slice(2)}`);
  await writeFile(path, bytes);
  return detectFileType(path);
}

describe('detectFileType (content signatures, S7-3)', () => {
  it.each([
    ['pdf', 'application/pdf'],
    ['png', 'image/png'],
    ['jpeg', 'image/jpeg'],
    ['gif', 'image/gif'],
    ['webp', 'image/webp'],
    ['mp4', 'video/mp4'],
    ['webm', 'video/webm'],
    ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ] as const)('recognises %s', async (kind, mime) => {
    expect(await detect(sampleFiles[kind]())).toBe(mime);
  });

  it.each(['exe', 'html', 'svg', 'plainZip', 'docm', 'quicktime'] as const)(
    'rejects %s',
    async (kind) => {
      expect(await detect(sampleFiles[kind]())).toBeNull();
    },
  );

  it('accepts Office files whose folder names use backslashes (Windows ZIP tools)', async () => {
    expect(await detect(zipWithEntries(['[Content_Types].xml', 'word\\document.xml']))).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
  });

  it('rejects empty files and a ZIP without a central directory', async () => {
    expect(await detect(Buffer.alloc(0))).toBeNull();
    expect(await detect(Buffer.from('PK\x03\x04not really a zip'))).toBeNull();
  });
});

describe('file names and headers', () => {
  it('removes folders and control characters and keeps the extension of long names', () => {
    expect(safeFileName('C:\\Users\\x\\notes.pdf')).toBe('notes.pdf');
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('a\u0000b\nc.pdf')).toBe('abc.pdf');
    expect(safeFileName('   ')).toBe('file');
    const long = safeFileName(`${'x'.repeat(300)}.pdf`);
    expect(long).toHaveLength(200);
    expect(long.endsWith('.pdf')).toBe(true);
  });

  it('builds a safe Content-Disposition with the exact UTF-8 name', () => {
    expect(contentDisposition('attachment', 'Résumé "final".pdf')).toBe(
      `attachment; filename="R_sum_ _final_.pdf"; filename*=UTF-8''R%C3%A9sum%C3%A9%20%22final%22.pdf`,
    );
    expect(contentDisposition('inline', 'notes.pdf')).toBe(
      `inline; filename="notes.pdf"; filename*=UTF-8''notes.pdf`,
    );
  });
});

describe('LocalFileStorage', () => {
  it('saves, signs, verifies and deletes', async () => {
    const storage = new LocalFileStorage(join(dir, 'store'), 'x'.repeat(32));
    const source = join(dir, 'source.pdf');
    await writeFile(source, sampleFiles.pdf());
    await storage.save('schools/s/classes/c/materials/m1', source);
    expect(await readFile(storage.pathFor('schools/s/classes/c/materials/m1'))).toEqual(
      sampleFiles.pdf(),
    );

    const url = await storage.signedUrl('schools/s/classes/c/materials/m1', {
      disposition: 'inline',
      fileName: 'notes.pdf',
      contentType: 'application/pdf',
      expiresInSeconds: 300,
    });
    expect(url).toMatch(/^\/api\/files\/local\/[\w-]+\.[\w-]+$/);
    const token = url.split('/').pop()!;
    expect(storage.verify(token)).toMatchObject({
      k: 'schools/s/classes/c/materials/m1',
      d: 'inline',
    });

    // Expired, tampered and foreign-key tokens are refused.
    expect(storage.verify(token, Date.now() + 301_000)).toBeNull();
    const [body, sig] = token.split('.');
    expect(storage.verify(`${body}x.${sig}`)).toBeNull();
    expect(new LocalFileStorage(join(dir, 'store'), 'y'.repeat(32)).verify(token)).toBeNull();
    expect(storage.verify('garbage')).toBeNull();

    // Read back for serving through the API (Sprint 17).
    const chunks: Buffer[] = [];
    for await (const chunk of await storage.read('schools/s/classes/c/materials/m1')) {
      chunks.push(chunk as Buffer);
    }
    expect(Buffer.concat(chunks)).toEqual(sampleFiles.pdf());

    await storage.delete('schools/s/classes/c/materials/m1');
    await expect(storage.read('schools/s/classes/c/materials/m1')).rejects.toThrow();
    await expect(stat(storage.pathFor('schools/s/classes/c/materials/m1'))).rejects.toThrow();
    await storage.delete('schools/s/classes/c/materials/m1'); // deleting twice is fine
  });

  it('refuses keys outside the storage folder', () => {
    const storage = new LocalFileStorage(join(dir, 'store'));
    expect(() => storage.pathFor('../outside')).toThrow(/Invalid storage key/);
  });
});
