import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { server } from '../test/msw/server';
import { API_BASE } from '../test/msw/handlers';
import {
  listCredentials,
  revokeCredential,
  saveCredential,
} from './backendCredentials';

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

const API_KEY = 'AIzaSyTestKey1234567890abcdefg';
const OPENROUTER_KEY = 'sk-or-v1-test-key-1234567890abcdef';

describe('backendCredentials (SPEC-020, SPEC-036)', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());

  it('lists credential metadata', async () => {
    await expect(listCredentials()).resolves.toEqual([]);
  });

  it('saves a Gemini key and returns metadata without the key', async () => {
    const metadata = await saveCredential('gemini', API_KEY);

    expect(metadata).toMatchObject({ provider: 'gemini', keyHint: 'defg' });
    expect(JSON.stringify(metadata)).not.toContain(API_KEY);
  });

  it('saves an OpenRouter key through its provider endpoint', async () => {
    const calls: Array<{ provider: string; apiKey: string }> = [];

    server.use(
      http.put(
        `${API_BASE}/api/v1/ai/credentials/:provider`,
        async ({ params, request }) => {
          const body = (await request.json()) as { apiKey: string };
          calls.push({ provider: String(params.provider), apiKey: body.apiKey });

          return HttpResponse.json({
            provider: params.provider,
            keyHint: body.apiKey.slice(-4),
            status: 'active',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          });
        },
      ),
    );

    const metadata = await saveCredential('openrouter', OPENROUTER_KEY);

    expect(calls).toEqual([
      { provider: 'openrouter', apiKey: OPENROUTER_KEY },
    ]);
    expect(metadata).toMatchObject({
      provider: 'openrouter',
      keyHint: 'cdef',
    });
    expect(JSON.stringify(metadata)).not.toContain(OPENROUTER_KEY);
  });

  it('revokes a credential by provider', async () => {
    const deleted: string[] = [];

    server.use(
      http.delete(
        `${API_BASE}/api/v1/ai/credentials/:provider`,
        ({ params }) => {
          deleted.push(String(params.provider));

          return new HttpResponse(null, { status: 204 });
        },
      ),
    );

    await expect(revokeCredential('gemini')).resolves.toBeUndefined();
    await expect(revokeCredential('openrouter')).resolves.toBeUndefined();
    expect(deleted).toEqual(['gemini', 'openrouter']);
  });
});
