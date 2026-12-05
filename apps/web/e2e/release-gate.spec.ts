import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { browserAs, fixtures, testIdentity } from './helpers';

/** A tiny but valid-looking PDF (the API checks the content signature). */
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n');

/** A datetime-local value `days` from now, at 17:00 local time. */
function inDays(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T17:00`;
}

/**
 * S12-1: the Layer 1 release gate (.claude/rules/release-gates.md), in order, through the UI, in a
 * school of its own:
 *
 * Login → Teacher Dashboard → Create School/Class → Generate Class Code → Student Login → Join Class
 * → Teacher Publishes Materials → Student Views Materials → Teacher Publishes Assignment → Student
 * Submits → Teacher Grades → Student Views Result → Teacher Publishes Quiz → Student Takes Quiz →
 * Student Views Score.
 *
 * Sign-in uses the test-only endpoint; real Google sign-in is checked by hand (S12-7). Only the
 * platform administrator creates schools (S6-1), so the journey starts with them.
 */
test('Layer 1 release gate: the whole LMS journey, from sign-in to the quiz score', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const id = randomUUID().slice(0, 6);
  const schoolName = `Gate School ${id}`;
  const className = `Biology ${id}`;

  // ── Create school (platform administrator) and invite its teacher ──
  const { adminEmail } = fixtures();
  const admin = await browserAs(browser, { email: adminEmail, name: 'E2E Platform Admin' });
  const a = admin.page;
  await a.goto('/admin/schools');
  await a.getByLabel('School name').fill(schoolName);
  await a.getByLabel('School code').fill(`gate-${id}`);
  await a.getByRole('button', { name: 'Create school' }).click();
  await expect(a.getByTestId('school-table')).toContainText(schoolName);
  await a.goto('/admin/teachers');
  await a.getByTestId('school-picker').click();
  await a.getByRole('option', { name: schoolName, exact: true }).click();
  const teacherIdentity = testIdentity('teacher');
  await a.getByLabel('Google email').fill(teacherIdentity.email);
  await a.getByRole('button', { name: 'Invite' }).click();
  await expect(a.getByTestId('school-invitations')).toContainText(teacherIdentity.email);

  // ── Login → Teacher Dashboard ──
  const teacher = await browserAs(browser, teacherIdentity);
  const t = teacher.page;
  await t.goto('/');
  await expect(t).toHaveURL(/\/onboarding$/);
  await t.getByTestId('invitation').getByRole('button', { name: 'Accept' }).click();
  await expect(t).toHaveURL(/\/teacher$/);
  await expect(t.getByRole('heading', { name: 'Teacher dashboard' })).toBeVisible();

  // ── Create Class → Generate Class Code ──
  await t.goto('/teacher/classes');
  await t.getByRole('button', { name: 'Create class' }).first().click();
  const createDialog = t.getByRole('dialog', { name: 'Create a class' });
  await createDialog.getByLabel('Class name').fill(className);
  await createDialog.getByRole('button', { name: 'Create class' }).click();
  await expect(t).toHaveURL(/\/teacher\/classes\/[a-z0-9]+$/);
  const classUrl = t.url();
  const code = (await t.getByTestId('class-code').innerText()).trim();
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);

  // ── Student Login → Join Class (the school's default: the teacher approves) ──
  const studentIdentity = testIdentity('student');
  const student = await browserAs(browser, studentIdentity);
  const s = student.page;
  await s.goto('/');
  await expect(s).toHaveURL(/\/onboarding$/);
  await s.getByLabel('Class code').fill(code);
  await s.getByRole('button', { name: 'Join class' }).click();
  await expect(s.getByTestId('my-request')).toContainText('Waiting for approval');
  await t.getByRole('tab', { name: /Requests/ }).click();
  await t
    .getByTestId('join-request')
    .filter({ hasText: studentIdentity.email })
    .getByRole('button', { name: 'Approve' })
    .click();
  await s.goto('/');
  await expect(s).toHaveURL(/\/student$/);

  // ── Teacher Publishes Materials → Student Views Materials ──
  await t.goto(classUrl);
  await t.getByRole('tab', { name: 'Materials' }).click();
  await t.getByRole('button', { name: 'Upload material' }).click();
  const upload = t.getByRole('dialog', { name: 'Upload a study material' });
  await upload.getByLabel('File').setInputFiles({
    name: 'cells.pdf',
    mimeType: 'application/pdf',
    buffer: PDF,
  });
  await upload.getByLabel('Title').fill('Cells and tissues');
  await upload.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(upload).toBeHidden();
  await s.goto('/student/materials');
  const material = s.getByTestId('material').filter({ hasText: 'Cells and tissues' });
  await expect(material).toBeVisible();
  const openHref = await material.getByRole('link', { name: /Open/ }).getAttribute('href');
  const redirect = await s.request.get(openHref!, { maxRedirects: 0 });
  expect(redirect.status()).toBe(302);
  const file = await s.request.get(redirect.headers().location!);
  expect(Buffer.from(await file.body())).toEqual(PDF);

  // ── Teacher Publishes Assignment → Student Submits ──
  await t.goto(classUrl);
  await t.getByRole('tab', { name: 'Assignments' }).click();
  await t.getByRole('button', { name: 'New assignment' }).click();
  const newAssignment = t.getByRole('dialog', { name: 'New assignment' });
  await newAssignment.getByLabel('Title').fill('Draw a plant cell');
  await newAssignment.getByLabel('Maximum marks').fill('10');
  await newAssignment.getByRole('button', { name: 'Create draft' }).click();
  await expect(t).toHaveURL(/\/assignments\/[a-z0-9]+$/);
  await t.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(t.getByText('Published to the class')).toBeVisible();

  await s.goto('/student/assignments');
  await s
    .getByTestId('assignment')
    .filter({ hasText: 'Draw a plant cell' })
    .getByRole('link', { name: /Open/ })
    .click();
  const handIn = s.getByTestId('hand-in-form');
  await handIn.getByLabel(/Your answer/).fill('Cell wall, membrane, nucleus and chloroplasts.');
  await handIn.getByRole('button', { name: 'Hand in', exact: true }).click();
  await expect(s.getByTestId('my-status').filter({ visible: true })).toHaveText('Handed in');

  // ── Teacher Grades → Student Views Result ──
  await t.reload();
  await t
    .getByTestId('submission-row')
    .filter({ hasText: studentIdentity.name })
    .getByRole('link', { name: /Review/ })
    .click();
  const grade = t.getByTestId('grade-form');
  await grade.getByLabel(/Marks/).fill('9');
  await grade.getByLabel(/Feedback/).fill('Well labelled.');
  await grade.getByRole('button', { name: 'Save and return' }).click();
  await expect(t.getByText(`Returned to ${studentIdentity.name}`)).toBeVisible();
  await s.reload();
  await expect(s.getByTestId('my-grade')).toContainText('9 / 10');
  await expect(s.getByTestId('my-grade')).toContainText('Well labelled.');

  // ── Teacher Publishes Quiz → Student Takes Quiz → Student Views Score ──
  await t.goto(classUrl);
  await t.getByRole('tab', { name: 'Quizzes' }).click();
  await t.getByRole('button', { name: 'New quiz' }).click();
  const newQuiz = t.getByRole('dialog', { name: 'New quiz' });
  await newQuiz.getByLabel('Title').fill('Cells quiz');
  await newQuiz.getByRole('button', { name: 'Create draft' }).click();
  await expect(t).toHaveURL(/\/quizzes\/[a-z0-9]+$/);
  const quizDetails = t.getByTestId('quiz-details-form');
  await quizDetails.getByLabel('Closes').fill(inDays(3));
  await quizDetails.getByRole('button', { name: 'Save details' }).click();
  await expect(t.getByText('Quiz saved')).toBeVisible();
  await t.getByRole('button', { name: 'Add a question' }).click();
  const question = t.getByTestId('question-form');
  await question.getByLabel('Marks').fill('2');
  await question.getByLabel('Question', { exact: true }).fill('Which part controls the cell?');
  for (const [i, text] of ['Wall', 'Nucleus', 'Vacuole', 'Membrane'].entries()) {
    await question.getByLabel(`Choice ${i + 1}`, { exact: true }).fill(text);
  }
  await question.getByLabel('Choice 2 is correct').check();
  await question.getByRole('button', { name: 'Add question' }).click();
  await expect(t.getByTestId('question-form')).toHaveCount(0);
  await t.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(t.getByText('Published to the class')).toBeVisible();

  await s.goto('/student/quizzes');
  await s
    .getByTestId('quiz')
    .filter({ hasText: 'Cells quiz' })
    .getByRole('link', { name: /Open/ })
    .click();
  await s.getByRole('button', { name: 'Start the quiz' }).click();
  await s.getByLabel('Nucleus').check();
  await expect(s.getByTestId('save-status')).toHaveText('All answers saved');
  await s.getByRole('button', { name: 'Submit answers' }).click();
  await s
    .getByRole('dialog', { name: 'Submit your answers?' })
    .getByRole('button', { name: 'Submit', exact: true })
    .click();
  await expect(s.getByTestId('attempt-score')).toHaveText('Your score: 2 / 2');
  await s.goto('/student/results');
  await expect(
    s.getByTestId('result').filter({ hasText: 'Cells quiz' }).getByTestId('result-marks'),
  ).toHaveText('2 / 2');
  await expect(
    s.getByTestId('result').filter({ hasText: 'Draw a plant cell' }).getByTestId('result-marks'),
  ).toHaveText('9 / 10');

  await admin.context.close();
  await teacher.context.close();
  await student.context.close();
});
