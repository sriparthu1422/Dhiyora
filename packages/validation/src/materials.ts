import type { MaterialKind, UpdateMaterialRequest, UploadMaterialFields } from '@dhiyora/types';
import { z } from 'zod';

const MB = 1024 * 1024;

/** Largest document or image a teacher may upload (S7-3). */
export const MATERIAL_MAX_DOCUMENT_BYTES = 25 * MB;
/** Largest video a teacher may upload (S7-3). */
export const MATERIAL_MAX_VIDEO_BYTES = 200 * MB;

export interface MaterialFileType {
  /** Lower-case extensions without the dot. */
  extensions: readonly string[];
  /** The content type the file is stored and served with. */
  mimeType: string;
  kind: MaterialKind;
  maxBytes: number;
  /** Browsers can show it without downloading (PDF, images, video). */
  viewable: boolean;
}

/**
 * The files teachers may upload as study materials (S7-3). The API also checks each file's content
 * signature, so a renamed file of another type is rejected. SVG is excluded (it can carry scripts)
 * and so are the old binary Office formats (.doc, .ppt, .xls).
 */
export const MATERIAL_FILE_TYPES: readonly MaterialFileType[] = [
  {
    extensions: ['pdf'],
    mimeType: 'application/pdf',
    kind: 'pdf',
    maxBytes: MATERIAL_MAX_DOCUMENT_BYTES,
    viewable: true,
  },
  {
    extensions: ['png'],
    mimeType: 'image/png',
    kind: 'image',
    maxBytes: MATERIAL_MAX_DOCUMENT_BYTES,
    viewable: true,
  },
  {
    extensions: ['jpg', 'jpeg'],
    mimeType: 'image/jpeg',
    kind: 'image',
    maxBytes: MATERIAL_MAX_DOCUMENT_BYTES,
    viewable: true,
  },
  {
    extensions: ['webp'],
    mimeType: 'image/webp',
    kind: 'image',
    maxBytes: MATERIAL_MAX_DOCUMENT_BYTES,
    viewable: true,
  },
  {
    extensions: ['gif'],
    mimeType: 'image/gif',
    kind: 'image',
    maxBytes: MATERIAL_MAX_DOCUMENT_BYTES,
    viewable: true,
  },
  {
    extensions: ['docx'],
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    kind: 'document',
    maxBytes: MATERIAL_MAX_DOCUMENT_BYTES,
    viewable: false,
  },
  {
    extensions: ['pptx'],
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    kind: 'presentation',
    maxBytes: MATERIAL_MAX_DOCUMENT_BYTES,
    viewable: false,
  },
  {
    extensions: ['xlsx'],
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    kind: 'spreadsheet',
    maxBytes: MATERIAL_MAX_DOCUMENT_BYTES,
    viewable: false,
  },
  {
    extensions: ['mp4'],
    mimeType: 'video/mp4',
    kind: 'video',
    maxBytes: MATERIAL_MAX_VIDEO_BYTES,
    viewable: true,
  },
  {
    extensions: ['webm'],
    mimeType: 'video/webm',
    kind: 'video',
    maxBytes: MATERIAL_MAX_VIDEO_BYTES,
    viewable: true,
  },
];

/** For the file picker's `accept` attribute. */
export const MATERIAL_ACCEPT = MATERIAL_FILE_TYPES.flatMap((t) =>
  t.extensions.map((e) => `.${e}`),
).join(',');

/** The lower-case extension of a file name, or '' when it has none. */
export function fileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
}

/** The allowed type for a file name (by extension), or undefined when the type is not allowed. */
export function materialTypeForName(fileName: string): MaterialFileType | undefined {
  const ext = fileExtension(fileName);
  return MATERIAL_FILE_TYPES.find((t) => t.extensions.includes(ext));
}

export function materialTypeForMime(mimeType: string): MaterialFileType | undefined {
  return MATERIAL_FILE_TYPES.find((t) => t.mimeType === mimeType);
}

/** "2.4 MB", "830 KB" — for file sizes shown to users. */
export function formatFileSize(bytes: number): string {
  if (bytes >= MB) return `${(bytes / MB).toFixed(bytes >= 10 * MB ? 0 : 1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} bytes`;
}

/**
 * Checks a chosen file before uploading (the same rules the API applies; the API also checks the
 * file's content). Returns an error message, or null when the file may be uploaded.
 */
export function checkMaterialFile(file: { name: string; size: number }): string | null {
  const type = materialTypeForName(file.name);
  if (!type) {
    return 'This type of file cannot be uploaded. Use PDF, PNG, JPEG, WEBP, GIF, DOCX, PPTX, XLSX, MP4 or WEBM.';
  }
  if (file.size === 0) return 'This file is empty.';
  if (file.size > type.maxBytes) {
    return `This file is too large. The limit is ${formatFileSize(type.maxBytes)} for ${type.kind === 'video' ? 'videos' : 'documents and images'}.`;
  }
  return null;
}

export const materialTitleSchema = z
  .string()
  .trim()
  .min(1, 'Enter a title')
  .max(200, 'Use at most 200 characters');

const optionalText = z
  .string()
  .trim()
  .max(1000, 'Use at most 1000 characters')
  .nullable()
  .optional()
  .transform((value) => (value === '' ? null : value));

const optionalId = z
  .string()
  .trim()
  .max(64)
  .nullable()
  .optional()
  .transform((value) => (value === '' ? null : value));

/** Multipart form fields arrive as text: "true"/"false" for the switches. */
const formBoolean = z.union([z.boolean(), z.stringbool()]).optional();

/** The upload and edit dialogs' text fields (the web form; empty description allowed). */
export const materialDetailsSchema = z.object({
  title: materialTitleSchema,
  description: z.string().trim().max(1000, 'Use at most 1000 characters'),
});

/** Text fields of POST /api/classes/:classId/materials (multipart). */
export const uploadMaterialFieldsSchema = z.object({
  title: materialTitleSchema,
  description: optionalText,
  subjectId: optionalId,
  downloadable: formBoolean,
  published: formBoolean,
}) satisfies z.ZodType<UploadMaterialFields, unknown>;

/** PATCH /api/classes/:classId/materials/:materialId */
export const updateMaterialSchema = z
  .object({
    title: materialTitleSchema.optional(),
    description: optionalText,
    subjectId: optionalId,
    downloadable: z.boolean().optional(),
    published: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'Nothing to update',
  }) satisfies z.ZodType<UpdateMaterialRequest, unknown>;
