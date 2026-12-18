import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../test/msw/server';
import { API_BASE } from '../test/msw/handlers';
import type { ModelCatalog, ModelPreference } from '../services/backendModels';
import { t } from '../utils/messages';
import AiModelPanel from './AiModelPanel';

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
      models: ['gemini-3.8-flash-tts', 'gemini-3.8-pro-tts'],
      voices: ['Kore', 'Puck'],
      languages: ['es-419', 'es-US'],
    },
  },
  defaults: {
    text: { provider: 'gemini', model: 'gemini-3.8-flash' },
    image: { provider: 'gemini', model: 'gemini-3.1-flash-image' },
    tts: { model: 'gemini-3.8-flash-tts', voice: 'Kore', language: 'es-419' },
  },
  providers: {
    gemini: { availability: 'ready' },
    openrouter: { availability: 'ready' },
  },
};

const DEFAULT_PREFERENCE: ModelPreference = {
  textProvider: 'gemini',
  textModel: 'gemini-3.8-flash',
  imageProvider: 'gemini',
  imageModel: 'gemini-3.1-flash-image',
  ttsModel: 'gemini-3.8-flash-tts',
  ttsVoice: 'Kore',
  ttsLanguage: 'es-419',
};

const LIST_FAILED_CATALOG: ModelCatalog = {
  ...CATALOG,
  text: { gemini: [], openrouter: CATALOG.text.openrouter },
  image: { gemini: [], openrouter: CATALOG.image.openrouter },
  tts: {
    gemini: {
      models: [],
      voices: CATALOG.tts.gemini.voices,
      languages: CATALOG.tts.gemini.languages,
    },
  },
  providers: {
    gemini: { availability: 'list_failed' },
    openrouter: { availability: 'ready' },
  },
};

function textProviderLabel() {
  return t('models.providerLabel', { modality: t('models.textModality') });
}

function imageProviderLabel() {
  return t('models.providerLabel', { modality: t('models.imageModality') });
}

