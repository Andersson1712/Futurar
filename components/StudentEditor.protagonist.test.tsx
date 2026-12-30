import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../test/msw/server';
import {
  API_BASE,
  SAMPLE_PROTAGONIST_PHOTO,
  SAMPLE_TRAITS,
} from '../test/msw/handlers';
import { expectNoA11yViolations } from '../test/a11y';
import StudentEditor from './StudentEditor';
import { t } from '../utils/messages';
import type { Student } from '../types/database';

vi.mock('../services/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { access_token: 'token-1' } },
      }),
      refreshSession: vi.fn(),
    },
  },
}));

const STUDENT = {
  id: 'student-1',
  teacher_id: 'teacher-1',
  name: 'Ana',
  age: 8,
  birthdate: null,
  avatar_icon: 'person',
  notes: null,
  is_active: true,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
} as unknown as Student;

function renderEditor() {
  return render(
    <StudentEditor
      student={STUDENT}
      onSave={vi.fn()}
      onCancel={vi.fn()}
      iconOptions={['person']}
    />,
  );
}

async function openProtagonistTab() {
  const view = renderEditor();
  fireEvent.click(screen.getByRole('button', { name: t('protagonist.tab') }));
  await screen.findByLabelText(t('protagonist.fileLabel'));
  return view;
}

