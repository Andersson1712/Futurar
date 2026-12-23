import { expect, test, type Page } from '@playwright/test';
import { mockBackend } from './helpers/mockBackend';

const LONG_TITLE =
  'La aventura del dragón que quería descubrir todas las estrellas del cielo';
const BOOK_SUMMARY = {
  id: 'book-1',
  title: LONG_TITLE,
  pageCount: 2,
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const BOOK_DETAIL = {
  id: 'book-1',
  title: LONG_TITLE,
  content: 'Había una vez un dragón curioso que buscaba una estrella perdida.',
  protagonist: 'Un dragón muy curioso',
  scenery: 'Un bosque encantado',
  mission: 'Encontrar la estrella perdida',
  style: 'Acuarela',
  storySize: 'medium',
  audience: 'child',
  totalPages: 2,
  pages: [
    {
      pageNumber: 1,
      content:
        'Había una vez un dragón muy curioso que vivía en un bosque encantado y soñaba con encontrar la estrella perdida.',
      imagePrompt: 'dragón en el bosque',
    },
    {
      pageNumber: 2,
      content: 'Al final el dragón encontró la estrella y la compartió con todos.',
      imagePrompt: 'dragón y estrella',
    },
  ],
  image_url: null,
  type: 'story',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  isFavorite: false,
  dedicationTo: 'Ana',
  dedicationReason: 'su cumpleaños',
  dedicationPosition: 'start',
};

const TEACHER_USER = {
  id: 'teacher-1',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'teacher@test.local',
  app_metadata: {},
  user_metadata: { name: 'Docente' },
  created_at: '2026-01-01T00:00:00.000Z',
};

async function maybeScreenshot(page: Page, name: string): Promise<void> {
  if (!process.env.CAPTURE_MOBILE_SCREENSHOTS) return;
  test.setTimeout(120_000);
  await page.screenshot({
    path: `/tmp/futurar-mobile-${name}.png`,
    animations: 'disabled',
    caret: 'hide',
  });
}

async function mockLibrary(page: Page): Promise<void> {
  await page.route('**/api/v1/books**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/v1/books') {
      return route.fulfill({ json: [BOOK_SUMMARY] });
    }
    if (/\/books\/[^/]+$/.test(url.pathname)) {
      return route.fulfill({ json: BOOK_DETAIL });
    }
    if (/\/books\/[^/]+\/dedication$/.test(url.pathname)) {
      return route.fulfill({ json: BOOK_DETAIL });
    }
    return route.fulfill({ json: [] });
  });
}

async function mockAuth(page: Page): Promise<void> {
  const corsHeaders = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'content-type': 'application/json',
  };
  await page.route('**/auth/v1/token**', (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders });
    }
    return route.fulfill({
      status: 200,
      headers: corsHeaders,
      body: JSON.stringify({
        access_token: 'e2e-access-token',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: 'e2e-refresh-token',
        user: TEACHER_USER,
      }),
    });
  });
  await page.route('**/auth/v1/user**', (route) =>
    route.fulfill({ status: 200, headers: corsHeaders, body: JSON.stringify(TEACHER_USER) }),
  );
}

async function openStudentEntry(page: Page): Promise<void> {
  await mockBackend(page);
  await page.goto('/');
  await expect(
    page.locator('[data-option]', { hasText: 'Ana' }).first(),
  ).toBeVisible({ timeout: 15_000 });
}

async function selectAna(page: Page): Promise<void> {
  await openStudentEntry(page);
  await page.locator('[data-option]', { hasText: 'Ana' }).first().click();
  await expect(page.getByText('¿Qué quieres hacer hoy?')).toBeVisible();
}

async function goToBookOptions(page: Page): Promise<void> {
  await selectAna(page);
  await page.locator('[data-option]', { hasText: 'Crear Cuento' }).click();
  await expect(page.getByText('Elige tu Protagonista')).toBeVisible();
  await page.locator('[data-option]', { hasText: 'Un dragón' }).click();
  await expect(page.getByText('Elige el Escenario')).toBeVisible();
  await page.locator('[data-option]', { hasText: 'Un bosque' }).click();
  await page.locator('[data-option]', { hasText: 'Una estrella' }).click();
  await page.locator('[data-option]', { hasText: 'Acuarela' }).click();
  await expect(page.getByText('¿Este cuento lleva dedicatoria?')).toBeVisible();
}

