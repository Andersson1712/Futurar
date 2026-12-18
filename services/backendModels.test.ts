import { http, HttpResponse } from 'msw';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { server } from '../test/msw/server';
import { API_BASE } from '../test/msw/handlers';
import {
  getModelCatalog,
  getModelPreference,
  saveModelPreference,
  type ModelCatalog,
} from './backendModels';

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

const CATALOG: ModelCatalog = {
  text: {
    gemini: ['gemini-3.8-flash', 'gemini-3.1-pro-preview'],
    openrouter: ['google/gemini-3.8-flash'],
  },
  image: {
    gemini: ['gemini-3.1-flash-image'],
    openrouter: ['google/gemini-3.1-flash-image', 'openai/gpt-image-2'],
  },
  tts: {
    gemini: {
      models: ['gemini-3.8-flash-tts'],
      voices: ['Kore'],
      languages: ['es-419'],
    },
  },
  defaults: {
    text: { provider: 'gemini', model: 'gemini-3.8-flash' },
    image: { provider: 'gemini', model: 'gemini-3.1-flash-image' },
    tts: { model: 'gemini-3.8-flash-tts', voice: 'Kore', language: 'es-419' },
  },
  providers: {
    gemini: { availability: 'ready' },
    openrouter: { availability: 'flag_disabled' },
  },
};

const PREFERENCE = {
  textProvider: 'gemini',
  textModel: 'gemini-3.8-flash',
  imageProvider: 'openrouter',
  imageModel: 'openai/gpt-image-2',
  ttsModel: 'gemini-3.8-flash-tts',
  ttsVoice: 'Kore',
  ttsLanguage: 'es-419',
};

describe('backendModels (SPEC-036)', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => server.resetHandlers());
  beforeEach(() => {
    server.use(
      http.get(`${API_BASE}/api/v1/ai/models`, () =>
        HttpResponse.json(CATALOG),
      ),
      http.get(`${API_BASE}/api/v1/ai/model-preferences`, () =>
        HttpResponse.json(PREFERENCE),
      ),
      http.put(`${API_BASE}/api/v1/ai/model-preferences`, async ({ request }) =>
        HttpResponse.json({
          ...PREFERENCE,
          ...((await request.json()) as Record<string, unknown>),
        }),
      ),
    );
  });

  it('loads the provider-aware catalog with TTS and availability', async () => {
    const catalog = await getModelCatalog();

    expect(catalog.text.gemini).toContain('gemini-3.1-pro-preview');
    expect(catalog.text.openrouter).toEqual(['google/gemini-3.8-flash']);
    expect(catalog.image.openrouter).toContain('openai/gpt-image-2');
    expect(catalog.tts.gemini.voices).toEqual(['Kore']);
    expect(catalog.defaults.text).toEqual({
      provider: 'gemini',
      model: 'gemini-3.8-flash',
    });
    expect(catalog.defaults.tts.language).toBe('es-419');
    expect(catalog.providers.openrouter.availability).toBe('flag_disabled');
  });

  it('reads provider, model and TTS preference', async () => {
    const preference = await getModelPreference();

    expect(preference).toEqual(PREFERENCE);
  });

  it('round-trips provider, model and TTS preference', async () => {
    const saved = await saveModelPreference({
      textProvider: 'openrouter',
      textModel: 'google/gemini-3.8-flash',
      imageProvider: 'openrouter',
      imageModel: 'openai/gpt-image-2',
      ttsModel: 'gemini-3.8-flash-tts',
      ttsVoice: 'Kore',
      ttsLanguage: 'es-419',
    });

    expect(saved.textProvider).toBe('openrouter');
    expect(saved.textModel).toBe('google/gemini-3.8-flash');
    expect(saved.imageProvider).toBe('openrouter');
    expect(saved.imageModel).toBe('openai/gpt-image-2');
    expect(saved.ttsLanguage).toBe('es-419');
  });
});
