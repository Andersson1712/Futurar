import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from './msw/server';
import {
  API_BASE,
  SAMPLE_PROTAGONIST_PHOTO,
  SAMPLE_TRAITS,
} from './msw/handlers';
import { ApiError } from '../services/backendApi';
import {
  deleteProtagonistPhoto,
  generateCharacterSheet,
  getProtagonistPhoto,
  getCurrentProfileProtagonistPhoto,
  hasReadySheet,
  listProfileProtagonistPhotos,
  protagonistErrorMessage,
  updateProtagonistTraits,
  uploadProtagonistPhoto,
} from '../services/backendProtagonist';
import { t } from '../utils/messages';

const getSession = vi.fn();
const refreshSession = vi.fn();

vi.mock('../services/supabase', () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => getSession(...args),
      refreshSession: (...args: unknown[]) => refreshSession(...args),
    },
  },
}));

describe('backendProtagonist (SPEC-040 S1-S5)', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  beforeEach(() => {
    getSession.mockResolvedValue({
      data: { session: { access_token: 'token-1' } },
    });
    refreshSession.mockResolvedValue({
      data: { session: { access_token: 'token-2' } },
    });
  });
  afterEach(() => {
    server.resetHandlers();
    vi.clearAllMocks();
  });
  afterAll(() => server.close());

  it('uploads multipart FormData without setting Content-Type manually', async () => {
    let contentType: string | null = null;
    let authorization: string | null = null;
    let rawBody = '';

    server.use(
      http.post(`${API_BASE}/api/v1/protagonist-photos`, async ({ request }) => {
        contentType = request.headers.get('content-type');
        authorization = request.headers.get('authorization');
        rawBody = await request.text();

        return HttpResponse.json(
          {
            photoId: 'photo-1',
            expiresAt: '2026-12-30T12:00:00.000Z',
            mimeType: 'image/png',
            sizeBytes: 4,
          },
          { status: 201 },
        );
      }),
    );

    const photo = new File(['png'], 'ana.png', { type: 'image/png' });
    const result = await uploadProtagonistPhoto({
      profileId: 'student-1',
      photo,
      consentAccepted: true,
    });

    expect(result.photoId).toBe('photo-1');
    expect(contentType).toMatch(/^multipart\/form-data; boundary=/);
    expect(authorization).toBe('Bearer token-1');
    expect(rawBody).toContain('name="photo"; filename="');
    expect(rawBody).toMatch(/name="profileId"\r?\n\r?\nstudent-1/);
    expect(rawBody).toMatch(/name="consentVersion"\r?\n\r?\nv1/);
    expect(rawBody).toMatch(/name="consentAccepted"\r?\n\r?\ntrue/);
  });

  it('reads, lists, updates traits, generates the sheet and deletes', async () => {
    let traitsBody: unknown;
    const deleteCalls: string[] = [];

    server.use(
      http.get(`${API_BASE}/api/v1/protagonist-photos`, () =>
        HttpResponse.json([SAMPLE_PROTAGONIST_PHOTO]),
      ),
      http.put(
        `${API_BASE}/api/v1/protagonist-photos/:id/traits`,
        async ({ request }) => {
          traitsBody = await request.json();

          return HttpResponse.json({
            ...SAMPLE_PROTAGONIST_PHOTO,
            traits: traitsBody,
          });
        },
      ),
      http.delete(
        `${API_BASE}/api/v1/protagonist-photos/:id`,
        ({ params }) => {
          deleteCalls.push(String(params.id));
          return new HttpResponse(null, { status: 204 });
        },
      ),
    );

    await expect(getProtagonistPhoto('photo-1')).resolves.toMatchObject({
      id: 'photo-1',
      expiresAt: SAMPLE_PROTAGONIST_PHOTO.expiresAt,
    });
    await expect(listProfileProtagonistPhotos('student-1')).resolves.toHaveLength(1);
    await expect(getCurrentProfileProtagonistPhoto('student-1')).resolves.toMatchObject({
      photoId: 'photo-1',
    });

    const updated = await updateProtagonistTraits('photo-1', SAMPLE_TRAITS);

    expect(traitsBody).toEqual(SAMPLE_TRAITS);
    expect(updated.traits).toEqual(SAMPLE_TRAITS);

    const sheet = await generateCharacterSheet('photo-1');

    expect(sheet).toMatchObject({ source: 'photo-sheet' });
    await expect(deleteProtagonistPhoto('photo-1')).resolves.toBeUndefined();
    expect(deleteCalls).toEqual(['photo-1']);
  });

  it('detects a ready character sheet on the profile protagonist', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/protagonist-photos`, () =>
        HttpResponse.json([
          { ...SAMPLE_PROTAGONIST_PHOTO, status: 'uploaded' },
          {
            ...SAMPLE_PROTAGONIST_PHOTO,
            id: 'photo-2',
            photoId: 'photo-2',
            status: 'ready',
            sheetPath: 'users/teacher-1/profiles/student-1/character-sheet.png',
          },
        ]),
      ),
    );

    const current = await getCurrentProfileProtagonistPhoto('student-1');

    expect(current?.photoId).toBe('photo-2');
    expect(hasReadySheet(current)).toBe(true);
    expect(hasReadySheet({ ...SAMPLE_PROTAGONIST_PHOTO })).toBe(false);
  });

  it('maps protagonist error codes to es-AR messages via t()', async () => {
    expect(
      protagonistErrorMessage(
        new ApiError({
          statusCode: 503,
          code: 'PROTAGONIST_FEATURE_DISABLED',
          message: 'raw',
        }),
      ),
    ).toBe(t('protagonist.featureDisabled'));
    expect(
      protagonistErrorMessage(
        new ApiError({
          statusCode: 410,
          code: 'PROTAGONIST_PHOTO_EXPIRED',
          message: 'raw',
        }),
      ),
    ).toBe(t('protagonist.errorExpired'));
    expect(
      protagonistErrorMessage(
        new ApiError({
          statusCode: 404,
          code: 'PROTAGONIST_PHOTO_NOT_FOUND',
          message: 'raw',
        }),
      ),
    ).toBe(t('protagonist.errorNotFound'));
    expect(
      protagonistErrorMessage(
        new ApiError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'raw',
        }),
      ),
    ).toBe(t('protagonist.errorValidation'));

    server.use(
      http.get(`${API_BASE}/api/v1/protagonist-photos/:id`, () =>
        HttpResponse.json(
          {
            statusCode: 410,
            code: 'PROTAGONIST_PHOTO_EXPIRED',
            message: 'expired',
          },
          { status: 410 },
        ),
      ),
    );

    const error = await getProtagonistPhoto('photo-1').catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(protagonistErrorMessage(error)).toBe(t('protagonist.errorExpired'));
  });
});