async function openTeacherPanel(page: Page): Promise<void> {
  await mockBackend(page);
  await mockAuth(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Panel Docente' }).click();
  await expect(
    page.getByRole('heading', { name: 'Iniciar Sesión' }),
  ).toBeVisible();
  await page.getByLabel('Correo electrónico').fill('teacher@test.local');
  await page.getByLabel('Contraseña').fill('secret123');
  await page.getByRole('button', { name: 'Iniciar Sesión' }).click();
  await expect(page.getByText('Panel Docente')).toBeVisible({
    timeout: 15_000,
  });
}

async function openLibrary(page: Page): Promise<void> {
  await mockBackend(page);
  await mockLibrary(page);
  await page.goto('/');
  await expect(
    page.locator('[data-option]', { hasText: 'Ana' }).first(),
  ).toBeVisible({ timeout: 15_000 });
  await page.locator('[data-option]', { hasText: 'Ana' }).first().click();
  await page.locator('[data-option]', { hasText: 'Mi Biblioteca' }).click();
  await expect(page.locator('[data-option]', { hasText: LONG_TITLE })).toBeVisible();
}

async function openLibraryBook(page: Page): Promise<void> {
  await openLibrary(page);
  await page.locator('[data-option]', { hasText: LONG_TITLE }).click();
  await expect(page.locator('[data-option="read"]')).toBeVisible({
    timeout: 15_000,
  });
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const result = await page.evaluate(() => {
    const doc = document.documentElement;
    const viewportWidth = doc.clientWidth;
    const scrollableAncestor = (element: Element | null): boolean => {
      let node = element?.parentElement ?? null;
      while (node && node !== document.body) {
        const style = getComputedStyle(node);
        if (
          (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
          node.scrollWidth > node.clientWidth + 1
        ) {
          return true;
        }
        node = node.parentElement;
      }
      return false;
    };

    const clippedByAncestor = (element: Element): boolean => {
      let node = element.parentElement;
      while (node && node !== document.body) {
        const style = getComputedStyle(node);
        if (style.overflowX === 'hidden' || style.overflowX === 'clip') {
          const rect = node.getBoundingClientRect();
          if (rect.left >= -1 && rect.right <= viewportWidth + 1) return true;
        }
        node = node.parentElement;
      }
      return false;
    };

    const offenders: string[] = [];
    for (const element of Array.from(document.querySelectorAll('body *'))) {
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.right > viewportWidth + 1 || rect.left < -1) {
        if (scrollableAncestor(element)) continue;
        if (clippedByAncestor(element)) continue;
        const className =
          typeof (element as HTMLElement).className === 'string'
            ? (element as HTMLElement).className.slice(0, 70)
            : '';
        offenders.push(
          `${element.tagName}.${className} ${Math.round(rect.left)}..${Math.round(rect.right)}`,
        );
        if (offenders.length >= 5) break;
      }
    }

    return {
      viewportWidth,
      docOverflow: doc.scrollWidth > viewportWidth + 1,
      bodyOverflow: document.body.scrollWidth > window.innerWidth + 1,
      offenders,
    };
  });

  expect(result.docOverflow, JSON.stringify(result)).toBe(false);
  expect(result.bodyOverflow, JSON.stringify(result)).toBe(false);
  expect(result.offenders, JSON.stringify(result)).toEqual([]);
}

async function assertTouchTargets(page: Page): Promise<void> {
  const violations = await page.evaluate(() => {
    const bad: string[] = [];
    const interactive = Array.from(
      document.querySelectorAll<HTMLElement>(
        'button, [role="button"], a[href], input, select, textarea',
      ),
    );

    for (const element of interactive) {
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (element.closest('[aria-hidden="true"]')) continue;

      const isCheckbox =
        element instanceof HTMLInputElement &&
        (element.type === 'checkbox' || element.type === 'radio');
      if (isCheckbox) {
        const label = element.closest('label');
        if (label) {
          const labelRect = label.getBoundingClientRect();
          if (labelRect.width >= 43.5 && labelRect.height >= 43.5) continue;
        }
      }

      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.width < 43.5 || rect.height < 43.5) {
        const label =
          element.getAttribute('aria-label') ||
          element.textContent?.trim().slice(0, 30) ||
          element.tagName;
        bad.push(
          `${element.tagName}[${label}] ${Math.round(rect.width)}x${Math.round(rect.height)}`,
        );
        if (bad.length >= 8) break;
      }
    }

    for (const input of Array.from(
      document.querySelectorAll<HTMLInputElement>(
        'input[type="checkbox"], input[type="radio"]',
      ),
    )) {
      const label = input.closest('label');
      if (!label) continue;
      const rect = label.getBoundingClientRect();
      if (
        rect.width > 0 &&
        rect.height > 0 &&
        (rect.width < 43.5 || rect.height < 43.5)
      ) {
        bad.push(
          `label-for-check ${input.getAttribute('aria-label') ?? input.name ?? 'checkbox'} ${Math.round(rect.width)}x${Math.round(rect.height)}`,
        );
        if (bad.length >= 8) break;
      }
    }

    return bad;
  });

  expect(violations).toEqual([]);
}

