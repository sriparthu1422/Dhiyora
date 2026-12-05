import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { apiPost, browserAs, classWithInvitedStudent, fixtures, testIdentity } from './helpers';

/** Chooses the school in the admin school picker (shown when there are several schools). */
async function pickSchool(page: Page, name: string) {
  const picker = page.getByTestId('school-picker');
  await picker.click();
  await page.getByRole('option', { name, exact: true }).click();
  await expect(picker).toContainText(name);
}

test.describe('Sprint 11 — admin dashboard and reports', () => {
  test('AUD-01: settings are changed and an account is suspended; both appear in the audit log', async ({
    browser,
  }) => {
    const { adminEmail } = fixtures();
    const admin = await browserAs(browser, { email: adminEmail, name: 'E2E Admin' });
    const a = admin.page;

    // A school of its own, so other tests are not affected.
    const id = randomUUID().slice(0, 6);
    const schoolName = `Audit School ${id}`;
    const created = await apiPost(a, '/schools', { name: schoolName, code: `audit-${id}` });
    expect(created.status()).toBe(201);
    const { id: schoolId } = (await created.json()) as { id: string };

    // A teacher in that school, signed in in their own browser.
    const teacherIdentity = testIdentity('teacher');
    expect(
      (
        await apiPost(a, `/schools/${schoolId}/invitations`, {
          email: teacherIdentity.email,
          role: 'TEACHER',
        })
      ).status(),
    ).toBe(201);
    const teacher = await browserAs(browser, teacherIdentity);
    const invitations = (await (await teacher.page.request.get('/api/me/invitations')).json()) as {
      invitations: { id: string }[];
    };
    expect(
      (
        await apiPost(teacher.page, `/me/invitations/${invitations.invitations[0]!.id}/accept`)
      ).status(),
    ).toBe(204);
    await teacher.page.goto('/teacher');
    await expect(teacher.page.getByRole('heading', { name: 'Teacher dashboard' })).toBeVisible();

    // S11-5: settings.
    await a.goto('/admin/settings');
    await pickSchool(a, schoolName);
    const form = a.getByTestId('settings-form');
    await expect(form.getByLabel('School code')).toHaveValue(`audit-${id}`);
    await form.getByLabel('Time zone').click();
    await a.getByRole('option', { name: 'UTC', exact: true }).click();
    await form.getByRole('switch', { name: /approve students before they join/ }).click();
    await form.getByRole('button', { name: 'Save settings' }).click();
    await expect(a.getByText('Settings saved')).toBeVisible();
    await a.reload();
    await expect(a.getByTestId('settings-form').getByLabel('Time zone')).toContainText('UTC');

    // S11-2: suspend the teacher (the picker remembers the school for this tab).
    await a.goto('/admin/users');
    const row = a.getByTestId('user-row').filter({ hasText: teacherIdentity.email });
    await expect(row.getByTestId('user-status')).toHaveText('Active');
    await row.getByRole('button', { name: 'Suspend' }).click();
    const dialog = a.getByRole('dialog', { name: `Suspend ${teacherIdentity.name}?` });
    await dialog.getByRole('button', { name: 'Suspend account' }).click();
    await expect(dialog.getByText('Give a reason (at least 3 characters)')).toBeVisible();
    await dialog.getByLabel('Reason').fill('Left the school');
    await dialog.getByRole('button', { name: 'Suspend account' }).click();
    await expect(row.getByTestId('user-status')).toHaveText('Suspended');

    // The teacher is signed out at once.
    await teacher.page.reload();
    await expect(teacher.page).toHaveURL(/\/login$/);

    // S11-6: both changes are in the audit log, with who did them and the details.
    await a.goto('/admin/audit-logs');
    await a.getByLabel('School').click();
    await a.getByRole('option', { name: schoolName, exact: true }).click();
    const entries = a.getByTestId('audit-entry');
    const suspended = entries.filter({ hasText: 'Suspended an account' });
    await expect(suspended).toHaveCount(1);
    await expect(suspended).toContainText(adminEmail);
    await suspended.getByText('Suspended an account').click();
    await expect(suspended.getByTestId('audit-after')).toContainText('Left the school');
    await expect(entries.filter({ hasText: 'Changed school settings' })).toHaveCount(1);

    // Filtering by activity.
    await a.getByLabel('Activity').click();
    await a.getByRole('option', { name: 'Schools and settings' }).click();
    await a.getByRole('button', { name: 'Apply filters' }).click();
    await expect(entries.filter({ hasText: 'Suspended an account' })).toHaveCount(0);
    await expect(entries.filter({ hasText: 'Changed school settings' })).toHaveCount(1);

    await admin.context.close();
    await teacher.context.close();
  });

  test('S11-4, S11-7: overview figures, school reports and CSV downloads', async ({ browser }) => {
    const { teacher, student, studentIdentity, className, classUrl } =
      await classWithInvitedStudent(browser);
    const t = teacher.page;
    const classId = classUrl.split('/').pop()!;

    // The teacher takes today's attendance and downloads the class's results.
    await t.goto(`${classUrl}?tab=attendance`);
    const attendanceRow = t.getByTestId('attendance-row').filter({ hasText: studentIdentity.name });
    await attendanceRow.getByRole('radio', { name: 'Absent' }).check();
    await t.getByRole('button', { name: 'Save attendance' }).click();
    await expect(t.getByText('Attendance saved')).toBeVisible();

    const created = await apiPost(t, `/classes/${classId}/assignments`, {
      title: 'Map work',
      instructions: 'Draw a map.',
      maxMarks: 10,
    });
    const { assignment } = (await created.json()) as { assignment: { id: string } };
    await apiPost(t, `/classes/${classId}/assignments/${assignment.id}/publish`);
    await t.goto(`${classUrl}?tab=results`);
    const classDownload = t.waitForEvent('download');
    await t.getByRole('link', { name: 'Download CSV' }).click();
    expect((await classDownload).suggestedFilename()).toMatch(
      /^results-geography-[a-z0-9-]+\.csv$/,
    );

    // The administrator's overview and reports for the fixture school.
    const { adminEmail, school } = fixtures();
    const admin = await browserAs(browser, { email: adminEmail, name: 'E2E Admin' });
    const a = admin.page;
    await a.goto('/admin');
    await pickSchool(a, school.name);
    const figures = a.getByTestId('overview-figures');
    await expect(figures.getByTestId('figure-teachers')).not.toHaveText('0');
    await expect(figures.getByTestId('figure-attendance')).toHaveText(/%$/);

    await a.getByTestId('dashboard-nav').getByRole('link', { name: 'Reports' }).click();
    await expect(a).toHaveURL(/\/admin\/reports$/);
    const classRow = a.getByTestId('report-class-row').filter({ hasText: className });
    await expect(classRow.getByTestId('report-class-rate')).toHaveText('0%');
    await expect(a.getByTestId('lowest-attendance')).toContainText(studentIdentity.name);
    const attendanceCsv = a.waitForEvent('download');
    await a.getByRole('link', { name: 'Download attendance CSV' }).click();
    expect((await attendanceCsv).suggestedFilename()).toMatch(/^attendance-.+\.csv$/);

    await a.getByRole('tab', { name: 'Results' }).click();
    await expect(a.getByTestId('results-class').filter({ hasText: className })).toBeVisible();
    const resultsCsv = a.waitForEvent('download');
    await a.getByRole('link', { name: 'Download results CSV' }).click();
    expect((await resultsCsv).suggestedFilename()).toMatch(/^results-.+\.csv$/);

    await admin.context.close();
    await teacher.context.close();
    await student.context.close();
  });
});
