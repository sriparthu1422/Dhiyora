import type {
  AttemptResponse,
  AttemptView,
  ClassQuizzesResponse,
  CreateQuizRequest,
  QuestionInput,
  QuizAnswer,
  QuizAttemptsResponse,
  QuizDetail,
  QuizResponse,
  StaffAttemptDetail,
  StaffAttemptResponse,
  StudentQuiz,
  StudentQuizzesResponse,
  TeacherQuiz,
  TeacherQuizzesResponse,
  UpdateQuizRequest,
} from '@dhiyora/types';
import { apiFetch } from './client';

const id = encodeURIComponent;
const base = (classId: string) => `/classes/${id(classId)}/quizzes`;
const one = (classId: string, quizId: string) => `${base(classId)}/${id(quizId)}`;
const attemptPath = (classId: string, quizId: string, attemptId: string) =>
  `${one(classId, quizId)}/attempts/${id(attemptId)}`;

export async function fetchClassQuizzes(classId: string): Promise<ClassQuizzesResponse> {
  return apiFetch<ClassQuizzesResponse>(base(classId));
}

export async function fetchTeachingQuizzes(): Promise<TeacherQuiz[]> {
  return (await apiFetch<TeacherQuizzesResponse>('/me/teaching-quizzes')).quizzes;
}

export async function fetchMyQuizzes(): Promise<StudentQuiz[]> {
  return (await apiFetch<StudentQuizzesResponse>('/me/quizzes')).quizzes;
}

export async function fetchQuiz(classId: string, quizId: string): Promise<QuizDetail> {
  return (await apiFetch<QuizResponse>(one(classId, quizId))).quiz;
}

export async function createQuiz(classId: string, input: CreateQuizRequest): Promise<QuizDetail> {
  return (await apiFetch<QuizResponse>(base(classId), { method: 'POST', body: input })).quiz;
}

export async function updateQuiz(
  classId: string,
  quizId: string,
  input: UpdateQuizRequest,
): Promise<QuizDetail> {
  return (await apiFetch<QuizResponse>(one(classId, quizId), { method: 'PATCH', body: input }))
    .quiz;
}

export async function setQuizPublished(
  classId: string,
  quizId: string,
  published: boolean,
): Promise<QuizDetail> {
  return (
    await apiFetch<QuizResponse>(`${one(classId, quizId)}/${published ? 'publish' : 'unpublish'}`, {
      method: 'POST',
    })
  ).quiz;
}

export function deleteQuiz(classId: string, quizId: string): Promise<void> {
  return apiFetch<void>(one(classId, quizId), { method: 'DELETE' });
}

export async function addQuestion(
  classId: string,
  quizId: string,
  input: QuestionInput,
): Promise<QuizDetail> {
  return (
    await apiFetch<QuizResponse>(`${one(classId, quizId)}/questions`, {
      method: 'POST',
      body: input,
    })
  ).quiz;
}

export async function updateQuestion(
  classId: string,
  quizId: string,
  questionId: string,
  input: QuestionInput,
): Promise<QuizDetail> {
  return (
    await apiFetch<QuizResponse>(`${one(classId, quizId)}/questions/${id(questionId)}`, {
      method: 'PUT',
      body: input,
    })
  ).quiz;
}

export async function removeQuestion(
  classId: string,
  quizId: string,
  questionId: string,
): Promise<QuizDetail> {
  return (
    await apiFetch<QuizResponse>(`${one(classId, quizId)}/questions/${id(questionId)}`, {
      method: 'DELETE',
    })
  ).quiz;
}

export async function moveQuestion(
  classId: string,
  quizId: string,
  questionId: string,
  direction: 'up' | 'down',
): Promise<QuizDetail> {
  return (
    await apiFetch<QuizResponse>(`${one(classId, quizId)}/questions/${id(questionId)}/move`, {
      method: 'POST',
      body: { direction },
    })
  ).quiz;
}

// ── Attempts ───────────────────────────────────────────────────────────

export async function startAttempt(classId: string, quizId: string): Promise<AttemptView> {
  return (await apiFetch<AttemptResponse>(`${one(classId, quizId)}/attempts`, { method: 'POST' }))
    .attempt;
}

export async function fetchAttempt(
  classId: string,
  quizId: string,
  attemptId: string,
): Promise<AttemptView> {
  return (await apiFetch<AttemptResponse>(attemptPath(classId, quizId, attemptId))).attempt;
}

export async function saveAnswers(
  classId: string,
  quizId: string,
  attemptId: string,
  answers: Record<string, QuizAnswer | null>,
): Promise<AttemptView> {
  return (
    await apiFetch<AttemptResponse>(`${attemptPath(classId, quizId, attemptId)}/answers`, {
      method: 'PUT',
      body: { answers },
    })
  ).attempt;
}

export async function submitAttempt(
  classId: string,
  quizId: string,
  attemptId: string,
  answers: Record<string, QuizAnswer | null>,
): Promise<AttemptView> {
  return (
    await apiFetch<AttemptResponse>(`${attemptPath(classId, quizId, attemptId)}/submit`, {
      method: 'POST',
      body: { answers },
    })
  ).attempt;
}

export async function fetchQuizAttempts(
  classId: string,
  quizId: string,
): Promise<QuizAttemptsResponse> {
  return apiFetch<QuizAttemptsResponse>(`${one(classId, quizId)}/attempts`);
}

export async function fetchStaffAttempt(
  classId: string,
  quizId: string,
  attemptId: string,
): Promise<StaffAttemptDetail> {
  return (await apiFetch<StaffAttemptResponse>(attemptPath(classId, quizId, attemptId))).attempt;
}

export async function adjustMarks(
  classId: string,
  quizId: string,
  attemptId: string,
  marks: Record<string, number>,
): Promise<StaffAttemptDetail> {
  return (
    await apiFetch<StaffAttemptResponse>(`${attemptPath(classId, quizId, attemptId)}/marks`, {
      method: 'PUT',
      body: { marks },
    })
  ).attempt;
}

/** Query keys shared by the quiz screens. */
export const quizKeys = {
  all: ['quizzes'] as const,
  forClass: (classId: string) => ['quizzes', 'class', classId] as const,
  detail: (classId: string, quizId: string) => ['quizzes', 'detail', classId, quizId] as const,
  attempts: (classId: string, quizId: string) => ['quizzes', 'attempts', classId, quizId] as const,
  attempt: (classId: string, quizId: string, attemptId: string) =>
    ['quizzes', 'attempt', classId, quizId, attemptId] as const,
  teaching: ['quizzes', 'teaching'] as const,
  mine: ['quizzes', 'mine'] as const,
};