async function computedGridColumns(page: Page, selector: string): Promise<number> {
  return page.locator(selector).first().evaluate((element) => {
    const columns = getComputedStyle(element).gridTemplateColumns.trim();
    if (!columns) return 0;
    return columns.split(/\s+/).length;
  });
}

async function openStoryDedicationDialog(page: Page): Promise<void> {
  await openLibraryBook(page);
  await page.locator('[data-option="pdf"]').click();
  const choice = page.getByRole('dialog', { name: 'Descargar PDF' });
  await expect(choice).toBeVisible();
  await choice.getByRole('button', { name: 'Con dedicatoria' }).click();
  const dedication = page.getByRole('dialog', { name: 'Agregar Dedicatoria' });
  await expect(dedication).toBeVisible();
}

async function assertDialogFits(page: Page, dialogName: string): Promise<void> {
  const dialog = page.getByRole('dialog', { name: dialogName });
  await expect(dialog).toBeVisible();
  const metrics = await dialog.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    let scrollable: Element | null = element;
    if (!['auto', 'scroll'].includes(getComputedStyle(element).overflowY)) {
      scrollable =
        element.querySelector('.modal-body') ??
        Array.from(element.querySelectorAll('*')).find((node) =>
          ['auto', 'scroll'].includes(getComputedStyle(node).overflowY),
        ) ??
        null;
    }
    const style = getComputedStyle(scrollable ?? element);
    return {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
      height: rect.height,
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth,
      overflowY: style.overflowY,
      scrollHeight: (scrollable ?? element).scrollHeight,
      clientHeight: (scrollable ?? element).clientHeight,
    };
  });

  expect(metrics.top, JSON.stringify(metrics)).toBeGreaterThanOrEqual(-1);
  expect(metrics.bottom, JSON.stringify(metrics)).toBeLessThanOrEqual(
    metrics.viewportHeight + 1,
  );
  expect(metrics.left, JSON.stringify(metrics)).toBeGreaterThanOrEqual(-1);
  expect(metrics.right, JSON.stringify(metrics)).toBeLessThanOrEqual(
    metrics.viewportWidth + 1,
  );
  expect(['auto', 'scroll']).toContain(metrics.overflowY);
}

const PHONE_VIEWPORTS = [
  { label: '360x640', width: 360, height: 640, wizardCols: 1, mapCols: 1, editorGrid3Cols: 1 },
  { label: '390x844', width: 390, height: 844, wizardCols: 1, mapCols: 1, editorGrid3Cols: 1 },
  { label: '430x932', width: 430, height: 932, wizardCols: 2, mapCols: 2, editorGrid3Cols: 2 },
] as const;

