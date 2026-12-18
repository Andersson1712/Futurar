import { ConfigService } from '@nestjs/config';
import type { PinoLogger } from 'nestjs-pino';
import {
  GEMINI_DEFAULTS,
  GEMINI_TTS_LANGUAGES,
  GEMINI_TTS_VOICES,
} from '../infrastructure/gemini/gemini.config';
import {
  OPENROUTER_DEFAULTS,
  OPENROUTER_IMAGE_ALTERNATES,
} from '../infrastructure/openrouter/openrouter.config';
import { InMemoryTeacherAiSettingsRepository } from './in-memory-teacher-ai-settings.repository';
import { ModelSelectionService } from './model-selection.service';
import type { GeminiCatalogSnapshot } from './gemini-model-catalog.service';

const DEFAULT_TEXT = GEMINI_DEFAULTS.textModel;
const DEFAULT_IMAGE = GEMINI_DEFAULTS.imageModel;
const OR_TEXT = OPENROUTER_DEFAULTS.textModel;
const OR_IMAGE = OPENROUTER_DEFAULTS.imageModel;
const DESIGN_IMAGE = OPENROUTER_IMAGE_ALTERNATES[1];

const DISCOVERED: GeminiCatalogSnapshot = {
  text: [
    GEMINI_DEFAULTS.textModel,
    'gemini-live-only',
    'gemini-3.1-pro-preview',
  ],
  image: [GEMINI_DEFAULTS.imageModel],
  tts: [GEMINI_DEFAULTS.ttsModel],
  failed: false,
};

function spyLogger(): { logger: PinoLogger; warn: jest.Mock } {
  const warn = jest.fn();
  const logger = {
    setContext: jest.fn(),
    warn,
  } as unknown as PinoLogger;

  return { logger, warn };
}

function captureError(fn: () => unknown) {
  return Promise.resolve()
    .then(() => fn())
    .then(
      () => undefined,
      (error: unknown) => error as { code?: string; getStatus: () => number },
    );
}

interface BuildOptions {
  config?: Record<string, unknown>;
  secret?: jest.Mock;
  discover?: jest.Mock;
  cached?: jest.Mock;
}

function build(options: BuildOptions = {}) {
  const repository = new InMemoryTeacherAiSettingsRepository();
  const { logger, warn } = spyLogger();
  const secret =
    options.secret ??
    jest
      .fn()
      .mockImplementation((name: string) =>
        Promise.resolve(
          name === 'GEMINI_API_KEY' ? 'gemini-key' : 'openrouter-key',
        ),
      );
  const discover =
    options.discover ??
    jest.fn().mockResolvedValue({ ...DISCOVERED, text: [...DISCOVERED.text] });
  const cached = options.cached ?? jest.fn().mockResolvedValue(undefined);
  const geminiCatalog = {
    discover,
    getCachedModels: cached,
    invalidateCache: jest.fn(),
  };
  const service = new ModelSelectionService(
    repository,
    new ConfigService({
      OPENROUTER_BOOK_TEXT_MODEL: OR_TEXT,
      OPENROUTER_BOOK_IMAGE_MODEL: OR_IMAGE,
      ...options.config,
    }),
    logger,
    { get: secret },
    geminiCatalog as never,
  );

  return {
    service,
    repository,
    warn,
    secret,
    discover,
    cached,
    geminiCatalog,
  };
}

