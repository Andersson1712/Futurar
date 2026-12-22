import { expect, test, type Page } from '@playwright/test';
import { mockBackend } from './helpers/mockBackend';

const SIZE_PAGES = { small: 5, medium: 10, large: 15 } as const;

interface GeneratedRequest {
  protagonist: string;
  scenery: string;
  mission: string;
  style: string;
  storySize?: keyof typeof SIZE_PAGES;
  audience?: string;
  customStructure?: string;
  dedication?: { to: string; reason?: string; position: 'start' | 'end' };
  profileId?: string;
}

interface CapturedRequest {
  key: string;
  body: GeneratedRequest;
}

function buildPages(body: GeneratedRequest) {
  const count = SIZE_PAGES[body.storySize ?? 'medium'];
  return Array.from({ length: count }, (_, index) => ({
    pageNumber: index + 1,
    content: `Página ${index + 1}: ${body.protagonist} en ${body.scenery} cumple ${body.mission}.`,
    imagePrompt: `${body.style}: ${body.protagonist} en ${body.scenery}, página ${index + 1}`,
  }));
}

function buildBook(body: GeneratedRequest) {
  const pages = buildPages(body);
  const config = {
    protagonist: body.protagonist,
    scenery: body.scenery,
    mission: body.mission,
    style: body.style,
    storySize: body.storySize ?? 'medium',
    audience: body.audience ?? 'child',
    customStructure: body.customStructure,
  };
  const dedicationText = body.dedication
    ? body.dedication.reason
      ? `Para ${body.dedication.to}: ${body.dedication.reason}`
      : `Para ${body.dedication.to}`
    : undefined;

  return {
    id: 'book-1',
    version: 1,
    title: 'La aventura del dragón',
    ...config,
    storyConfig: config,
    dedication: dedicationText,
    dedicationTo: body.dedication?.to,
    dedicationReason: body.dedication?.reason,
    dedicationPosition: body.dedication?.position,
    totalPages: pages.length,
    pages,
  };
}

async function mockBookFlow(
  page: Page,
  onGenerate: (
    body: GeneratedRequest,
    requestNumber: number,
  ) => Promise<'continue' | 'abort'> = async () => 'continue',
): Promise<{ requests: CapturedRequest[]; state: { book?: ReturnType<typeof buildBook> } }> {
  await mockBackend(page);

  const requests: CapturedRequest[] = [];
  const state: { book?: ReturnType<typeof buildBook> } = {};

  await page.route('**/api/v1/ai/books/generate', async (route) => {
    const request = route.request();
    const body = request.postDataJSON() as GeneratedRequest;
    requests.push({
      key: request.headers()['idempotency-key'] ?? '',
      body,
    });

    const action = await onGenerate(body, requests.length);
    if (action === 'abort') {
      return route.abort('failed');
    }

    state.book = buildBook(body);
    return route.fulfill({
      status: 202,
      json: { jobId: 'job-flow', status: 'queued' },
    });
  });

  await page.route('**/api/v1/ai/jobs/job-flow/events', (route) => {
    const book = state.book;
    return route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: `event: status\ndata: ${JSON.stringify({
        id: 'job-flow',
        bookId: book?.id ?? 'book-1',
        status: 'completed',
        progress: 100,
        book,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      })}\n\n`,
    });
  });

  return { requests, state };
}

async function goToBookOptions(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('[data-option]', { hasText: 'Ana' }).click();
  await page.locator('[data-option]', { hasText: 'Crear Cuento' }).click();
  await expect(page.getByText('Elige tu Protagonista')).toBeVisible();
  await page.locator('[data-option]', { hasText: 'Un dragón' }).click();
  await expect(page.getByText('Elige el Escenario')).toBeVisible();
  await page.locator('[data-option]', { hasText: 'Un bosque' }).click();
  await page.locator('[data-option]', { hasText: 'Una estrella' }).click();
  await page.locator('[data-option]', { hasText: 'Acuarela' }).click();
  await expect(page.getByText('Personalizá tu cuento')).toBeVisible();
}

