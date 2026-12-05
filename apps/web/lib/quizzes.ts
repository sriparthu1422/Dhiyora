import type { QuizAnswer, StudentQuestion } from '@dhiyora/types';

/** "20 minutes", "1 h 30 min", "No time limit". */
export function timeLimitText(minutes: number | null): string {
  if (minutes === null) return 'No time limit';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours} h${rest ? ` ${rest} min` : ''}`;
}

/** Time left on the quiz clock: "12:05", or "1:02:05" from an hour up; never below 0:00. */
export function countdownText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** An answer as text: the chosen option, True/False, or what was typed. */
export function answerText(
  question: Pick<StudentQuestion, 'type' | 'options'>,
  answer?: QuizAnswer,
): string {
  if (answer === undefined) return 'No answer';
  if (question.type === 'MULTIPLE_CHOICE') {
    return question.options?.find((o) => o.id === answer)?.text ?? 'No answer';
  }
  if (question.type === 'TRUE_FALSE') return answer === true ? 'True' : 'False';
  return typeof answer === 'string' && answer.trim() ? answer : 'No answer';
}
