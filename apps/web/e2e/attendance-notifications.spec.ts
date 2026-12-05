import { expect, test } from '@playwright/test';
import { apiPost, classWithStudent } from './helpers';

test.describe('Sprint 10 — attendance and notifications', () => {
  test('NOT-01, NOT-02, ATT-01, ATT-02: a new assignment reaches the student, attendance is taken, changed and seen', async ({
    browser,
  }) => {
    const { teacher, student, studentIdentity, className, classUrl } =
      await classWithStudent(browser);
    const t = teacher.page;
    const s = student.page;
    const classId = classUrl.split('/').pop()!;

    // NOT-01: the teacher publishes an assignment (the publishing screens are covered in Sprint 8).
    const created = await apiPost(t, `/classes/${classId}/assignments`, {
      title: 'Field trip notes',
      instructions: 'Write what you saw.',
      maxMarks: 10,
      dueAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    });
    expect(created.status()).toBe(201);
    const { assignment } = (await created.json()) as { assignment: { id: string } };
    expect(
      (await apiPost(t, `/classes/${classId}/assignments/${assignment.id}/publish`)).status(),
    ).toBe(200);

    // The bell shows it (sent by a background job, so allow a moment).
    await s.goto('/student');
    const bell = s.getByTestId('notification-bell');
    await expect(async () => {
      await s.reload();
      await expect(bell.getByTestId('unread-count')).toHaveText('1', { timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await expect(bell).toHaveAccessibleName('Notifications, 1 unread');

    await bell.click();
    const item = s
      .getByTestId('notification-menu')
      .getByTestId('notification')
      .filter({ hasText: 'New assignment: Field trip notes' });
    await expect(item).toContainText(className);
    await item.click();
    await expect(s).toHaveURL(
      new RegExp(`/student/classes/${classId}/assignments/${assignment.id}$`),
    );
    await expect(
      s.getByRole('heading', { level: 1, name: 'Field trip notes' }).filter({ visible: true }),
    ).toBeVisible();

    // NOT-02: opening it marked it read, and that is saved.
    await expect(bell.getByTestId('unread-count')).toHaveCount(0);
    await s.goto('/student/notifications');
    await expect(s.getByTestId('unread-summary')).toHaveText('All read');
    await s.reload();
    await expect(s.getByTestId('unread-summary')).toHaveText('All read');
    await expect(bell.getByTestId('unread-count')).toHaveCount(0);

    // ATT-01: the teacher takes today's attendance from the class page (everyone starts present).
    await t.goto(`${classUrl}?tab=attendance`);
    const row = t.getByTestId('attendance-row').filter({ hasText: studentIdentity.name });
    await expect(t.getByTestId('attendance-marked')).toHaveText('Not taken yet');
    await expect(row.getByRole('radio', { name: 'Present' })).toBeChecked();
    await row.getByRole('radio', { name: 'Absent' }).check();
    await row.getByLabel(`Note for ${studentIdentity.name}`).fill('Dentist');
    await t.getByRole('button', { name: 'Save attendance' }).click();
    await expect(t.getByText('Attendance saved')).toBeVisible();
    await expect(t.getByTestId('attendance-marked')).toHaveText('Taken');
    const summary = t.getByTestId('summary-row').filter({ hasText: studentIdentity.name });
    await expect(summary.getByTestId('summary-rate')).toHaveText('0%');

    // S10-1: the teacher changes it; the rate follows (late counts as attended).
    await row.getByRole('radio', { name: 'Late' }).check();
    await t.getByRole('button', { name: 'Save attendance' }).click();
    await expect(summary.getByTestId('summary-rate')).toHaveText('100%');
    await expect(row.getByRole('radio', { name: 'Late' })).toBeChecked();

    // S10-5: the CSV download.
    const download = t.waitForEvent('download');
    await t.getByRole('link', { name: 'Download CSV' }).click();
    expect((await download).suggestedFilename()).toMatch(/^attendance-geography-[a-z0-9-]+\.csv$/);

    // ATT-02: the student sees their own record and rate.
    await s.goto('/student/attendance');
    const mine = s.getByTestId('class-attendance').filter({ hasText: className });
    await expect(mine.getByTestId('my-rate')).toHaveText('100%');
    const record = mine.getByTestId('my-attendance-record');
    await expect(record).toHaveCount(1);
    await expect(record.getByTestId('attendance-status')).toHaveText('Late');
    await expect(record).toContainText('Dentist');

    await teacher.context.close();
    await student.context.close();
  });
});