for (const viewport of PHONE_VIEWPORTS) {
  test.describe(`mobile ${viewport.label}`, () => {
    test.use({
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: true,
      hasTouch: true,
    });

    test('student entry, home and floating controls fit with phone container layout', async ({
      page,
    }) => {
      await openStudentEntry(page);
      await assertNoHorizontalOverflow(page);
      await assertTouchTargets(page);

      const rail = await page.locator('.kiosk-rail').evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return {
          width: rect.width,
          flexDirection: getComputedStyle(element).flexDirection,
        };
      });
      expect(rail.flexDirection).toBe('row');
      expect(rail.width).toBeGreaterThanOrEqual(viewport.width - 1);

      expect(
        await page.locator('.focus-container').evaluate((element) =>
          getComputedStyle(element).containerType,
        ),
      ).toBe('inline-size');
      expect(
        await page.locator('.focus-container').evaluate((element) =>
          getComputedStyle(element).containerName,
        ),
      ).toContain('focus-layout');
      expect(await computedGridColumns(page, '.focus-layout')).toBe(1);
      expect(await computedGridColumns(page, '.option-grid')).toBe(1);
      await maybeScreenshot(page, `${viewport.label}-home-profile`);

      await page.locator('[data-option]', { hasText: 'Ana' }).first().click();
      await expect(page.getByText('¿Qué quieres hacer hoy?')).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await assertTouchTargets(page);
      expect(await computedGridColumns(page, '.option-grid')).toBe(
        viewport.mapCols,
      );
      await maybeScreenshot(page, `${viewport.label}-home-menu`);

      const controlsButton = page.getByRole('button', {
        name: 'Controles de accesibilidad',
      });
      await controlsButton.click();
      const popup = page.getByRole('dialog', { name: 'Controles' });
      await expect(popup).toBeVisible();
      await popup.getByRole('button', { name: /Velocidad/ }).click();
      await expect(popup.getByText('Muy lento')).toBeVisible();
      await assertTouchTargets(page);
      await assertNoHorizontalOverflow(page);

      const popupBox = await popup.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          right: rect.right,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          overflowY: style.overflowY,
          maxHeight: style.maxHeight,
        };
      });
      expect(popupBox.top).toBeGreaterThanOrEqual(-1);
      expect(popupBox.left).toBeGreaterThanOrEqual(-1);
      expect(popupBox.right).toBeLessThanOrEqual(popupBox.viewportWidth + 1);
      expect(popupBox.bottom).toBeLessThanOrEqual(popupBox.viewportHeight + 1);
      expect(['auto', 'scroll']).toContain(popupBox.overflowY);
      expect(popupBox.maxHeight).not.toBe('none');
      await maybeScreenshot(page, `${viewport.label}-floating-controls`);
    });

    test('dedication step keeps container-query layout without overflow', async ({
      page,
    }) => {
      await goToBookOptions(page);
      await assertNoHorizontalOverflow(page);
      await assertTouchTargets(page);

      const panel = await page.locator('.wizard-panel').evaluate((element) => ({
        containerType: getComputedStyle(element).containerType,
        containerName: getComputedStyle(element).containerName,
      }));
      expect(panel.containerType).toBe('inline-size');
      expect(panel.containerName).toContain('wizard');
      await expect(
        page.getByRole('button', { name: 'Sí, lleva dedicatoria' }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'No, sin dedicatoria' }),
      ).toBeVisible();
      await maybeScreenshot(page, `${viewport.label}-wizard-options`);
    });

    test('library, story detail dialogs and reader stack on phones', async ({
      page,
    }) => {
      await openLibrary(page);
      await assertNoHorizontalOverflow(page);
      await assertTouchTargets(page);
      expect(
        await page.locator('.library-shell').evaluate((element) =>
          getComputedStyle(element).containerType,
        ),
      ).toBe('inline-size');
      await maybeScreenshot(page, `${viewport.label}-library`);

      await page.locator('[data-option]', { hasText: LONG_TITLE }).click();
      await expect(page.locator('[data-option="read"]')).toBeVisible({
        timeout: 15_000,
      });
      await assertNoHorizontalOverflow(page);
      await assertTouchTargets(page);
      await maybeScreenshot(page, `${viewport.label}-story-detail`);

      await page.locator('[data-option="pdf"]').click();
      await expect(
        page.getByRole('dialog', { name: 'Descargar PDF' }),
      ).toBeVisible();
      await assertDialogFits(page, 'Descargar PDF');
      await assertTouchTargets(page);
      await page
        .getByRole('dialog', { name: 'Descargar PDF' })
        .getByRole('button', { name: 'Con dedicatoria' })
        .click();
      await expect(
        page.getByRole('dialog', { name: 'Agregar Dedicatoria' }),
      ).toBeVisible();
      await assertDialogFits(page, 'Agregar Dedicatoria');
      await assertTouchTargets(page);
      await assertNoHorizontalOverflow(page);
      await maybeScreenshot(page, `${viewport.label}-dedication-dialog`);

      const dedicationDialog = page.getByRole('dialog', {
        name: 'Agregar Dedicatoria',
      });
      await dedicationDialog
        .getByRole('button', { name: 'Cerrar' })
        .first()
        .click();
      await expect(dedicationDialog).toBeHidden();

      await page.locator('[data-option="read"]').click();
      await expect(page.getByText('Abrir libro', { exact: true })).toBeVisible({
        timeout: 15_000,
      });
      await assertNoHorizontalOverflow(page);
      await assertTouchTargets(page);

      expect(
        await page.locator('.reader-shell').evaluate((element) => ({
          containerType: getComputedStyle(element).containerType,
          containerName: getComputedStyle(element).containerName,
        })),
      ).toEqual({ containerType: 'inline-size', containerName: 'reader' });
      const readerBody = await page.locator('.reader-body').evaluate((element) => ({
        flexDirection: getComputedStyle(element).flexDirection,
        bodyTop: element.getBoundingClientRect().top,
      }));
      expect(readerBody.flexDirection).toBe('column');
      const boxes = await page.evaluate(() => {
        const storybook = document.querySelector('.reader-storybook')?.getBoundingClientRect();
        const actions = document.querySelector('.reader-actions')?.getBoundingClientRect();
        return { storybookBottom: storybook?.bottom ?? 0, actionsTop: actions?.top ?? 0 };
      });
      expect(boxes.actionsTop).toBeGreaterThanOrEqual(boxes.storybookBottom - 1);
      await maybeScreenshot(page, `${viewport.label}-reader`);

      await page
        .locator('.reader-actions')
        .getByText('Abrir libro', { exact: true })
        .click();
      await expect(page.locator('.storybook-pages-open')).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await assertTouchTargets(page);
      await maybeScreenshot(page, `${viewport.label}-reader-open`);
    });

    test('login screen and teacher panel/editor fit and scroll their tabs', async ({
      page,
    }) => {
      await mockBackend(page);
      await mockAuth(page);
      await page.goto('/');
      await page.getByRole('button', { name: 'Panel Docente' }).click();
      await expect(
        page.getByRole('heading', { name: 'Iniciar Sesión' }),
      ).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await assertTouchTargets(page);
      await maybeScreenshot(page, `${viewport.label}-login`);

      await page.getByText('¿No tienes cuenta? Regístrate').click();
      await expect(page.getByText('Confirmar contraseña')).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await assertTouchTargets(page);
      await page.getByText('¿Ya tienes cuenta? Inicia sesión').click();
      await expect(
        page.getByRole('heading', { name: 'Iniciar Sesión' }),
      ).toBeVisible();

      await page.getByLabel('Correo electrónico').fill('teacher@test.local');
      await page.getByLabel('Contraseña').fill('secret123');
      await page.getByRole('button', { name: 'Iniciar Sesión' }).click();
      await expect(page.getByText('Panel Docente')).toBeVisible({
        timeout: 15_000,
      });
      await assertNoHorizontalOverflow(page);
      await assertTouchTargets(page);
      expect(
        await page.locator('.teacher-shell').evaluate((element) => ({
          containerType: getComputedStyle(element).containerType,
          containerName: getComputedStyle(element).containerName,
        })),
      ).toEqual({ containerType: 'inline-size', containerName: 'teacher' });
      expect(await computedGridColumns(page, '.teacher-students-grid')).toBe(1);

      const teacherTabs = await page.locator('.tabs-scroll').evaluate((element) => ({
        overflowX: getComputedStyle(element).overflowX,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      }));
      expect(teacherTabs.overflowX).toBe('auto');
      expect(teacherTabs.scrollWidth).toBeGreaterThan(teacherTabs.clientWidth);
      await page.locator('.tabs-scroll').evaluate((element) => {
        element.scrollLeft = 120;
      });
      expect(
        await page.locator('.tabs-scroll').evaluate((element) => element.scrollLeft),
      ).toBeGreaterThan(0);
      await maybeScreenshot(page, `${viewport.label}-teacher-panel`);

      await page.getByTitle('Configuración Global').click();
      await expect(
        page.getByRole('dialog', { name: 'Configuración de Cuentos' }),
      ).toBeVisible();
      await assertDialogFits(page, 'Configuración de Cuentos');
      await assertTouchTargets(page);
      await assertNoHorizontalOverflow(page);
      await maybeScreenshot(page, `${viewport.label}-config-modal`);
      await page
        .getByRole('dialog', { name: 'Configuración de Cuentos' })
        .getByRole('button', { name: 'Cerrar configuración' })
        .click();

      await page.getByRole('button', { name: 'Editar' }).first().click();
      await expect(
        page.getByRole('heading', { name: 'Editar Estudiante' }),
      ).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await assertTouchTargets(page);
      expect(
        await page.locator('.editor-shell').evaluate((element) => ({
          containerType: getComputedStyle(element).containerType,
          containerName: getComputedStyle(element).containerName,
        })),
      ).toEqual({ containerType: 'inline-size', containerName: 'editor' });

      const editorTabs = await page.locator('.tabs-scroll').evaluate((element) => ({
        overflowX: getComputedStyle(element).overflowX,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      }));
      expect(editorTabs.overflowX).toBe('auto');
      expect(editorTabs.scrollWidth).toBeGreaterThan(editorTabs.clientWidth);

      await page.getByRole('button', { name: 'Accesibilidad' }).click();
      await expect(page.getByText('Velocidad de Barrido (Escaneo)')).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await assertTouchTargets(page);
      expect(await computedGridColumns(page, '.editor-grid-3')).toBe(
        viewport.editorGrid3Cols,
      );
      await maybeScreenshot(page, `${viewport.label}-editor-config`);
    });
  });
}