describe('AiModelPanel (SPEC-036)', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());

  beforeEach(() => {
    vi.clearAllMocks();
    server.use(
      http.get(`${API_BASE}/api/v1/ai/models`, () =>
        HttpResponse.json(CATALOG),
      ),
      http.get(`${API_BASE}/api/v1/ai/model-preferences`, () =>
        HttpResponse.json(DEFAULT_PREFERENCE),
      ),
      http.put(`${API_BASE}/api/v1/ai/model-preferences`, async ({ request }) =>
        HttpResponse.json({
          ...DEFAULT_PREFERENCE,
          ...((await request.json()) as Record<string, unknown>),
        }),
      ),
    );
  });

  it('renders provider and model selects plus TTS model, voice and language', async () => {
    render(<AiModelPanel />);

    const textProvider = (await screen.findByLabelText(
      textProviderLabel(),
    )) as HTMLSelectElement;
    const textModel = screen.getByLabelText(
      t('models.textLabel'),
    ) as HTMLSelectElement;
    const imageProvider = screen.getByLabelText(
      imageProviderLabel(),
    ) as HTMLSelectElement;
    const imageModel = screen.getByLabelText(
      t('models.imageLabel'),
    ) as HTMLSelectElement;
    const ttsModel = screen.getByLabelText(
      t('models.ttsModelLabel'),
    ) as HTMLSelectElement;
    const ttsVoice = screen.getByLabelText(
      t('models.ttsVoiceLabel'),
    ) as HTMLSelectElement;
    const ttsLanguage = screen.getByLabelText(
      t('models.ttsLanguageLabel'),
    ) as HTMLSelectElement;

    expect(textProvider.value).toBe('gemini');
    expect(textModel.value).toBe('gemini-3.8-flash');
    expect(imageProvider.value).toBe('gemini');
    expect(imageModel.value).toBe('gemini-3.1-flash-image');
    expect(ttsModel.value).toBe('gemini-3.8-flash-tts');
    expect(ttsVoice.value).toBe('Kore');
    expect(ttsLanguage.value).toBe('es-419');
    expect(
      within(textModel).getByRole('option', { name: 'gemini-3.1-pro-preview' }),
    ).toBeTruthy();
    expect(within(ttsVoice).getByRole('option', { name: 'Puck' })).toBeTruthy();
    expect(
      within(ttsLanguage).queryByRole('option', { name: 'es-AR' }),
    ).toBeNull();
  });

  it('saves provider, model and TTS selections', async () => {
    let saved: ModelPreference | null = null;

    server.use(
      http.put(
        `${API_BASE}/api/v1/ai/model-preferences`,
        async ({ request }) => {
          saved = (await request.json()) as ModelPreference;

          return HttpResponse.json({ ...DEFAULT_PREFERENCE, ...saved });
        },
      ),
    );

    const user = userEvent.setup();
    render(<AiModelPanel />);

    await screen.findByLabelText(textProviderLabel());
    await user.selectOptions(
      screen.getByLabelText(textProviderLabel()),
      'openrouter',
    );
    await user.selectOptions(
      screen.getByLabelText(imageProviderLabel()),
      'openrouter',
    );
    await user.selectOptions(
      screen.getByLabelText(t('models.imageLabel')),
      'openai/gpt-image-2',
    );
    await user.selectOptions(
      screen.getByLabelText(t('models.ttsVoiceLabel')),
      'Puck',
    );
    await user.selectOptions(
      screen.getByLabelText(t('models.ttsLanguageLabel')),
      'es-US',
    );
    await user.click(screen.getByRole('button', { name: t('models.save') }));

    const savedMessage = await screen.findByText(t('models.saved'));
    expect(savedMessage.getAttribute('role')).toBe('status');
    expect(savedMessage.getAttribute('aria-live')).toBe('polite');
    expect(saved).toEqual({
      textProvider: 'openrouter',
      textModel: 'google/gemini-3.8-flash',
      imageProvider: 'openrouter',
      imageModel: 'openai/gpt-image-2',
      ttsModel: 'gemini-3.8-flash-tts',
      ttsVoice: 'Puck',
      ttsLanguage: 'es-US',
    });
  });

  it('renders unavailable providers and their models disabled with a reason', async () => {
    const flagDisabledCatalog: ModelCatalog = {
      ...CATALOG,
      providers: {
        gemini: { availability: 'ready' },
        openrouter: { availability: 'flag_disabled' },
      },
    };
    const preference: ModelPreference = {
      ...DEFAULT_PREFERENCE,
      imageProvider: 'openrouter',
      imageModel: 'openai/gpt-image-2',
    };

    server.use(
      http.get(`${API_BASE}/api/v1/ai/models`, () =>
        HttpResponse.json(flagDisabledCatalog),
      ),
      http.get(`${API_BASE}/api/v1/ai/model-preferences`, () =>
        HttpResponse.json(preference),
      ),
    );

    render(<AiModelPanel />);

    const textProvider = (await screen.findByLabelText(
      textProviderLabel(),
    )) as HTMLSelectElement;
    const reason = t('models.availability.flagDisabled');
    const openRouterOption = within(textProvider).getByRole('option', {
      name: `${t('models.providerOpenrouter')} (${reason})`,
    });
    expect(openRouterOption).toBeDisabled();

    const imageModel = screen.getByLabelText(
      t('models.imageLabel'),
    ) as HTMLSelectElement;
    expect(imageModel).toBeDisabled();
    expect(
      within(imageModel).getByRole('option', {
        name: `openai/gpt-image-2 (${reason})`,
      }),
    ).toBeDisabled();
  });

  it('disables Gemini model selects on list_failed, shows an accessible error and retries', async () => {
    let catalog: ModelCatalog = LIST_FAILED_CATALOG;

    server.use(
      http.get(`${API_BASE}/api/v1/ai/models`, () =>
        HttpResponse.json(catalog),
      ),
    );

    const user = userEvent.setup();
    render(<AiModelPanel />);

    const error = await screen.findByText(t('models.geminiListFailed'));
    expect(error.getAttribute('role')).toBe('status');
    expect(error.getAttribute('aria-live')).toBe('polite');
    expect(screen.getByLabelText(t('models.textLabel'))).toBeDisabled();
    expect(screen.getByLabelText(t('models.imageLabel'))).toBeDisabled();
    expect(screen.getByLabelText(t('models.ttsModelLabel'))).toBeDisabled();

    catalog = CATALOG;
    await user.click(screen.getByRole('button', { name: t('models.retry') }));

    await waitFor(() => {
      expect(screen.queryByText(t('models.geminiListFailed'))).toBeNull();
    });
    const textModel = screen.getByLabelText(
      t('models.textLabel'),
    ) as HTMLSelectElement;
    expect(textModel).not.toBeDisabled();
    expect(textModel.value).toBe('gemini-3.8-flash');
    expect(
      within(textModel).getByRole('option', {
        name: 'gemini-3.1-pro-preview',
      }),
    ).toBeTruthy();
  });

  it('restores provider, model and TTS defaults', async () => {
    const preference: ModelPreference = {
      textProvider: 'openrouter',
      textModel: 'google/gemini-3.8-flash',
      imageProvider: 'openrouter',
      imageModel: 'openai/gpt-image-2',
      ttsModel: 'gemini-3.8-pro-tts',
      ttsVoice: 'Puck',
      ttsLanguage: 'es-US',
    };

    server.use(
      http.get(`${API_BASE}/api/v1/ai/model-preferences`, () =>
        HttpResponse.json(preference),
      ),
    );

    const user = userEvent.setup();
    render(<AiModelPanel />);

    await screen.findByLabelText(textProviderLabel());
    expect(
      (screen.getByLabelText(textProviderLabel()) as HTMLSelectElement).value,
    ).toBe('openrouter');
    expect(
      (screen.getByLabelText(t('models.ttsVoiceLabel')) as HTMLSelectElement)
        .value,
    ).toBe('Puck');

    await user.click(
      screen.getByRole('button', { name: t('models.restoreDefaults') }),
    );

    expect(
      (screen.getByLabelText(textProviderLabel()) as HTMLSelectElement).value,
    ).toBe(CATALOG.defaults.text.provider);
    expect(
      (screen.getByLabelText(t('models.textLabel')) as HTMLSelectElement).value,
    ).toBe(CATALOG.defaults.text.model);
    expect(
      (screen.getByLabelText(imageProviderLabel()) as HTMLSelectElement).value,
    ).toBe(CATALOG.defaults.image.provider);
    expect(
      (screen.getByLabelText(t('models.imageLabel')) as HTMLSelectElement).value,
    ).toBe(CATALOG.defaults.image.model);
    expect(
      (screen.getByLabelText(t('models.ttsModelLabel')) as HTMLSelectElement)
        .value,
    ).toBe(CATALOG.defaults.tts.model);
    expect(
      (screen.getByLabelText(t('models.ttsVoiceLabel')) as HTMLSelectElement)
        .value,
    ).toBe(CATALOG.defaults.tts.voice);
    expect(
      (screen.getByLabelText(t('models.ttsLanguageLabel')) as HTMLSelectElement)
        .value,
    ).toBe(CATALOG.defaults.tts.language);
  });

  it('shows a clear message when a model slug is rejected', async () => {
    server.use(
      http.put(`${API_BASE}/api/v1/ai/model-preferences`, () =>
        HttpResponse.json(
          {
            statusCode: 422,
            code: 'INVALID_MODEL',
            message: 'Unknown text model "retired/model"',
          },
          { status: 422 },
        ),
      ),
    );

    const user = userEvent.setup();
    render(<AiModelPanel />);

    await screen.findByLabelText(t('models.textLabel'));
    await user.click(screen.getByRole('button', { name: t('models.save') }));

    const message = await screen.findByText(t('models.invalidModel'));
    expect(message.getAttribute('role')).toBe('status');
    expect(message.getAttribute('aria-live')).toBe('polite');
    await waitFor(() => {
      expect(screen.queryByText(t('models.saved'))).toBeNull();
    });
  });
});
