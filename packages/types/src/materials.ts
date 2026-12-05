/** Study materials (Phase 1.7, Sprint 7). Contracts for /api/classes/:classId/materials and /api/me/... */

/** What a material file is, used for icons and to decide whether a browser can show it. */
export type MaterialKind = 'pdf' | 'image' | 'document' | 'presentation' | 'spreadsheet' | 'video';

export interface MaterialSummary {
  id: string;
  classId: string;
  title: string;
  description: string | null;
  subject: { id: string; name: string } | null;
  /** The file name as uploaded (shown to users; never used as the storage name). */
  fileName: string;
  mimeType: string;
  kind: MaterialKind;
  sizeBytes: number;
  /** Visible to enrolled students. */
  published: boolean;
  /** Students may download the file (S7-5). Teachers can always download. */
  downloadable: boolean;
  uploadedBy: { name: string };
  createdAt: string;
  updatedAt: string;
}

/** A material listed across classes (the Study materials pages). */
export interface ClassMaterial extends MaterialSummary {
  class: { id: string; name: string };
}

export interface MaterialsResponse {
  materials: MaterialSummary[];
}

export interface ClassMaterialsResponse {
  materials: ClassMaterial[];
}

export interface MaterialResponse {
  material: MaterialSummary;
}

/**
 * Fields sent with the file in the multipart upload (all text fields; `downloadable` and
 * `published` are "true"/"false").
 */
export interface UploadMaterialFields {
  title: string;
  description?: string | null;
  subjectId?: string | null;
  downloadable?: boolean;
  published?: boolean;
}

/** PATCH /api/classes/:classId/materials/:materialId */
export interface UpdateMaterialRequest {
  title?: string;
  description?: string | null;
  subjectId?: string | null;
  downloadable?: boolean;
  published?: boolean;
}
