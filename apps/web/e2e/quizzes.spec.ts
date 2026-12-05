import { expect, type Page, test } from '@playwright/test';
import { classWithStudent } from './helpers';

/** A datetime-local value `days` from now, at 17:00 local time. */
function localDate(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T17:00`;
}

/** Opens the "Add a question" form, fills the common fields and returns the form. */
async function newQuestion(page: Page, type: string, prompt: string, marks: string) {
  await page.getByRole('button', { name: 'Add a question' }).click();
  const form = page.getByTestId('question-form');
  if (type !== 'Multiple choice') {
    await form.getByLabel('Question type').click();
    await page.getByRole('option', { name: type }).click();
  }
  await form.getByLabel('Marks').fill(marks);
  await form.getByLabel('Question', { exact: true }).fill(prompt);
  return form;
}

async function addQuestion(page: Page, form: ReturnType<Page['getByTestId']>) {
  await form.getByRole('button', { name: 'Add question' }).click();
  await expect(page.getByTestId('question-form')).toHaveCount(0);
}

test.describe('Sprint 9 — quizzes and results', () => {
  test('QUIZ-01 to QUIZ-04: build and publish, take it once, server score, short-answer review, results', async ({
    browser,
  }) => {
    const { teacher, student, studentIdentity } = await classWithStudent(browser);
    const t = teacher.page;
    const s = student.page;

    // QUIZ-01: the teacher creates a draft, sets a closing time and adds three questions.
    await t.getByRole('tab', { name: 'Quizzes' }).click();
    await t.getByRole('button', { name: 'New quiz' }).click();
    const dialog = t.getByRole('dialog', { name: 'New quiz' });
    await dialog.getByLabel('Title').fill('Plants quiz');
    await dialog.getByRole('button', { name: 'Create draft' }).click();
    await expect(t).toHaveURL(/\/teacher\/classes\/[a-z0-9]+\/quizzes\/[a-z0-9]+$/);
    await expect(t.getByRole('heading', { level: 1, name: 'Plants quiz' })).toBeVisible();

    const details = t.getByTestId('quiz-details-form');
    await details.getByLabel('Closes').fill(localDate(3));
    await details.getByLabel('Time limit in minutes (optional)').fill('20');
    await details.getByRole('button', { name: 'Save details' }).click();
    await expect(t.getByText('Quiz saved')).toBeVisible();

    let form = await newQuestion(t, 'Multiple choice', 'Which part of a plant makes food?', '1');
    for (const [i, text] of ['Root', 'Leaf', 'Stem', 'Flower'].entries()) {
      await form.getByLabel(`Choice ${i + 1}`, { exact: true }).fill(text);
    }
    await form.getByLabel('Choice 2 is correct').check();
    await addQuestion(t, form);

    form = await newQuestion(t, 'True or false', 'Plants need sunlight.', '1');
    await form.getByLabel('True', { exact: true }).check();
    await addQuestion(t, form);

    form = await newQuestion(t, 'Short answer', 'Name the process plants use to make food.', '2');
    await form.getByLabel('Accepted answer 1', { exact: true }).fill('Photosynthesis');
    await addQuestion(t, form);

    await expect(t.getByTestId('question-summary')).toContainText('3 questions · 4 marks');
    await t.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(t.getByText('Published to the class')).toBeVisible();
    await expect(t.getByTestId('attempt-counts')).toContainText('0 of 1 done');
    // S9-5: questions are locked once published.
    await expect(t.getByRole('button', { name: 'Add a question' })).toHaveCount(0);

    // QUIZ-02: the student finds it and starts an attempt.
    await s.goto('/student/quizzes');
    const item = s.getByTestId('quiz').filter({ hasText: 'Plants quiz' });
    await expect(item.getByTestId('my-quiz-status')).toHaveText('To do');
    await item.getByRole('link', { name: /Open/ }).click();
    await s.getByRole('button', { name: 'Start the quiz' }).click();
    await expect(s).toHaveURL(/\/attempts\/[a-z0-9]+$/);
    await expect(s.getByTestId('quiz-timer')).toBeVisible();
    await expect(s.getByTestId('quiz-question')).toHaveCount(3);
    // No correct answer is sent to the student while taking the quiz.
    await expect(s.getByText('Photosynthesis')).toHaveCount(0);

    // QUIZ-03: answer (one right, one wrong, one short answer that is not accepted), autosave, submit.
    await s.getByLabel('Leaf').check();
    await s.getByLabel('False').check();
    await s.getByLabel(/Name the process plants use/).fill('Using sunlight to make sugar');
    await expect(s.getByTestId('save-status')).toHaveText('All answers saved');
    await s.getByRole('button', { name: 'Submit answers' }).click();
    await s
      .getByRole('dialog', { name: 'Submit your answers?' })
      .getByRole('button', { name: 'Submit', exact: true })
      .click();
    await expect(s.getByTestId('attempt-score')).toHaveText('Your score: 1 / 4');
    // S9-4: the per-question review waits until the quiz closes.
    await expect(
      s.getByText('You can see which answers were right once the quiz closes.'),
    ).toBeVisible();
    await expect(s.getByTestId('question-result')).toHaveCount(0);

    // QUIZ-04: one attempt allowed — no second start.
    await s.getByRole('link', { name: /Back to the quiz/ }).click();
    await expect(s.getByText('You have used all your attempts.')).toBeVisible();
    await expect(s.getByRole('button', { name: /Start/ })).toHaveCount(0);

    // S9-1: the teacher gives marks for the short answer; the score is recalculated.
    await t.reload();
    const row = t.getByTestId('attempt-row').filter({ hasText: studentIdentity.name });
    await expect(row.getByTestId('best-score')).toHaveText('1 / 4');
    await row.getByRole('link', { name: 'Attempt 1' }).click();
    await t.getByLabel('Marks for question 3').fill('2');
    await t.getByRole('button', { name: 'Save marks' }).click();
    await expect(t.getByText('Marks saved')).toBeVisible();
    await expect(t.getByRole('heading', { name: 'Score: 3 / 4' })).toBeVisible();

    // S9-6: both Results pages show the new best score.
    await s.goto('/student/results');
    const result = s.getByTestId('result').filter({ hasText: 'Plants quiz' });
    await expect(result.getByTestId('result-marks')).toHaveText('3 / 4');

    await t.getByRole('link', { name: /Back to the quiz/ }).click();
    await t.getByRole('link', { name: /Back to the class/ }).click();
    await t.getByRole('tab', { name: 'Results' }).click();
    await expect(
      t.getByTestId('results-row').filter({ hasText: studentIdentity.name }),
    ).toContainText('3');

    await teacher.context.close();
    await student.context.close();
  });
});
