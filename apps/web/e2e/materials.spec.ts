import { randomUUID } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { fixtures, signInAs, testIdentity } from './helpers';

/** A tiny but valid-looking PDF (the API checks the content signature). */
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n');

async function browserAs(browser: Browser, identity: { email: string; name: string }) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInAs(page, identity);
  return { context, page };
}

/** The fixture teacher creates a class; a new student joins with the code and is approved. */
async function classWithStudent(browser: Browser) {
  const { teacherEmail } = fixtures();
  const className = `Geography ${randomUUID().slice(0, 6)}`;
  const teacher = await browserAs(browser, { email: teacherEmail, name: 'E2E Teacher' });
  await teacher.page.goto('/teacher/classes');
  await teacher.page.getByRole('button', { name: 'Create class' }).first().click();
  const dialog = teacher.page.getByRole('dialog', { name: 'Create a class' });
  await dialog.getByLabel('Class name').fill(className);
  await dialog.getByRole('button', { name: 'Create class' }).click();
  await expect(teacher.page).toHaveURL(/\/teacher\/classes\/[a-z0-9]+$/);
  const classUrl = teacher.page.url();
  const code = (await teacher.page.getByTestId('class-code').innerText()).trim();

  const studentIdentity = testIdentity('student');
  const student = await browserAs(browser, studentIdentity);
  await student.page.goto('/onboarding');
  await student.page.getByLabel('Class code').fill(code);
  await student.page.getByRole('button', { name: 'Join class' }).click();
  await expect(student.page.getByTestId('my-request')).toContainText('Waiting for approval');

  await teacher.page.reload();
  await teacher.page.getByRole('tab', { name: /Requests/ }).click();
  await teacher.page
    .getByTestId('join-request')
    .filter({ hasText: studentIdentity.email })
    .getByRole('button', { name: 'Approve' })
    .click();
  await expect(teacher.page.getByTestId('join-request')).toHaveCount(0);
  return { teacher, student, className, classUrl };
}

async function uploadPdf(page: Page, title: string, options: { viewOnly?: boolean } = {}) {
  await page.getByRole('tab', { name: 'Materials' }).click();
  await page.getByRole('button', { name: 'Upload material' }).click();
  const dialog = page.getByRole('dialog', { name: 'Upload a study material' });
  await dialog.getByLabel('File').setInputFiles({
    name: 'chapter-1.pdf',
    mimeType: 'application/pdf',
    buffer: PDF,
  });
  // The title is filled from the file name; replace it.
  await expect(dialog.getByLabel('Title')).toHaveValue('chapter-1');
  await dialog.getByLabel('Title').fill(title);
  if (options.viewOnly) await dialog.getByLabel('Allow download').click();
  await dialog.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('material-list')).toContainText(title);
}