describe('ModelSelectionService (SPEC-036)', () => {
  it('returns the provider-aware catalog with live Gemini slugs and availability', async () => {
    const { service } = build();

    const catalog = await service.catalog('teacher-1');

    expect(catalog).toEqual({
      text: {
        gemini: DISCOVERED.text,
        openrouter: [OR_TEXT],
      },
      image: {
        gemini: DISCOVERED.image,
        openrouter: [OR_IMAGE, ...OPENROUTER_IMAGE_ALTERNATES],
      },
      tts: {
        gemini: {
          models: DISCOVERED.tts,
          voices: [...GEMINI_TTS_VOICES],
          languages: [...GEMINI_TTS_LANGUAGES],
        },
      },
      defaults: {
        text: { provider: 'gemini', model: DEFAULT_TEXT },
        image: { provider: 'gemini', model: DEFAULT_IMAGE },
        tts: {
          model: GEMINI_DEFAULTS.ttsModel,
          voice: GEMINI_DEFAULTS.ttsVoice,
          language: GEMINI_DEFAULTS.ttsLanguage,
        },
      },
      providers: {
        gemini: { availability: 'ready' },
        openrouter: { availability: 'flag_disabled' },
      },
    });
  });

  it('reports missing_key and empty Gemini lists when there is no Gemini key', async () => {
    const { service, discover } = build({
      secret: jest.fn().mockResolvedValue(undefined),
    });

    const catalog = await service.catalog('teacher-1');

    expect(catalog.providers.gemini.availability).toBe('missing_key');
    expect(catalog.text.gemini).toEqual([]);
    expect(catalog.image.gemini).toEqual([]);
    expect(catalog.tts.gemini.models).toEqual([]);
    expect(discover).not.toHaveBeenCalled();
  });

  it('reports unreadable_key when the stored Gemini key cannot be read', async () => {
    const { service } = build({
      secret: jest.fn().mockRejectedValue(new Error('decryption failed')),
    });

    const catalog = await service.catalog('teacher-1');

    expect(catalog.providers.gemini.availability).toBe('unreadable_key');
    expect(catalog.text.gemini).toEqual([]);
  });

  it('reports list_failed with empty Gemini lists when discovery fails with no cache', async () => {
    const { service } = build({
      discover: jest.fn().mockResolvedValue({
        text: [],
        image: [],
        tts: [],
        failed: true,
      }),
    });

    const catalog = await service.catalog('teacher-1');

    expect(catalog.providers.gemini.availability).toBe('list_failed');
    expect(catalog.text.gemini).toEqual([]);
    expect(catalog.image.gemini).toEqual([]);
    expect(catalog.tts.gemini.models).toEqual([]);
  });

  it('reports OpenRouter availability from the flag and secret state', async () => {
    const flagOff = build({
      secret: jest.fn().mockResolvedValue(undefined),
    });
    expect(
      (await flagOff.service.catalog('teacher-1')).providers.openrouter,
    ).toEqual({ availability: 'flag_disabled' });

    const ready = build({
      config: { OPENROUTER_ENABLED: 'true' },
    });
    const readyCatalog = await ready.service.catalog('teacher-1');
    expect(readyCatalog.providers.openrouter).toEqual({
      availability: 'ready',
    });
    expect(readyCatalog.defaults.text).toEqual({
      provider: 'openrouter',
      model: OR_TEXT,
    });
    expect(readyCatalog.defaults.image).toEqual({
      provider: 'openrouter',
      model: OR_IMAGE,
    });

    const missing = build({
      config: { OPENROUTER_ENABLED: 'true' },
      secret: jest
        .fn()
        .mockImplementation((name: string) =>
          name === 'OPENROUTER_API_KEY'
            ? Promise.resolve(undefined)
            : Promise.resolve('gemini-key'),
        ),
    });
    expect(
      (await missing.service.catalog('teacher-1')).providers.openrouter,
    ).toEqual({ availability: 'missing_key' });
  });

  it('persists provider, model and TTS fields partially and per owner', async () => {
    const { service } = build();

    const saved = await service.savePreference('teacher-1', {
      textProvider: 'gemini',
      textModel: 'gemini-live-only',
      imageProvider: 'gemini',
      imageModel: DEFAULT_IMAGE,
      ttsModel: GEMINI_DEFAULTS.ttsModel,
      ttsVoice: 'Kore',
      ttsLanguage: 'es-419',
    });

    expect(saved).toEqual({
      textProvider: 'gemini',
      textModel: 'gemini-live-only',
      imageProvider: 'gemini',
      imageModel: DEFAULT_IMAGE,
      ttsModel: GEMINI_DEFAULTS.ttsModel,
      ttsVoice: 'Kore',
      ttsLanguage: 'es-419',
    });

    const partial = await service.savePreference('teacher-1', {
      ttsVoice: 'Kore',
    });
    expect(partial.textModel).toBe('gemini-live-only');
    expect(partial.ttsModel).toBe(GEMINI_DEFAULTS.ttsModel);

    await expect(service.getPreference('teacher-2')).resolves.toEqual({
      textProvider: 'gemini',
      textModel: DEFAULT_TEXT,
      imageProvider: 'gemini',
      imageModel: DEFAULT_IMAGE,
      ttsModel: GEMINI_DEFAULTS.ttsModel,
      ttsVoice: GEMINI_DEFAULTS.ttsVoice,
      ttsLanguage: GEMINI_DEFAULTS.ttsLanguage,
    });
  });

  it('validates providers, flag gate, models and catalog availability', async () => {
    const { service, repository } = build();

    const invalidProvider = await captureError(() =>
      service.savePreference('teacher-1', {
        textProvider: 'openai',
      }),
    );
    expect(invalidProvider).toMatchObject({ code: 'INVALID_PROVIDER' });
    expect(invalidProvider?.getStatus()).toBe(422);

    const disabled = await captureError(() =>
      service.savePreference('teacher-1', {
        textProvider: 'openrouter',
        textModel: OR_TEXT,
      }),
    );
    expect(disabled).toMatchObject({ code: 'PROVIDER_DISABLED' });
    expect(disabled?.getStatus()).toBe(422);

    const unknownGemini = await captureError(() =>
      service.savePreference('teacher-1', {
        textProvider: 'gemini',
        textModel: 'not-discovered',
      }),
    );
    expect(unknownGemini).toMatchObject({ code: 'INVALID_MODEL' });
    expect(unknownGemini?.getStatus()).toBe(422);

    const unknownVoice = await captureError(() =>
      service.savePreference('teacher-1', { ttsVoice: 'Nobody' }),
    );
    expect(unknownVoice).toMatchObject({ code: 'INVALID_MODEL' });

    const unknownLanguage = await captureError(() =>
      service.savePreference('teacher-1', { ttsLanguage: 'es-AR' }),
    );
    expect(unknownLanguage).toMatchObject({ code: 'INVALID_MODEL' });

    const unknownTtsModel = await captureError(() =>
      service.savePreference('teacher-1', { ttsModel: 'not-discovered' }),
    );
    expect(unknownTtsModel).toMatchObject({ code: 'INVALID_MODEL' });

    await expect(repository.get('teacher-1')).resolves.toBeUndefined();
  });

  it('rejects a Gemini model with 503 CATALOG_UNAVAILABLE when discovery is unavailable', async () => {
    const catalogUnavailable = build({
      discover: jest.fn().mockResolvedValue({
        text: [],
        image: [],
        tts: [],
        failed: true,
      }),
    });

    const textError = await captureError(() =>
      catalogUnavailable.service.savePreference('teacher-1', {
        textModel: DEFAULT_TEXT,
      }),
    );
    expect(textError).toMatchObject({ code: 'CATALOG_UNAVAILABLE' });
    expect(textError?.getStatus()).toBe(503);

    const ttsError = await captureError(() =>
      catalogUnavailable.service.savePreference('teacher-1', {
        ttsModel: GEMINI_DEFAULTS.ttsModel,
      }),
    );
    expect(ttsError).toMatchObject({ code: 'CATALOG_UNAVAILABLE' });

    await expect(
      catalogUnavailable.repository.get('teacher-1'),
    ).resolves.toBeUndefined();
  });

  it('allows saving a provider even when its key is missing', async () => {
    const { service } = build({
      secret: jest.fn().mockResolvedValue(undefined),
      discover: jest.fn().mockResolvedValue({
        text: [],
        image: [],
        tts: [],
        failed: true,
      }),
    });

    await expect(
      service.savePreference('teacher-1', {
        textProvider: 'gemini',
        imageProvider: 'gemini',
      }),
    ).resolves.toMatchObject({
      textProvider: 'gemini',
      imageProvider: 'gemini',
    });
  });

  it('accepts a curated OpenRouter model when the flag is enabled', async () => {
    const { service } = build({ config: { OPENROUTER_ENABLED: 'true' } });

    const saved = await service.savePreference('teacher-1', {
      imageProvider: 'openrouter',
      imageModel: DESIGN_IMAGE,
    });

    expect(saved.imageProvider).toBe('openrouter');
    expect(saved.imageModel).toBe(DESIGN_IMAGE);

    const invalid = await captureError(() =>
      service.savePreference('teacher-1', {
        imageProvider: 'openrouter',
        imageModel: 'evil/model',
      }),
    );
    expect(invalid).toMatchObject({ code: 'INVALID_MODEL' });
  });

  it('resolves teacher provider+model, then provider env default, then hard default', async () => {
    const { service } = build({
      cached: jest.fn().mockResolvedValue(DISCOVERED),
    });
    await service.savePreference('teacher-1', {
      textProvider: 'gemini',
      textModel: 'gemini-live-only',
    });

    await expect(
      service.resolveModel('teacher-1', 'book', 'text'),
    ).resolves.toEqual({
      provider: 'gemini',
      model: 'gemini-live-only',
    });
    await expect(
      service.resolveModel('teacher-1', 'book', 'image'),
    ).resolves.toEqual({
      provider: 'gemini',
      model: DEFAULT_IMAGE,
    });
    await expect(
      service.resolveModel(undefined, 'book', 'text'),
    ).resolves.toEqual({
      provider: 'gemini',
      model: DEFAULT_TEXT,
    });
  });

  it('uses the Gemini env default for the book vertical when no model is stored', async () => {
    const { service } = build({
      config: { AI_MODEL_TEXT: 'gemini-env-text' },
    });

    await expect(
      service.resolveModel('teacher-1', 'book', 'text'),
    ).resolves.toEqual({
      provider: 'gemini',
      model: 'gemini-env-text',
    });
  });

  it('uses OpenRouter env defaults per vertical when flag is on and provider is OpenRouter', async () => {
    const { service } = build({
      config: {
        OPENROUTER_ENABLED: 'true',
        OPENROUTER_DESIGN_IMAGE_MODEL: DESIGN_IMAGE,
      },
      secret: jest.fn().mockResolvedValue('openrouter-key'),
    });
    await service.savePreference('teacher-1', {
      imageProvider: 'openrouter',
      imageModel: DESIGN_IMAGE,
    });

    await expect(
      service.resolveModel('teacher-1', 'design', 'image'),
    ).resolves.toEqual({
      provider: 'openrouter',
      model: DESIGN_IMAGE,
    });

    const noPref = build({
      config: { OPENROUTER_ENABLED: 'true' },
    });
    await expect(
      noPref.service.resolveModel('teacher-2', 'book', 'text'),
    ).resolves.toEqual({ provider: 'openrouter', model: OR_TEXT });
  });

  it('keeps a legacy row working: provider = flag ? OpenRouter : Gemini', async () => {
    const flagOff = build({
      cached: jest.fn().mockResolvedValue(DISCOVERED),
    });
    await flagOff.repository.upsert('teacher-1', {
      textModel: 'gemini-live-only',
    });
    await expect(
      flagOff.service.resolveModel('teacher-1', 'book', 'text'),
    ).resolves.toEqual({
      provider: 'gemini',
      model: 'gemini-live-only',
    });

    const openRouterSlug = build({
      cached: jest.fn().mockResolvedValue(undefined),
    });
    await openRouterSlug.repository.upsert('teacher-2', {
      textModel: OR_TEXT,
    });
    await expect(
      openRouterSlug.service.resolveModel('teacher-2', 'book', 'text'),
    ).resolves.toEqual({
      provider: 'gemini',
      model: DEFAULT_TEXT,
    });
    expect(openRouterSlug.warn).toHaveBeenCalled();

    const flagOn = build({ config: { OPENROUTER_ENABLED: 'true' } });
    await flagOn.repository.upsert('teacher-3', {
      textModel: OR_TEXT,
    });
    await expect(
      flagOn.service.resolveModel('teacher-3', 'book', 'text'),
    ).resolves.toEqual({
      provider: 'openrouter',
      model: OR_TEXT,
    });

    await flagOn.repository.upsert('teacher-4', {
      textModel: DEFAULT_TEXT,
    });
    await expect(
      flagOn.service.resolveModel('teacher-4', 'book', 'text'),
    ).resolves.toEqual({
      provider: 'openrouter',
      model: OR_TEXT,
    });
    expect(flagOn.warn).toHaveBeenCalled();
  });

  it('falls back from a stored OpenRouter preference to Gemini with a warning when the flag is off', async () => {
    const { service, repository, warn } = build();
    await repository.upsert('teacher-1', {
      textProvider: 'openrouter',
      textModel: OR_TEXT,
    });

    await expect(
      service.resolveModel('teacher-1', 'book', 'text'),
    ).resolves.toEqual({ provider: 'gemini', model: DEFAULT_TEXT });
    expect(warn).toHaveBeenCalled();
  });

  it('falls back to the Gemini env default when a stored Gemini slug is missing from the cached live list', async () => {
    const cached = jest.fn().mockResolvedValue({
      text: [DEFAULT_TEXT],
      image: [DEFAULT_IMAGE],
      tts: [GEMINI_DEFAULTS.ttsModel],
    });
    const { service, repository, warn } = build({
      cached,
      config: { AI_MODEL_TEXT: 'gemini-env-text' },
    });
    await repository.upsert('teacher-1', {
      textProvider: 'gemini',
      textModel: 'retired-gemini-model',
    });

    await expect(
      service.resolveModel('teacher-1', 'book', 'text'),
    ).resolves.toEqual({
      provider: 'gemini',
      model: 'gemini-env-text',
    });
    expect(warn).toHaveBeenCalled();
  });

  it('passes a stored Gemini slug through when there is no cached list', async () => {
    const { service, repository, warn } = build({
      cached: jest.fn().mockResolvedValue(undefined),
    });
    await repository.upsert('teacher-1', {
      textProvider: 'gemini',
      textModel: 'retired-gemini-model',
    });

    await expect(
      service.resolveModel('teacher-1', 'book', 'text'),
    ).resolves.toEqual({
      provider: 'gemini',
      model: 'retired-gemini-model',
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps resolveText/resolveImage returning the resolved model slug', async () => {
    const { service } = build();
    await service.savePreference('teacher-1', {
      imageProvider: 'gemini',
      imageModel: DEFAULT_IMAGE,
    });

    await expect(service.resolveText('teacher-1', 'book')).resolves.toBe(
      DEFAULT_TEXT,
    );
    await expect(service.resolveImage('teacher-1', 'book')).resolves.toBe(
      DEFAULT_IMAGE,
    );
  });

  it('resolves TTS with teacher preference > env > default precedence', async () => {
    const fromDefault = build();
    await expect(fromDefault.service.resolveTts('teacher-1')).resolves.toEqual({
      model: GEMINI_DEFAULTS.ttsModel,
      voice: GEMINI_DEFAULTS.ttsVoice,
      language: GEMINI_DEFAULTS.ttsLanguage,
    });

    const fromEnv = build({
      config: {
        AI_MODEL_TTS: 'env-tts-model',
        AI_TTS_VOICE: 'Kore',
        AI_TTS_LANGUAGE: 'es-419',
      },
    });
    await expect(fromEnv.service.resolveTts(undefined)).resolves.toEqual({
      model: 'env-tts-model',
      voice: 'Kore',
      language: 'es-419',
    });

    const fromTeacher = build({
      config: {
        AI_MODEL_TTS: 'env-tts-model',
        AI_TTS_VOICE: 'Kore',
        AI_TTS_LANGUAGE: 'es-419',
      },
    });
    await fromTeacher.repository.upsert('teacher-1', {
      ttsModel: GEMINI_DEFAULTS.ttsModel,
      ttsVoice: 'Kore',
      ttsLanguage: 'es-419',
    });
    await expect(fromTeacher.service.resolveTts('teacher-1')).resolves.toEqual({
      model: GEMINI_DEFAULTS.ttsModel,
      voice: 'Kore',
      language: 'es-419',
    });
  });
});
