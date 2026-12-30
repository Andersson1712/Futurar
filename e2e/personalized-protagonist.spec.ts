import { expect, test } from '@playwright/test';
import { mockBackend } from './helpers/mockBackend';

test.describe('personalized protagonist (SPEC-040 S5)', () => {
  test('offers Mi protagonista with a ready sheet and sends protagonistPhotoId', async ({
    page,
  }) => {
    await mockBackend(page);

    await page.route(
      /\/api\/v1\/protagonist-photos\?profileId=student-1$/,
      (route) =>
        route.fulfill({
          json: [
            {
              id: 'photo-1',
              photoId: 'photo-1',
              profileId: 'student-1',
              status: 'ready',
              sheetPath:
                'users/teacher-1/profiles/student-1/character-sheet.png',
              expiresAt: '2026-12-30T12:00:00.000Z',
            },
          ],
        }),
    );

    let generateBody: Record<string, unknown> | undefined;
    await page.route('**/api/v1/ai/books/generate', async (route) => {
      generateBody = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 202,
        json: { jobId: 'job-1', status: 'queued' },
      });
    });

    await page.goto('/');

    await page.locator('[data-option]', { hasText: 'Ana' }).click();
    await page.locator('[data-option]', { hasText: 'Crear Cuento' }).click();
    await expect(
      page.locator('[data-option]', { hasText: 'Mi protagonista' }),
    ).toBeVisible();

    await page.locator('[data-option]', { hasText: 'Mi protagonista' }).click();
    await expect(page.getByText('Elige el Escenario')).toBeVisible();
    await page.locator('[data-option]', { hasText: 'Un bosque' }).click();
    await page.locator('[data-option]', { hasText: 'Una estrella' }).click();
    await page.locator('[data-option]', { hasText: 'Acuarela' }).click();
    await expect(page.getByText('¿Este cuento lleva dedicatoria?')).toBeVisible();
    await page.getByRole('button', { name: 'No, sin dedicatoria' }).click();

    await expect(page.getByText('La aventura del dragón')).toBeVisible({
      timeout: 20_000,
    });
    expect(generateBody).toMatchObject({
      protagonist: 'Mi protagonista',
      protagonistPhotoId: 'photo-1',
      profileId: 'student-1',
    });
  });
});
