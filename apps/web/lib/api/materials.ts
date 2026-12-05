import type {
  ClassMaterial,
  ClassMaterialsResponse,
  MaterialResponse,
  MaterialsResponse,
  MaterialSummary,
  UpdateMaterialRequest,
  UploadMaterialFields,
} from '@dhiyora/types';
import { apiFetch } from './client';
import { postForm, type UploadHandle } from './upload';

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

/** Uploads a study material with progress reporting. */
export function uploadMaterial(
  classId: string,
  file: File,
  fields: UploadMaterialFields,
  onProgress: (fraction: number) => void,
): UploadHandle<MaterialSummary> {
  return postForm(
    `/classes/${id(classId)}/materials`,
    (form) => {
      form.append('title', fields.title);
      if (fields.description) form.append('description', fields.description);
      if (fields.subjectId) form.append('subjectId', fields.subjectId);
      form.append('published', String(fields.published ?? true));
      form.append('downloadable', String(fields.downloadable ?? true));
      form.append('file', file);
    },
    onProgress,
    (body) => (body as MaterialResponse).material,
  );
}

/** Query keys shared by the materials screens. */
export const materialKeys = {
  all: ['materials'] as const,
  forClass: (classId: string) => ['materials', 'class', classId] as const,
  teaching: ['materials', 'teaching'] as const,
  mine: ['materials', 'mine'] as const,
};