test.describe('short landscape 640x360', () => {
  test.use({
    viewport: { width: 640, height: 360 },
    isMobile: true,
    hasTouch: true,
  });

  test('floating controls popup fits and scrolls inside the short viewport', async ({
    page,
  }) => {
    await selectAna(page);
    await assertNoHorizontalOverflow(page);
    await assertTouchTargets(page);

    await page.getByRole('button', { name: 'Controles de accesibilidad' }).click();
    const popup = page.getByRole('dialog', { name: 'Controles' });
    await expect(popup).toBeVisible();
    await popup.getByRole('button', { name: /Velocidad/ }).click();
    await expect(popup.getByText('Muy lento')).toBeVisible();
    await assertTouchTargets(page);

    const box = await popup.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      element.scrollTop = 120;
      return {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        overflowY: style.overflowY,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
        scrollTop: element.scrollTop,
      };
    });
    expect(box.top).toBeGreaterThanOrEqual(-1);
    expect(box.left).toBeGreaterThanOrEqual(-1);
    expect(box.right).toBeLessThanOrEqual(box.viewportWidth + 1);
    expect(box.bottom).toBeLessThanOrEqual(box.viewportHeight + 1);
    expect(['auto', 'scroll']).toContain(box.overflowY);
    expect(box.scrollHeight).toBeGreaterThan(box.clientHeight);
    expect(box.scrollTop).toBeGreaterThan(0);
  });

  test('config modal fits and scrolls its body in short landscape', async ({
    page,
  }) => {
    await openTeacherPanel(page);
    await assertNoHorizontalOverflow(page);
    await assertTouchTargets(page);
    await page.getByTitle('Configuración Global').click();
    await expect(
      page.getByRole('dialog', { name: 'Configuración de Cuentos' }),
    ).toBeVisible();
    await assertDialogFits(page, 'Configuración de Cuentos');
    await assertTouchTargets(page);
    await assertNoHorizontalOverflow(page);

    const body = await page
      .locator('.modal-body')
      .evaluate((element) => {
        const style = getComputedStyle(element);
        element.scrollTop = 120;
        return {
          overflowY: style.overflowY,
          scrollHeight: element.scrollHeight,
          clientHeight: element.clientHeight,
          scrollTop: element.scrollTop,
        };
      });
    expect(['auto', 'scroll']).toContain(body.overflowY);
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    expect(body.scrollTop).toBeGreaterThan(0);
    await maybeScreenshot(page, '640x360-config-modal');
  });

  test('story dialogs fit and scroll and book options stay within width', async ({
    page,
  }) => {
    await openStoryDedicationDialog(page);
    await assertDialogFits(page, 'Agregar Dedicatoria');
    const dialogBox = await page
      .getByRole('dialog', { name: 'Agregar Dedicatoria' })
      .evaluate((element) => {
        element.scrollTop = 120;
        return {
          scrollHeight: element.scrollHeight,
          clientHeight: element.clientHeight,
          scrollTop: element.scrollTop,
        };
      });
    expect(dialogBox.scrollHeight).toBeGreaterThan(dialogBox.clientHeight);
    expect(dialogBox.scrollTop).toBeGreaterThan(0);
    await assertTouchTargets(page);
    await assertNoHorizontalOverflow(page);
    await maybeScreenshot(page, '640x360-dedication-dialog');
  });
});

