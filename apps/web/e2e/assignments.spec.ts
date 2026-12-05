import { expect, type Page, test } from '@playwright/test';
import { classWithStudent } from './helpers';

/** A tiny but valid-looking PDF (the API checks the content signature). */
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n');

/** A datetime-local value `days` from now, at 17:00 local time. */
function localDate(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T17:00`;
}

/** The teacher creates a draft from the class page and lands on the assignment page. */
async function createDraft(page: Page, title: string) {
  await page.getByRole('tab', { name: 'Assignments' }).click();
  await page.getByRole('button', { name: 'New assignment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New assignment' });
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByLabel('Maximum marks').fill('10');
  await dialog.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/teacher\/classes\/[a-z0-9]+\/assignments\/[a-z0-9]+$/);
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
}

test.describe('Sprint 8 — assignments and submissions', () => {
  test('ASM-01 to ASM-04: publish, hand in, grade privately, return, student sees the grade', async ({
    browser,
  }) => {
    const { teacher, student, studentIdentity, className } = await classWithStudent(browser);
    const t = teacher.page;
    const s = student.page;

    // ASM-01: create, add details and a file, publish.
    await createDraft(t, 'Water cycle essay');
    const details = t.getByTestId('assignment-details-form');
    await details.getByLabel('Instructions').fill('Explain evaporation and condensation.');
    await details.getByLabel('Due date and time (optional)').fill(localDate(2));
    await details.getByRole('button', { name: 'Save details' }).click();
    await expect(t.getByText('Assignment saved')).toBeVisible();
    await t.getByLabel('Attach a file').setInputFiles({
      name: 'task-sheet.pdf',
      mimeType: 'application/pdf',
      buffer: PDF,
    });
    await expect(t.getByTestId('assignment-files')).toContainText('task-sheet.pdf');
    await t.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(t.getByText('Published to the class')).toBeVisible();
    await expect(t.getByTestId('submission-counts')).toContainText('0 of 1 handed in');

    // ASM-02: the student finds it, reads it and hands in an answer with a file.
    await s.goto('/student/assignments');
    const item = s.getByTestId('assignment').filter({ hasText: 'Water cycle essay' });
    await expect(item).toContainText(className);
    await expect(item.getByTestId('my-status')).toHaveText('To do');
    await item.getByRole('link', { name: /Open/ }).click();
    // Next.js keeps the previous page mounted but hidden after a client-side navigation, so the
    // list's status badge is still in the DOM: look at the visible one only.
    await expect(s.getByTestId('instructions')).toHaveText('Explain evaporation and condensation.');
    await expect(s.getByTestId('assignment-files')).toContainText('task-sheet.pdf');
    const form = s.getByTestId('hand-in-form');
    await form.getByLabel(/Your answer/).fill('Water evaporates, condenses and falls as rain.');
    await form.getByLabel('Files', { exact: true }).setInputFiles({
      name: 'diagram.pdf',
      mimeType: 'application/pdf',
      buffer: PDF,
    });
    await form.getByRole('button', { name: 'Hand in', exact: true }).click();
    await expect(s.getByTestId('my-status').filter({ visible: true })).toHaveText('Handed in');
    await expect(s.getByTestId('my-files')).toContainText('diagram.pdf');

    // ASM-04: the teacher reviews and saves marks — not yet visible to the student (S8-1).
    await t.reload();
    const row = t.getByTestId('submission-row').filter({ hasText: studentIdentity.name });
    await expect(row.getByTestId('submission-status')).toHaveText('Handed in');
    await row.getByRole('link', { name: /Review/ }).click();
    await expect(t.getByTestId('text-answer')).toContainText('Water evaporates');
    await expect(t.getByTestId('submission-files')).toContainText('diagram.pdf');
    const grade = t.getByTestId('grade-form');
    await grade.getByLabel(/Marks/).fill('8');
    await grade.getByLabel(/Feedback/).fill('Clear explanation. Add a labelled diagram next time.');
    await grade.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(t.getByText(/does not see it until you return/)).toBeVisible();

    await s.reload();
    await expect(s.getByTestId('my-status').filter({ visible: true })).toHaveText('Being reviewed');
    await expect(s.getByTestId('my-grade')).toHaveCount(0);
    // Work under review can no longer be changed.
    await expect(s.getByRole('button', { name: /hand in again/i })).toHaveCount(0);

    // The teacher returns it; the student sees marks and feedback.
    await grade.getByRole('button', { name: 'Save and return' }).click();
    await expect(t.getByText(`Returned to ${studentIdentity.name}`)).toBeVisible();
    await s.reload();
    await expect(s.getByTestId('my-status').filter({ visible: true })).toHaveText('Returned');
    await expect(s.getByTestId('my-grade')).toContainText('8 / 10');
    await expect(s.getByTestId('my-grade')).toContainText('Add a labelled diagram next time.');
    await s.goto('/student/assignments');
    await expect(
      s.getByTestId('assignment').filter({ hasText: 'Water cycle essay' }).getByTestId('my-marks'),
    ).toHaveText('8 / 10');

    await teacher.context.close();
    await student.context.close();
  });

  test('drafts stay hidden from students; a student can hand in again before review', async ({
    browser,
  }) => {
    const { teacher, student, classUrl } = await classWithStudent(browser);
    const t = teacher.page;
    const s = student.page;
    await createDraft(t, 'Secret draft');
    const draftUrl = t.url();
    const classId = classUrl.split('/').pop()!;
    const assignmentId = draftUrl.split('/').pop()!;

    await s.goto('/student/assignments');
    await expect(s.getByRole('heading', { name: 'No assignments yet' })).toBeVisible();
    await s.goto(`/student/classes/${classId}/assignments/${assignmentId}`);
    await expect(s.getByRole('heading', { name: 'Assignment not found' })).toBeVisible();

    await t.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(t.getByText('Published to the class')).toBeVisible();
    await s.reload();
    const form = s.getByTestId('hand-in-form');
    await form.getByLabel(/Your answer/).fill('First try');
    await form.getByRole('button', { name: 'Hand in', exact: true }).click();
    await expect(s.getByTestId('my-answer')).toHaveText('First try');

    await s.getByRole('button', { name: 'Change and hand in again' }).click();
    await s
      .getByTestId('hand-in-form')
      .getByLabel(/Your answer/)
      .fill('Second try');
    await s.getByRole('button', { name: 'Hand in again' }).click();
    await expect(s.getByTestId('my-answer')).toHaveText('Second try');

    // With work handed in, the assignment can no longer go back to draft (S8-5).
    await t.reload();
    await expect(t.getByRole('button', { name: 'Move back to draft' })).toHaveCount(0);

    await teacher.context.close();
    await student.context.close();
  });
});
