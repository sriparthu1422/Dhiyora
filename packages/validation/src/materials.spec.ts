import { describe, expect, it } from 'vitest';
import {
  checkMaterialFile,
  formatFileSize,
  MATERIAL_ACCEPT,
  MATERIAL_MAX_DOCUMENT_BYTES,
  MATERIAL_MAX_VIDEO_BYTES,
  materialTypeForName,
  updateMaterialSchema,
  uploadMaterialFieldsSchema,
} from './materials.js';

describe('material file types (S7-3)', () => {
  it('recognises allowed extensions in any case', () => {
    expect(materialTypeForName('Notes.PDF')?.mimeType).toBe('application/pdf');
    expect(materialTypeForName('photo.jpeg')?.kind).toBe('image');
    expect(materialTypeForName('lesson.mp4')?.maxBytes).toBe(MATERIAL_MAX_VIDEO_BYTES);
  });

  it('refuses SVG, old Office formats, programs and names without an extension', () => {
    for (const name of [
      'logo.svg',
      'old.doc',
      'old.ppt',
      'sheet.xls',
      'setup.exe',
      'README',
      '.pdf',
    ]) {
      expect(materialTypeForName(name)).toBeUndefined();
    }
  });

  it('checks size limits per kind', () => {
    expect(checkMaterialFile({ name: 'a.pdf', size: 1000 })).toBeNull();
    expect(checkMaterialFile({ name: 'a.pdf', size: 0 })).toMatch(/empty/);
    expect(checkMaterialFile({ name: 'a.pdf', size: MATERIAL_MAX_DOCUMENT_BYTES + 1 })).toMatch(
      /25 MB/,
    );
    expect(checkMaterialFile({ name: 'a.mp4', size: MATERIAL_MAX_DOCUMENT_BYTES + 1 })).toBeNull();
    expect(checkMaterialFile({ name: 'a.mp4', size: MATERIAL_MAX_VIDEO_BYTES + 1 })).toMatch(
      /200 MB/,
    );
    expect(checkMaterialFile({ name: 'a.svg', size: 10 })).toMatch(/cannot be uploaded/);
  });

  it('lists every extension for the file picker', () => {
    expect(MATERIAL_ACCEPT).toContain('.pdf');
    expect(MATERIAL_ACCEPT).toContain('.webm');
    expect(MATERIAL_ACCEPT).not.toContain('.svg');
  });

  it('formats sizes', () => {
    expect(formatFileSize(512)).toBe('512 bytes');
    expect(formatFileSize(2048)).toBe('2 KB');
    expect(formatFileSize(2.5 * 1024 * 1024)).toBe('2.5 MB');
  });
});

describe('material schemas', () => {
  it('parses multipart text fields', () => {
    expect(
      uploadMaterialFieldsSchema.parse({
        title: ' Chapter 1 ',
        description: '',
        subjectId: '',
        downloadable: 'false',
        published: 'true',
      }),
    ).toEqual({
      title: 'Chapter 1',
      description: null,
      subjectId: null,
      downloadable: false,
      published: true,
    });
    expect(uploadMaterialFieldsSchema.safeParse({ title: '' }).success).toBe(false);
    expect(uploadMaterialFieldsSchema.safeParse({ title: 'x', published: 'maybe' }).success).toBe(
      false,
    );
  });

  it('updates at least one field', () => {
    expect(updateMaterialSchema.safeParse({}).success).toBe(false);
    expect(updateMaterialSchema.parse({ published: false })).toEqual({ published: false });
    expect(updateMaterialSchema.parse({ subjectId: null })).toEqual({ subjectId: null });
  });
});
