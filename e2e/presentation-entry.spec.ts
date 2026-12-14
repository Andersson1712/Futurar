import { expect, test, type Page } from '@playwright/test';
import { mockBackend } from './helpers/mockBackend';

const PRESENTATION_TITLE = 'Los volcanes';
const PRESENTATION_TOPIC = 'Los volcanes y como cambian el paisaje';

const COMPLETED_PRESENTATION_JOB = {
  id: 'presentation-job-1',
  bookId: 'presentation-1',
  status: 'completed',
  progress: 100,
  book: {
    id: 'presentation-1',
    version: 1,
    title: PRESENTATION_TITLE,
    totalPages: 3,
    pages: [
      { pageNumber: 1, content: 'Portada\nLos volcanes' },
      { pageNumber: 2, content: 'Como son\nConos y lava' },
      { pageNumber: 3, content: 'Cierre\nGracias' },
    ],
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const PRESENTATION_DETAIL = {
  id: 'presentation-1',
  title: PRESENTATION_TITLE,
  purpose: 'school',
  topic: PRESENTATION_TOPIC,
  audience: 'child',
  slideCount: 3,
  style: 'Acuarela',
  isFavorite: false,
  content: {
    title: PRESENTATION_TITLE,
    slides: [
      { slideNumber: 1, title: 'Portada', bullets: ['Los volcanes'] },
      { slideNumber: 2, title: 'Como son', bullets: ['Conos y lava'] },
      { slideNumber: 3, title: 'Cierre', bullets: ['Gracias'] },
    ],
  },
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const PRESENTATION_SUMMARY = {
  id: 'presentation-1',
  title: PRESENTATION_TITLE,
  purpose: 'school',
  slideCount: 3,
  isFavorite: false,
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

async function mockPresentations(page: Page): Promise<void> {
  await page.route('**/api/v1/presentations?**', (route) =>
    route.fulfill({ json: [PRESENTATION_SUMMARY] }),
  );
  await page.route('**/api/v1/presentations/*', (route) =>
    route.fulfill({ json: PRESENTATION_DETAIL }),
  );
  await page.route('**/api/v1/ai/presentations/generate', (route) =>
    route.fulfill({
      status: 202,
      json: { jobId: 'presentation-job-1', status: 'queued' },
    }),
  );
  await page.route('**/api/v1/ai/jobs/presentation-job-1/events', (route) =>
    route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: `event: status\ndata: ${JSON.stringify(COMPLETED_PRESENTATION_JOB)}\n\n`,
    }),
  );
}

test.describe('presentation entry (SPEC-029B)', () => {
  test('creates a deck through the accessible wizard and reads it slide by slide', async ({
    page,
  }) => {
    await mockBackend(page);
    await mockPresentations(page);
    await page.goto('/');

    await page.getByText('Ana').click();
    await page.getByText('Presentación').click();

    await expect(page.getByText('¿Para qué es la presentación?')).toBeVisible();
    await page.getByText('Para la escuela').click();

    await expect(page.getByText('¿De qué tema querés hablar?')).toBeVisible();
    await page.getByLabel('Tema de la presentación').fill(PRESENTATION_TOPIC);
    await expect(
      page.getByText(`${PRESENTATION_TOPIC.length} de 140 letras`),
    ).toBeVisible();
    await page.getByText('Siguiente').click();

    await expect(page.getByText('¿Cuántas diapositivas querés?')).toBeVisible();
    await page.getByText('3 diapositivas').click();

    await expect(page.getByText('Elegí el estilo')).toBeVisible();
    await page.getByText('Acuarela').click();

    await expect(page.getByText('Página 1 de 3')).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole('heading', { name: 'Los volcanes' })).toBeVisible();

    await page.getByRole('button', { name: /Siguiente/ }).click();

    await expect(page.getByText('Página 2 de 3')).toBeVisible();
    await expect(page.getByText('Conos y lava')).toBeVisible();
  });

  test('lists presentaciones read-only in the library', async ({ page }) => {
    await mockBackend(page);
    await mockPresentations(page);
    await page.goto('/');

    await page.getByText('Ana').click();
    await page.getByText('Mi Biblioteca').click();
    await expect(page.getByText(PRESENTATION_TITLE)).toBeVisible();

    await page.getByText(PRESENTATION_TITLE).click();

    await expect(page.getByText('Página 1 de 3')).toBeVisible({
      timeout: 20_000,
    });
  });

  test('a failed deck generation shows a localized error and lets the student retry', async ({
    page,
  }) => {
    await mockBackend(page);
    await mockPresentations(page);
    await page.route('**/api/v1/ai/presentations/generate', (route) =>
      route.fulfill({
        status: 500,
        json: { statusCode: 500, code: 'INTERNAL', message: 'boom' },
      }),
    );
    await page.goto('/');

    await page.getByText('Ana').click();
    await page.getByText('Presentación').click();
    await page.getByText('Para la escuela').click();
    await page.getByLabel('Tema de la presentación').fill(PRESENTATION_TOPIC);
    await page.getByText('Siguiente').click();
    await page.getByText('3 diapositivas').click();
    await page.getByText('Acuarela').click();

    await expect(page.getByText('Elegí el estilo')).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      page.getByText('Ocurrió un error inesperado. Podés intentarlo otra vez.'),
    ).toBeVisible();
    await expect(page.getByText('boom')).not.toBeVisible();
  });
});