describe('StudentEditor protagonist module (SPEC-040 S5)', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());

  it('blocks upload until guardian consent is accepted and shows the retention notice', async () => {
    let uploads = 0;
    server.use(
      http.get(`${API_BASE}/api/v1/protagonist-photos`, () =>
        HttpResponse.json([]),
      ),
      http.post(`${API_BASE}/api/v1/protagonist-photos`, () => {
        uploads += 1;
        return HttpResponse.json(
          {
            photoId: 'photo-1',
            expiresAt: SAMPLE_PROTAGONIST_PHOTO.expiresAt,
            mimeType: 'image/png',
            sizeBytes: 4,
          },
          { status: 201 },
        );
      }),
      http.post(
        `${API_BASE}/api/v1/protagonist-photos/:id/character-sheet`,
        () =>
          HttpResponse.json(
            {
              statusCode: 503,
              code: 'PROVIDER_UNAVAILABLE',
              message: 'AI provider unavailable',
            },
            { status: 503 },
          ),
      ),
    );

    await openProtagonistTab();

    const fileInput = screen.getByLabelText(t('protagonist.fileLabel'));
    fireEvent.change(fileInput, {
      target: {
        files: [new File(['png'], 'ana.png', { type: 'image/png' })],
      },
    });

    const uploadButton = screen.getByRole('button', {
      name: t('protagonist.upload'),
    });
    expect(uploadButton).toBeDisabled();

    fireEvent.click(uploadButton);
    expect(uploads).toBe(0);

    const consent = screen.getByRole('checkbox', {
      name: t('protagonist.consentLabel'),
    });
    fireEvent.click(consent);
    expect(uploadButton).toBeEnabled();

    fireEvent.click(uploadButton);

    expect(
      await screen.findByText(t('protagonist.errorGeneric')),
    ).toBeInTheDocument();
    expect(uploads).toBe(1);
    expect(
      screen.getByText(/La foto original se borra el/),
    ).toBeInTheDocument();
    expect(
      screen.getByAltText(t('protagonist.previewAlt')),
    ).toBeInTheDocument();
  });

  it('analyzes the photo and generates the sheet automatically after upload', async () => {
    let sheetCalls = 0;
    let savedTraits = 0;
    let sheetBuilt = false;
    const pendingPhoto = {
      ...SAMPLE_PROTAGONIST_PHOTO,
      status: 'active',
      traits: null,
      sheetPath: null,
    };
    const sheetReady = {
      ...pendingPhoto,
      status: 'sheet_ready',
      traits: SAMPLE_TRAITS,
      sheetPath: 'users/teacher-1/profiles/student-1/character-sheet.png',
      sheetPreviewUrl: 'https://signed.example/character-sheet.png',
      photoPreviewUrl: null,
    };

    server.use(
      http.get(`${API_BASE}/api/v1/protagonist-photos`, () =>
        HttpResponse.json([]),
      ),
      http.get(`${API_BASE}/api/v1/protagonist-photos/:id`, () =>
        HttpResponse.json(sheetBuilt ? sheetReady : pendingPhoto),
      ),
      http.put(
        `${API_BASE}/api/v1/protagonist-photos/:id/traits`,
        () => {
          savedTraits += 1;
          return HttpResponse.json(pendingPhoto);
        },
      ),
      http.post(
        `${API_BASE}/api/v1/protagonist-photos/:id/character-sheet`,
        () => {
          sheetCalls += 1;
          sheetBuilt = true;
          return HttpResponse.json({
            sheetPath: sheetReady.sheetPath,
            traits: SAMPLE_TRAITS,
            source: 'photo-sheet',
          });
        },
      ),
    );

    await openProtagonistTab();

    fireEvent.change(screen.getByLabelText(t('protagonist.fileLabel')), {
      target: {
        files: [new File(['png'], 'ana.png', { type: 'image/png' })],
      },
    });
    fireEvent.click(
      screen.getByRole('checkbox', { name: t('protagonist.consentLabel') }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: t('protagonist.upload') }),
    );

    expect(
      await screen.findByText(t('protagonist.sheetReady')),
    ).toBeInTheDocument();
    expect(sheetCalls).toBe(1);
    expect(savedTraits).toBe(0);
    expect(
      (
        screen.getByLabelText(t('protagonist.hairColor')) as HTMLInputElement
      ).value,
    ).toBe('Negro');
    expect(
      screen.getByAltText(t('protagonist.sheetPreviewAlt')),
    ).toBeInTheDocument();
  });

  it('lets the AI analyze the photo and build the sheet with an empty traits form', async () => {
    let sheetCalls = 0;
    let savedTraits = 0;
    let sheetBuilt = false;
    const pendingPhoto = {
      ...SAMPLE_PROTAGONIST_PHOTO,
      status: 'active',
      traits: null,
      sheetPath: null,
    };
    const sheetReady = {
      ...pendingPhoto,
      status: 'sheet_ready',
      traits: SAMPLE_TRAITS,
      sheetPath: 'users/teacher-1/profiles/student-1/character-sheet.png',
      sheetPreviewUrl: 'https://signed.example/character-sheet.png',
      photoPreviewUrl: null,
    };

    server.use(
      http.get(`${API_BASE}/api/v1/protagonist-photos`, () =>
        HttpResponse.json([pendingPhoto]),
      ),
      http.get(`${API_BASE}/api/v1/protagonist-photos/:id`, () =>
        HttpResponse.json(sheetBuilt ? sheetReady : pendingPhoto),
      ),
      http.put(
        `${API_BASE}/api/v1/protagonist-photos/:id/traits`,
        () => {
          savedTraits += 1;
          return HttpResponse.json(pendingPhoto);
        },
      ),
      http.post(
        `${API_BASE}/api/v1/protagonist-photos/:id/character-sheet`,
        () => {
          sheetCalls += 1;
          sheetBuilt = true;
          return HttpResponse.json({
            sheetPath: sheetReady.sheetPath,
            traits: SAMPLE_TRAITS,
            source: 'photo-sheet',
          });
        },
      ),
    );

    await openProtagonistTab();

    fireEvent.click(
      screen.getByRole('button', { name: t('protagonist.generateSheet') }),
    );

    expect(
      await screen.findByText(t('protagonist.sheetReady')),
    ).toBeInTheDocument();
    expect(sheetCalls).toBe(1);
    expect(savedTraits).toBe(0);
    expect(
      (
        screen.getByLabelText(t('protagonist.hairColor')) as HTMLInputElement
      ).value,
    ).toBe('Negro');
    expect(
      screen.getByAltText(t('protagonist.sheetPreviewAlt')),
    ).toBeInTheDocument();
  });

  it('saves the exact traits DTO payload and generates the character sheet', async () => {
    let savedBody: unknown;
    let sheetCalls = 0;

    server.use(
      http.get(`${API_BASE}/api/v1/protagonist-photos`, () =>
        HttpResponse.json([SAMPLE_PROTAGONIST_PHOTO]),
      ),
      http.put(
        `${API_BASE}/api/v1/protagonist-photos/:id/traits`,
        async ({ request }) => {
          savedBody = await request.json();

          return HttpResponse.json({
            ...SAMPLE_PROTAGONIST_PHOTO,
            traits: savedBody,
          });
        },
      ),
      http.post(
        `${API_BASE}/api/v1/protagonist-photos/:id/character-sheet`,
        () => {
          sheetCalls += 1;
          return HttpResponse.json({
            sheetPath:
              'users/teacher-1/profiles/student-1/character-sheet.png',
            traits: SAMPLE_TRAITS,
            source: 'photo-sheet',
          });
        },
      ),
    );

    await openProtagonistTab();

    const hairColor = await screen.findByLabelText(
      t('protagonist.hairColor'),
    );
    fireEvent.change(hairColor, { target: { value: 'Rubio' } });
    fireEvent.change(screen.getByLabelText(t('protagonist.glasses')), {
      target: { value: 'Anteojos oscuros' },
    });
    fireEvent.click(
      screen.getByRole('checkbox', { name: t('protagonist.deviceWalker') }),
    );

    fireEvent.click(
      screen.getByRole('button', { name: t('protagonist.saveTraits') }),
    );

    await waitFor(() => {
      expect(savedBody).toEqual({
        hairColor: 'Rubio',
        hairStyle: 'Corto',
        skinTone: 'Clara',
        eyeColor: 'Marrón',
        glasses: 'Anteojos oscuros',
        freckles: 'Pecas suaves',
        assistiveDevices: ['wheelchair', 'walker'],
        clothingHints: 'Remera azul',
        distinguishingFeatures: 'Sonrisa',
      });
    });

    fireEvent.click(
      screen.getByRole('button', { name: t('protagonist.generateSheet') }),
    );

    expect(
      await screen.findByText(t('protagonist.sheetReady')),
    ).toBeInTheDocument();
    expect(sheetCalls).toBe(1);
  });

  it('confirms deletion with an accessible dialog; cancel keeps the photo', async () => {
    let deleteCalls = 0;

    server.use(
      http.get(`${API_BASE}/api/v1/protagonist-photos`, () =>
        HttpResponse.json([SAMPLE_PROTAGONIST_PHOTO]),
      ),
      http.delete(
        `${API_BASE}/api/v1/protagonist-photos/:id`,
        () => {
          deleteCalls += 1;
          return new HttpResponse(null, { status: 204 });
        },
      ),
    );

    const { container } = await openProtagonistTab();
    await screen.findByAltText(t('protagonist.previewAlt'));

    fireEvent.click(
      screen.getByRole('button', { name: t('protagonist.delete') }),
    );

    const dialog = screen.getByRole('dialog', {
      name: t('protagonist.deleteTitle'),
    });
    expect(dialog).toBeInTheDocument();
    await expectNoA11yViolations(dialog);
    expect(deleteCalls).toBe(0);

    fireEvent.click(
      within(dialog).getByRole('button', { name: t('protagonist.cancel') }),
    );
    expect(
      screen.queryByRole('dialog', { name: t('protagonist.deleteTitle') }),
    ).not.toBeInTheDocument();
    expect(deleteCalls).toBe(0);
    expect(
      screen.getByAltText(t('protagonist.previewAlt')),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: t('protagonist.delete') }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: t('protagonist.deleteConfirm') }),
    );

    await waitFor(() => {
      expect(deleteCalls).toBe(1);
    });
    expect(
      await screen.findByText(t('protagonist.deleted')),
    ).toBeInTheDocument();
    expect(
      screen.queryByAltText(t('protagonist.previewAlt')),
    ).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('shows the disabled explanation when the backend answers PROTAGONIST_FEATURE_DISABLED', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/protagonist-photos`, () =>
        HttpResponse.json([]),
      ),
      http.post(`${API_BASE}/api/v1/protagonist-photos`, () =>
        HttpResponse.json(
          {
            statusCode: 503,
            code: 'PROTAGONIST_FEATURE_DISABLED',
            message: 'feature disabled',
          },
          { status: 503 },
        ),
      ),
    );

    await openProtagonistTab();

    fireEvent.change(screen.getByLabelText(t('protagonist.fileLabel')), {
      target: {
        files: [new File(['png'], 'ana.png', { type: 'image/png' })],
      },
    });
    fireEvent.click(
      screen.getByRole('checkbox', { name: t('protagonist.consentLabel') }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: t('protagonist.upload') }),
    );

    expect(
      await screen.findByText(t('protagonist.featureDisabled')),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: t('protagonist.upload') }),
    ).toBeDisabled();
    expect(screen.getByLabelText(t('protagonist.fileLabel'))).toBeDisabled();
  });

  it('has no axe violations with a loaded protagonist photo', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/protagonist-photos`, () =>
        HttpResponse.json([SAMPLE_PROTAGONIST_PHOTO]),
      ),
    );

    const { container } = await openProtagonistTab();
    await screen.findByAltText(t('protagonist.previewAlt'));
    await expectNoA11yViolations(container);
  });
});