test.describe('tablet 768x1024', () => {
  test.use({
    viewport: { width: 768, height: 1024 },
    isMobile: false,
    hasTouch: true,
  });

  test('keeps desktop rail, readable grids and no overflow', async ({ page }) => {
    await goToBookOptions(page);
    await assertNoHorizontalOverflow(page);
    await assertTouchTargets(page);

    const rail = await page.locator('.kiosk-rail').evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      flexDirection: getComputedStyle(element).flexDirection,
    }));
    expect(rail.width).toBeGreaterThanOrEqual(83);
    expect(rail.width).toBeLessThanOrEqual(85);
    expect(rail.flexDirection).toBe('column');
    await expect(
      page.getByRole('button', { name: 'Sí, lleva dedicatoria' }),
    ).toBeVisible();
    await maybeScreenshot(page, 'tablet-768x1024-wizard-options');
  });
});

test.describe('desktop 1440x900', () => {
  test.use({
    viewport: { width: 1440, height: 900 },
    isMobile: false,
    hasTouch: false,
  });

  test('preserves rail, two-pane focus layout and multi-column grids', async ({
    page,
  }) => {
    await mockBackend(page);
    await page.goto('/');
    await expect(
      page.locator('[data-option]', { hasText: 'Ana' }).first(),
    ).toBeVisible({ timeout: 15_000 });
    await assertNoHorizontalOverflow(page);
    await assertTouchTargets(page);

    const rail = await page.locator('.kiosk-rail').evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      flexDirection: getComputedStyle(element).flexDirection,
    }));
    expect(rail.width).toBeGreaterThanOrEqual(83);
    expect(rail.width).toBeLessThanOrEqual(85);
    expect(rail.flexDirection).toBe('column');
    expect(await computedGridColumns(page, '.focus-layout')).toBe(2);

    await page.locator('[data-option]', { hasText: 'Ana' }).first().click();
    await page.locator('[data-option]', { hasText: 'Crear Cuento' }).click();
    await page.locator('[data-option]', { hasText: 'Un dragón' }).click();
    await page.locator('[data-option]', { hasText: 'Un bosque' }).click();
    await page.locator('[data-option]', { hasText: 'Una estrella' }).click();
    await page.locator('[data-option]', { hasText: 'Acuarela' }).click();
    await expect(page.getByText('¿Este cuento lleva dedicatoria?')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await assertTouchTargets(page);

    await mockLibrary(page);
    await page.getByRole('button', { name: 'Menú principal' }).click();
    await expect(page.getByText('¿Qué quieres hacer hoy?')).toBeVisible();
    await page.locator('[data-option]', { hasText: 'Mi Biblioteca' }).click();
    await expect(page.locator('[data-option]', { hasText: LONG_TITLE })).toBeVisible();
    await page.locator('[data-option]', { hasText: LONG_TITLE }).click();
    await expect(page.locator('[data-option="read"]')).toBeVisible({
      timeout: 15_000,
    });
    await page.locator('[data-option="read"]').click();
    await expect(page.getByText('Abrir libro', { exact: true })).toBeVisible({
      timeout: 15_000,
    });
    expect(
      await page.locator('.reader-body').evaluate((element) => ({
        flexDirection: getComputedStyle(element).flexDirection,
        storybookWidth: document
          .querySelector('.reader-storybook')
          ?.getBoundingClientRect().width ?? 0,
        actionsWidth:
          document.querySelector('.reader-actions')?.getBoundingClientRect().width ?? 0,
      })),
    ).toMatchObject({ flexDirection: 'row' });
    await assertNoHorizontalOverflow(page);
    await assertTouchTargets(page);
    await maybeScreenshot(page, 'desktop-1440x900-reader');
  });

  test('teacher panel and editor keep multi-column grids', async ({ page }) => {
    await openTeacherPanel(page);
    await assertNoHorizontalOverflow(page);
    await assertTouchTargets(page);
    expect(await computedGridColumns(page, '.teacher-students-grid')).toBe(3);
    await page.getByRole('button', { name: 'Editar' }).first().click();
    await expect(
      page.getByRole('heading', { name: 'Editar Estudiante' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Accesibilidad' }).click();
    expect(await computedGridColumns(page, '.editor-grid-3')).toBe(3);
    await assertNoHorizontalOverflow(page);
    await assertTouchTargets(page);
    await maybeScreenshot(page, 'desktop-1440x900-editor');
  });
});

test.describe('accessibility contracts on mobile', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test('reduced motion snaps dialogs, reader and progress to final states', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openStoryDedicationDialog(page);
    await assertNoHorizontalOverflow(page);

    const dialogState = await page
      .getByRole('dialog', { name: 'Agregar Dedicatoria' })
      .evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          opacity: style.opacity,
          transform: style.transform,
          transitionDuration: style.transitionDuration,
        };
      });
    expect(dialogState.opacity).toBe('1');
    expect(dialogState.transform).toBe('none');

    await page
      .getByRole('dialog', { name: 'Agregar Dedicatoria' })
      .getByRole('button', { name: 'Cerrar' })
      .first()
      .click();
    await page.waitForTimeout(550);
    await page.locator('[data-option="read"]').click();
    await expect(page.getByText('Abrir libro', { exact: true })).toBeVisible({
      timeout: 15_000,
    });

    const scanBar = await page
      .locator('.reader-actions .scan-progress-bar')
      .evaluate((element) => {
        const style = getComputedStyle(element);
        return { animationName: style.animationName, transform: style.transform };
      });
    expect(scanBar.animationName).toBe('none');
    expect(scanBar.transform).toBe('matrix(1, 0, 0, 1, 0, 0)');

    await page
      .locator('.reader-actions')
      .getByText('Abrir libro', { exact: true })
      .click();
    await expect(page.locator('.storybook-pages-open')).toBeVisible();
    const motionState = await page.evaluate(() => {
      const cover = document.querySelector('.storybook-cover');
      const pages = document.querySelector('.storybook-pages-open');
      if (!cover || !pages) throw new Error('storybook missing');
      return {
        coverOpacity: getComputedStyle(cover).opacity,
        pagesOpacity: getComputedStyle(pages).opacity,
        pagesTransform: getComputedStyle(pages).transform,
        pageAnimation: getComputedStyle(
          document.querySelector('.storybook-page') as Element,
        ).animationName,
      };
    });
    expect(motionState.coverOpacity).toBe('0');
    expect(motionState.pagesOpacity).toBe('1');
    expect(motionState.pagesTransform).toBe('none');
    expect(motionState.pageAnimation).toBe('none');
    await assertNoHorizontalOverflow(page);
    await assertTouchTargets(page);
  });

  test('keyboard scan focus is visible and pointerdown still beats scan focus', async ({
    page,
  }) => {
    await openStudentEntry(page);
    await assertNoHorizontalOverflow(page);

    let focusedOption = false;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      await page.keyboard.press('Tab');
      focusedOption = await page.evaluate(() =>
        document.activeElement?.hasAttribute('data-option') ?? false,
      );
      if (focusedOption) break;
    }
    expect(focusedOption).toBe(true);

    const focusStyle = await page.evaluate(() => {
      const style = getComputedStyle(document.activeElement as Element);
      return {
        outlineStyle: style.outlineStyle,
        outlineWidth: Number.parseFloat(style.outlineWidth),
      };
    });
    expect(focusStyle.outlineStyle).not.toBe('none');
    expect(focusStyle.outlineWidth).toBeGreaterThanOrEqual(2);

    await page.keyboard.press('Space');
    await expect(page.getByText('¿Qué quieres hacer hoy?')).toBeVisible();
    await page.locator('[data-option]', { hasText: 'Mi Biblioteca' }).click();
    await expect(page.getByText('Tu biblioteca está vacía')).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });
});
