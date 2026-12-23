import { expect, test } from '@playwright/test';
import { mockBackend } from './helpers/mockBackend';

test.describe('critical flow (SPEC-018)', () => {
  test('wizard generates a book and reaches the reader', async ({ page }) => {
    await mockBackend(page);
    await page.goto('/');

    await page.locator('[data-option]', { hasText: 'Ana' }).click();
    await expect(page.getByText('¿Qué quieres hacer hoy?')).toBeVisible();

    await page.locator('[data-option]', { hasText: 'Crear Cuento' }).click();
    await expect(page.getByText('Elige tu Protagonista')).toBeVisible();

    await page.locator('[data-option]', { hasText: 'Un dragón' }).click();
    await expect(page.getByText('Elige el Escenario')).toBeVisible();

    await page.locator('[data-option]', { hasText: 'Un bosque' }).click();
    await page.locator('[data-option]', { hasText: 'Una estrella' }).click();
    await page.locator('[data-option]', { hasText: 'Acuarela' }).click();
    await expect(page.getByText('¿Este cuento lleva dedicatoria?')).toBeVisible();
    await page.getByRole('button', { name: 'No, sin dedicatoria' }).click();

    await expect(
      page.getByText('La aventura del dragón'),
    ).toBeVisible({ timeout: 20_000 });
  });
});