test.describe('book wizard → request → final book contract (SPEC-038)', () => {
  test.setTimeout(60_000);

  test('sends every wizard choice and renders the matching book', async ({ page }) => {
    const { requests } = await mockBookFlow(page);

    await goToBookOptions(page);

    await page.getByRole('button', { name: /Pequeño/ }).click();
    await page.getByRole('button', { name: /Juvenil/ }).click();
    await page
      .getByLabel('Estructura personalizada (opcional)')
      .fill('Empieza con un misterio y termina con una fiesta.');
    await page.getByLabel('Para quién').fill('Ana');
    await page.getByLabel('Motivo (opcional)').fill('su cumpleaños');
    await page.getByRole('button', { name: 'Al final' }).click();
    await page.getByRole('button', { name: 'Crear cuento' }).click();

    await expect(
      page.getByRole('heading', { name: 'La aventura del dragón' }),
    ).toBeVisible({ timeout: 20_000 });

    expect(requests).toHaveLength(1);
    expect(requests[0].key).toBeTruthy();
    expect(requests[0].body).toMatchObject({
      protagonist: 'Un dragón',
      scenery: 'Un bosque',
      mission: 'Una estrella',
      style: 'Acuarela',
      storySize: 'small',
      audience: 'teen',
      customStructure: 'Empieza con un misterio y termina con una fiesta.',
      dedication: {
        to: 'Ana',
        reason: 'su cumpleaños',
        position: 'end',
      },
      profileId: 'student-1',
    });

    await expect(page.getByText('Tamaño: Pequeño')).toBeVisible();
    await expect(page.getByText('Audiencia: Juvenil')).toBeVisible();
    await expect(
      page.getByText('Estructura: Empieza con un misterio y termina con una fiesta.'),
    ).toBeVisible();

    await page.locator('[data-option]', { hasText: 'Leer Cuento' }).click();
    await expect(page.getByText('5 páginas')).toBeVisible();
    await expect(page.getByText('Tamaño: Pequeño')).toBeVisible();
    await expect(page.getByText('Audiencia: Juvenil')).toBeVisible();
    await expect(
      page.getByText('Estructura: Empieza con un misterio y termina con una fiesta.'),
    ).toBeVisible();

    await page.getByText('Abrir libro', { exact: true }).click();

    for (let pageNumber = 1; pageNumber <= 5; pageNumber += 1) {
      if (pageNumber > 1) {
        await page.waitForTimeout(1100);
        await page.getByText('Página siguiente').click();
      }

      await expect(
        page.getByText(
          `Página ${pageNumber}: Un dragón en Un bosque cumple Una estrella.`,
        ),
      ).toBeVisible();
      await expect(
        page.getByText(`Página ${pageNumber} de 5`).first(),
      ).toBeVisible();
    }

    await page.waitForTimeout(1100);
    await page.getByText('Página siguiente').click();
    await expect(page.locator('.storybook-dedication-text')).toHaveText(
      'Para Ana: su cumpleaños',
    );
    await expect(page.getByText('Dedicatoria del cuento').first()).toBeVisible();
  });

  test('reuses the Idempotency-Key when retrying the identical request after a network failure', async ({ page }) => {
    const { requests } = await mockBookFlow(page, async (_body, requestNumber) =>
      requestNumber === 1 ? 'abort' : 'continue',
    );

    await goToBookOptions(page);
    await page.getByRole('button', { name: 'Crear cuento' }).click();

    await expect(
      page.getByText(
        'No pudimos conectar con el servidor. Revisá la conexión e intentá de nuevo.',
      ),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Elige el Estilo Visual')).toBeVisible();

    await page.locator('[data-option]', { hasText: 'Acuarela' }).click();
    await expect(page.getByText('Personalizá tu cuento')).toBeVisible();
    await page.getByRole('button', { name: 'Crear cuento' }).click();

    await expect(
      page.getByRole('heading', { name: 'La aventura del dragón' }),
    ).toBeVisible({ timeout: 20_000 });

    expect(requests).toHaveLength(2);
    expect(requests[0].key).toBeTruthy();
    expect(requests[1].key).toBe(requests[0].key);
    expect(requests[1].body).toEqual(requests[0].body);
  });
});
