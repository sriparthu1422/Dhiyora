import type { ClassResultsResponse, MyResultsResponse } from '@dhiyora/types';
import { apiFetch } from './client';

export function fetchClassResults(classId: string): Promise<ClassResultsResponse> {
  return apiFetch<ClassResultsResponse>(`/classes/${encodeURIComponent(classId)}/results`);
}

export function fetchMyResults(): Promise<MyResultsResponse> {
  return apiFetch<MyResultsResponse>('/me/results');
}

export const resultKeys = {
  all: ['results'] as const,
  forClass: (classId: string) => ['results', 'class', classId] as const,
  mine: ['results', 'mine'] as const,
};
