import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { server } from '../test/msw/server';
import { API_BASE } from '../test/msw/handlers';
import {
  getStudentPresentation,
  listStudentPresentations,
  presentationDetailToStory,
  presentationSlidesToText,
  requestPresentationGeneration,
  type PresentationDetailPayload,
  type PresentationSummaryPayload,
} from './backendPresentations';

vi.mock('./supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { access_token: 'token-1' } },
      }),
      refreshSession: vi.fn(),
    },
  },
}));

const SAMPLE_SUMMARY: PresentationSummaryPayload = {
  id: 'presentation-1',
  title: 'Los volcanes',
  purpose: 'school',
  slideCount: 3,
  isFavorite: false,
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const SAMPLE_DETAIL: PresentationDetailPayload = {
  id: 'presentation-1',
  title: 'Los volcanes',
  purpose: 'school',
  topic: 'Los volcanes y como cambian el paisaje',
  audience: 'child',
  slideCount: 3,
  style: 'Simple',
  isFavorite: false,
  content: {
    title: 'Los volcanes',
    slides: [
      { slideNumber: 1, title: 'Portada', bullets: ['Los volcanes'] },
      { slideNumber: 2, title: 'Como son', bullets: ['Conos', 'Lava'] },
      { slideNumber: 3, title: 'Cierre', bullets: ['Gracias'] },
    ],
  },
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('backendPresentations', () => {
  it('lists the presentations of a profile', async () => {
    let requestedUrl = '';

    server.use(
      http.get(`${API_BASE}/api/v1/presentations`, ({ request }) => {
        requestedUrl = request.url;

        return HttpResponse.json([SAMPLE_SUMMARY]);
      }),
    );

    const result = await listStudentPresentations('profile-1');

    expect(result).toEqual([SAMPLE_SUMMARY]);
    expect(requestedUrl).toContain('profileId=profile-1');
  });

  it('fetches one presentation with its slides', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/presentations/presentation-1`, () =>
        HttpResponse.json(SAMPLE_DETAIL),
      ),
    );

    const result = await getStudentPresentation('presentation-1');

    expect(result.content.slides).toHaveLength(3);
    expect(result.content.slides[1].bullets).toEqual(['Conos', 'Lava']);
  });

  it('requests generation with an idempotency key and the mapped body', async () => {
    let body: unknown = null;
    let idempotencyKey: string | null = null;

    server.use(
      http.post(`${API_BASE}/api/v1/ai/presentations/generate`, async ({ request }) => {
        idempotencyKey = request.headers.get('Idempotency-Key');
        body = await request.json();

        return HttpResponse.json({ jobId: 'job-1', status: 'queued' }, { status: 202 });
      }),
    );

    const result = await requestPresentationGeneration({
      purpose: 'school',
      topic: 'Los volcanes',
      style: 'Simple',
      audience: 'child',
      slideCount: 3,
      profileId: 'profile-1',
    });

    expect(result).toEqual({ jobId: 'job-1', status: 'queued' });
    expect(idempotencyKey).toMatch(/^[\w-]{8,128}$/);
    expect(body).toEqual({
      purpose: 'school',
      topic: 'Los volcanes',
      style: 'Simple',
      audience: 'child',
      slideCount: 3,
      profileId: 'profile-1',
    });
  });

  it('surfaces an invalid output error from the backend', async () => {
    server.use(
      http.post(`${API_BASE}/api/v1/ai/presentations/generate`, () =>
        HttpResponse.json(
          { code: 'INVALID_OUTPUT', message: 'The provider returned an invalid presentation payload' },
          { status: 502 },
        ),
      ),
    );

    await expect(
      requestPresentationGeneration({
        purpose: 'school',
        topic: 'Los volcanes',
        style: 'Simple',
      }),
    ).rejects.toThrow('Error inesperado del servidor');
  });

  it('flattens the deck to text and maps it to a library story', () => {
    expect(presentationSlidesToText(SAMPLE_DETAIL.content.slides)).toContain(
      'Conos\nLava',
    );

    const story = presentationDetailToStory(SAMPLE_DETAIL, 'student-1');

    expect(story.type).toBe('presentation');
    expect(story.student_id).toBe('student-1');
    expect(story.content).toContain('Portada');
  });
});
