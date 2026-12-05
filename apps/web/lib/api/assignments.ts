import type {
  AssignmentDetail,
  AssignmentFile,
  AssignmentFileResponse,
  AssignmentResponse,
  ClassAssignmentsResponse,
  CreateAssignmentRequest,
  GradeSubmissionRequest,
  MySubmission,
  MySubmissionResponse,
  StudentAssignment,
  StudentAssignmentsResponse,
  SubmissionDetail,
  SubmissionResponse,
  SubmissionsResponse,
  TeacherAssignment,
  TeacherAssignmentsResponse,
  UpdateAssignmentRequest,
} from '@dhiyora/types';
import { apiFetch } from './client';
import { postForm, type UploadHandle } from './upload';

const id = encodeURIComponent;
const base = (classId: string) => `/classes/${id(classId)}/assignments`;
const one = (classId: string, assignmentId: string) => `${base(classId)}/${id(assignmentId)}`;

export async function fetchClassAssignments(classId: string): Promise<ClassAssignmentsResponse> {
  return apiFetch<ClassAssignmentsResponse>(base(classId));
}

export async function fetchTeachingAssignments(): Promise<TeacherAssignment[]> {
  return (await apiFetch<TeacherAssignmentsResponse>('/me/teaching-assignments')).assignments;
}

export async function fetchMyAssignments(): Promise<StudentAssignment[]> {
  return (await apiFetch<StudentAssignmentsResponse>('/me/assignments')).assignments;
}

export async function fetchAssignment(
  classId: string,
  assignmentId: string,
): Promise<AssignmentDetail> {
  return (await apiFetch<AssignmentResponse>(one(classId, assignmentId))).assignment;
}

export async function createAssignment(
  classId: string,
  input: CreateAssignmentRequest,
): Promise<AssignmentDetail> {
  return (await apiFetch<AssignmentResponse>(base(classId), { method: 'POST', body: input }))
    .assignment;
}

export async function updateAssignment(
  classId: string,
  assignmentId: string,
  input: UpdateAssignmentRequest,
): Promise<AssignmentDetail> {
  return (
    await apiFetch<AssignmentResponse>(one(classId, assignmentId), { method: 'PATCH', body: input })
  ).assignment;
}

export async function setAssignmentPublished(
  classId: string,
  assignmentId: string,
  published: boolean,
): Promise<AssignmentDetail> {
  return (
    await apiFetch<AssignmentResponse>(
      `${one(classId, assignmentId)}/${published ? 'publish' : 'unpublish'}`,
      { method: 'POST' },
    )
  ).assignment;
}

export function deleteAssignment(classId: string, assignmentId: string): Promise<void> {
  return apiFetch<void>(one(classId, assignmentId), { method: 'DELETE' });
}

export function removeAssignmentAttachment(
  classId: string,
  assignmentId: string,
  fileId: string,
): Promise<void> {
  return apiFetch<void>(`${one(classId, assignmentId)}/attachments/${id(fileId)}`, {
    method: 'DELETE',
  });
}

export async function fetchSubmissions(
  classId: string,
  assignmentId: string,
): Promise<SubmissionsResponse> {
  return apiFetch<SubmissionsResponse>(`${one(classId, assignmentId)}/submissions`);
}

export async function fetchSubmission(
  classId: string,
  assignmentId: string,
  submissionId: string,
): Promise<SubmissionDetail> {
  return (
    await apiFetch<SubmissionResponse>(
      `${one(classId, assignmentId)}/submissions/${id(submissionId)}`,
    )
  ).submission;
}

export async function gradeSubmission(
  classId: string,
  assignmentId: string,
  submissionId: string,
  input: GradeSubmissionRequest,
): Promise<SubmissionDetail> {
  return (
    await apiFetch<SubmissionResponse>(
      `${one(classId, assignmentId)}/submissions/${id(submissionId)}/grade`,
      { method: 'PUT', body: input },
    )
  ).submission;
}

/**
 * Same-origin links that the API answers with a redirect to a 5-minute signed link, after checking
 * the user's access (teacher attachments and hand-in files alike).
 */
export function assignmentFileUrl(
  classId: string,
  assignmentId: string,
  fileId: string,
  mode: 'view' | 'download',
): string {
  return `/api${one(classId, assignmentId)}/files/${id(fileId)}/${mode}`;
}

export function uploadAssignmentAttachment(
  classId: string,
  assignmentId: string,
  file: File,
  onProgress: (fraction: number) => void,
): UploadHandle<AssignmentFile> {
  return postForm(
    `${one(classId, assignmentId)}/attachments`,
    (form) => form.append('file', file),
    onProgress,
    (body) => (body as AssignmentFileResponse).file,
  );
}

/** Hands in (or hands in again): the answer, the earlier files to keep and new files. */
export function handInAssignment(
  classId: string,
  assignmentId: string,
  input: { textAnswer: string; keepFileIds: string[]; files: File[] },
  onProgress: (fraction: number) => void,
): UploadHandle<MySubmission> {
  return postForm(
    `${one(classId, assignmentId)}/submission`,
    (form) => {
      if (input.textAnswer.trim()) form.append('textAnswer', input.textAnswer);
      for (const keep of input.keepFileIds) form.append('keepFileIds', keep);
      for (const file of input.files) form.append('files', file);
    },
    onProgress,
    (body) => (body as MySubmissionResponse).submission,
  );
}

/** Query keys shared by the assignment screens. */
export const assignmentKeys = {
  all: ['assignments'] as const,
  forClass: (classId: string) => ['assignments', 'class', classId] as const,
  detail: (classId: string, assignmentId: string) =>
    ['assignments', 'detail', classId, assignmentId] as const,
  submissions: (classId: string, assignmentId: string) =>
    ['assignments', 'submissions', classId, assignmentId] as const,
  submission: (classId: string, assignmentId: string, submissionId: string) =>
    ['assignments', 'submission', classId, assignmentId, submissionId] as const,
  teaching: ['assignments', 'teaching'] as const,
  mine: ['assignments', 'mine'] as const,
};
