import type {
  ClassMaterial,
  ClassMaterialsResponse,
  MaterialResponse,
  MaterialsResponse,
  MaterialSummary,
  UpdateMaterialRequest,
  UploadMaterialFields,
} from '@dhiyora/types';
import { CSRF_HEADER } from '@dhiyora/types';
import { ApiError, apiFetch, getCsrfToken } from './client';

const id = encodeURIComponent;

export async function fetchClassMaterials(classId: string): Promise<MaterialSummary[]> {
  return (await apiFetch<MaterialsResponse>(`/classes/${id(classId)}/materials`)).materials;
}

export async function fetchTeachingMaterials(): Promise<ClassMaterial[]> {
  return (await apiFetch<ClassMaterialsResponse>('/me/teaching-materials')).materials;
}

export async function fetchMyMaterials(): Promise<ClassMaterial[]> {
  return (await apiFetch<ClassMaterialsResponse>('/me/materials')).materials;
}

export async function updateMaterial(
  classId: string,
  materialId: string,
  input: UpdateMaterialRequest,
): Promise<MaterialSummary> {
  return (
    await apiFetch<MaterialResponse>(`/classes/${id(classId)}/materials/${id(materialId)}`, {
      method: 'PATCH',
      body: input,
    })
  ).material;
}

export function deleteMaterial(classId: string, materialId: string): Promise<void> {
  return apiFetch<void>(`/classes/${id(classId)}/materials/${id(materialId)}`, {
    method: 'DELETE',
  });
}

/**
 * Same-origin links that the API answers with a redirect to a 5-minute signed link, after checking
 * the user's access. Plain links, so they open in a new tab without pop-up blockers.
 */
export function materialViewUrl(classId: string, materialId: string): string {
  return `/api/classes/${id(classId)}/materials/${id(materialId)}/view`;
}

export function materialDownloadUrl(classId: string, materialId: string): string {
  return `/api/classes/${id(classId)}/materials/${id(materialId)}/download`;
}

export interface UploadHandle {
  promise: Promise<MaterialSummary>;
  /** Stops the upload; the promise rejects with an AbortError. */
  abort: () => void;
}

/**
 * Uploads a study material with progress reporting (fetch cannot report upload progress, so this
 * uses XMLHttpRequest). Sends the session cookie and the CSRF header like apiFetch.
 */
export function uploadMaterial(
  classId: string,
  file: File,
  fields: UploadMaterialFields,
  onProgress: (fraction: number) => void,
): UploadHandle {
  const xhr = new XMLHttpRequest();
  const promise = (async () => {
    const csrf = await getCsrfToken();
    const form = new FormData();
    form.append('title', fields.title);
    if (fields.description) form.append('description', fields.description);
    if (fields.subjectId) form.append('subjectId', fields.subjectId);
    form.append('published', String(fields.published ?? true));
    form.append('downloadable', String(fields.downloadable ?? true));
    form.append('file', file);

    return new Promise<MaterialSummary>((resolve, reject) => {
      xhr.open('POST', `/api/classes/${id(classId)}/materials`);
      xhr.withCredentials = true;
      xhr.setRequestHeader(CSRF_HEADER, csrf);
      xhr.setRequestHeader('accept', 'application/json');
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress(event.loaded / event.total);
      };
      xhr.onload = () => {
        let body: unknown = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          // Not JSON.
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve((body as MaterialResponse).material);
          return;
        }
        const message = (body as { message?: unknown } | null)?.message;
        reject(
          new ApiError(
            xhr.status,
            typeof message === 'string'
              ? message
              : xhr.status === 413
                ? 'This file is too large.'
                : `Upload failed (HTTP ${xhr.status})`,
          ),
        );
      };
      xhr.onerror = () => reject(new ApiError(0, 'The upload failed. Check your connection.'));
      xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
      xhr.send(form);
    });
  })();
  return { promise, abort: () => xhr.abort() };
}

/** Query keys shared by the materials screens. */
export const materialKeys = {
  all: ['materials'] as const,
  forClass: (classId: string) => ['materials', 'class', classId] as const,
  teaching: ['materials', 'teaching'] as const,
  mine: ['materials', 'mine'] as const,
};