test.describe('Sprint 7 — study materials', () => {
  test('MAT-01: a teacher uploads a PDF and an enrolled student opens and downloads it', async ({
    browser,
  }) => {
    const { teacher, student, className } = await classWithStudent(browser);
    await uploadPdf(teacher.page, 'Rivers and mountains');

    await student.page.goto('/student/materials');
    const byClass = student.page.getByTestId('materials-by-class');
    await expect(byClass).toContainText(className);
    const item = byClass.getByTestId('material').filter({ hasText: 'Rivers and mountains' });
    await expect(item).toContainText('chapter-1.pdf');

    // "Open" goes through the API's access check to a short-lived link that shows the PDF.
    const openHref = await item.getByRole('link', { name: /Open/ }).getAttribute('href');
    const redirect = await student.page.request.get(openHref!, { maxRedirects: 0 });
    expect(redirect.status()).toBe(302);
    const file = await student.page.request.get(redirect.headers().location!);
    expect(file.status()).toBe(200);
    expect(file.headers()['content-type']).toBe('application/pdf');
    expect(file.headers()['content-disposition']).toMatch(/^inline;/);
    expect(Buffer.from(await file.body())).toEqual(PDF);

    // "Download" saves the file.
    const [download] = await Promise.all([
      student.page.waitForEvent('download'),
      item.getByRole('link', { name: /Download/ }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('chapter-1.pdf');

    await teacher.context.close();
    await student.context.close();
  });

  test('view-only and draft materials, and the unpublish switch', async ({ browser }) => {
    const { teacher, student, classUrl } = await classWithStudent(browser);
    await uploadPdf(teacher.page, 'Answers (view only)', { viewOnly: true });

    const classId = classUrl.split('/').pop()!;
    await student.page.goto(`/student/classes/${classId}`);
    const item = student.page.getByTestId('material').filter({ hasText: 'Answers (view only)' });
    await expect(item.getByText('View only', { exact: true })).toBeVisible();
    await expect(item.getByRole('link', { name: /Open/ })).toBeVisible();
    await expect(item.getByRole('link', { name: /Download/ })).toHaveCount(0);
    const res = await student.page.request.get(
      `/api/classes/${classId}/materials/${await materialId(item)}/download`,
      { maxRedirects: 0 },
    );
    expect(res.status()).toBe(403);

    // The teacher unpublishes it: students no longer see it.
    await teacher.page
      .getByTestId('material')
      .filter({ hasText: 'Answers (view only)' })
      .getByRole('switch', { name: /Published/ })
      .click();
    await expect(
      teacher.page.getByTestId('material').filter({ hasText: 'Answers (view only)' }),
    ).toContainText('Draft');
    await student.page.reload();
    await expect(student.page.getByTestId('material')).toHaveCount(0);

    await teacher.context.close();
    await student.context.close();
  });

  test('MAT-02: a student who is not in the class cannot open its materials', async ({
    browser,
  }) => {
    const { teacher, student, classUrl } = await classWithStudent(browser);
    await uploadPdf(teacher.page, 'Private notes');
    const classId = classUrl.split('/').pop()!;
    await student.page.goto(`/student/classes/${classId}`);
    const id = await materialId(
      student.page.getByTestId('material').filter({ hasText: 'Private notes' }),
    );

    const outsider = await browserAs(browser, testIdentity('student'));
    const res = await outsider.page.request.get(`/api/classes/${classId}/materials/${id}/view`, {
      maxRedirects: 0,
    });
    expect(res.status()).toBe(404);
    // Without the student role the dashboard refuses them before any class data is requested.
    await outsider.page.goto(`/student/classes/${classId}`);
    await expect(
      outsider.page.getByRole('heading', { name: 'You don’t have access to this dashboard' }),
    ).toBeVisible();
    await expect(outsider.page.getByText('Private notes')).toHaveCount(0);

    // The teacher deletes it: the enrolled student's link stops working.
    await teacher.page.getByRole('button', { name: 'Delete Private notes' }).click();
    await teacher.page
      .getByRole('dialog', { name: 'Delete this material?' })
      .getByRole('button', { name: 'Delete' })
      .click();
    await expect(teacher.page.getByText('No materials yet')).toBeVisible();
    const gone = await student.page.request.get(`/api/classes/${classId}/materials/${id}/view`, {
      maxRedirects: 0,
    });
    expect(gone.status()).toBe(404);

    await teacher.context.close();
    await student.context.close();
    await outsider.context.close();
  });

  test('a file whose content does not match its name is rejected', async ({ browser }) => {
    const { teacher, student } = await classWithStudent(browser);
    await teacher.page.getByRole('tab', { name: 'Materials' }).click();
    await teacher.page.getByRole('button', { name: 'Upload material' }).click();
    const dialog = teacher.page.getByRole('dialog', { name: 'Upload a study material' });

    // Not an allowed type: refused in the browser before uploading.
    await dialog.getByLabel('File').setInputFiles({
      name: 'logo.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg/>'),
    });
    await expect(dialog.getByText('This type of file cannot be uploaded')).toBeVisible();

    // A program renamed to .pdf: refused by the server's content check.
    await dialog.getByLabel('File').setInputFiles({
      name: 'notes.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('MZ\u0090\u0000 not a pdf'),
    });
    await dialog.getByRole('button', { name: 'Upload', exact: true }).click();
    await expect(dialog.getByRole('alert')).toHaveText(
      'The file’s content does not match its name. Check the file and try again.',
    );
    await teacher.context.close();
    await student.context.close();
  });
});

/** The material ID from its Open link. */
async function materialId(item: ReturnType<Page['getByTestId']>): Promise<string> {
  const href = await item.getByRole('link', { name: /Open/ }).getAttribute('href');
  return href!.split('/materials/')[1]!.split('/')[0]!;
}
