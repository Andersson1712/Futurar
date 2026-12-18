import type { GoogleGenAI, Model } from '@google/genai';
import { fakePinoLogger } from '../../observability/fake-pino-logger';
import {
  GeminiModelCatalogService,
  GEMINI_CATALOG_TTL_MS,
} from './gemini-model-catalog.service';

function page<T>(items: T[]): AsyncIterable<T> {
  return {
    // eslint-disable-next-line @typescript-eslint/require-await
    async *[Symbol.asyncIterator]() {
      for (const item of items) yield item;
    },
  };
}

function model(name: string, supportedActions?: string[]): Model {
  return {
    name,
    ...(supportedActions ? { supportedActions } : {}),
  };
}

const DISCOVERED_MODELS: Model[] = [
  model('models/gemini-3.8-flash', ['generateContent', 'countTokens']),
  model('models/gemini-custom-text', ['generateContent']),
  model('models/gemini-3.1-pro-preview', ['generateContent']),
  model('models/gemini-3.1-flash-image', ['generateContent', 'countTokens']),
  model('models/gemini-3.8-flash-tts', ['generateContent']),
  model('models/text-embedding-004', ['embedContent']),
  model('models/gemini-embedding-001'),
  model('tunedModels/not-a-gemini-model', ['generateContent']),
];

function build(options: { list?: jest.Mock; key?: string | null } = {}) {
  const list =
    options.list ?? jest.fn().mockResolvedValue(page(DISCOVERED_MODELS));
  const client = { models: { list } } as unknown as GoogleGenAI;
  const clientProvider = {
    getClient: jest.fn().mockResolvedValue(client),
  };
  const getSecret = jest
    .fn()
    .mockResolvedValue(
      options.key === undefined ? 'gemini-key-1' : options.key,
    );
  const warnings: unknown[] = [];
  const logger = {
    ...fakePinoLogger(),
    warn: jest.fn((...args: unknown[]) => warnings.push(args)),
  };
  const service = new GeminiModelCatalogService(
    clientProvider as never,
    { get: getSecret },
    logger as never,
  );

  return { service, list, clientProvider, getSecret, logger };
}

describe('GeminiModelCatalogService (SPEC-036 D5)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('discovers every page and classifies slugs into text, image and tts', async () => {
    const list = jest
      .fn()
      .mockResolvedValue(
        page([
          model('models/gemini-3.8-flash', ['generateContent']),
          model('models/gemini-3.1-pro-preview', ['generateContent']),
          model('models/gemini-3.1-flash-image', ['generateContent']),
          model('models/gemini-3.8-flash-tts', ['generateContent']),
          model('models/text-embedding-004', ['embedContent']),
          model('models/gemini-embedding-001'),
        ]),
      );
    const { service } = build({ list });

    const catalog = await service.discover('teacher-1');

    expect(catalog.failed).toBe(false);
    expect(catalog).toMatchObject({
      text: ['gemini-3.8-flash', 'gemini-3.1-pro-preview'],
      image: ['gemini-3.1-flash-image'],
      tts: ['gemini-3.8-flash-tts'],
    });
  });

  it('offers a slug the provider lists even when it is not a default', async () => {
    const { service } = build();

    const catalog = await service.discover('teacher-1');

    expect(catalog.text).toContain('gemini-custom-text');
    expect(catalog.text).not.toContain('models/gemini-custom-text');
  });

  it('caches discovery per key hash for the TTL', async () => {
    const now = 1_000_000;
    jest.spyOn(Date, 'now').mockReturnValue(now);
    const { service, list } = build();

    await service.discover('teacher-1');
    await service.discover('teacher-1');

    expect(list).toHaveBeenCalledTimes(1);

    jest.spyOn(Date, 'now').mockReturnValue(now + GEMINI_CATALOG_TTL_MS + 1);
    await service.discover('teacher-1');

    expect(list).toHaveBeenCalledTimes(2);
  });

  it('caches separately per Gemini key hash', async () => {
    let key = 'gemini-key-1';
    const list = jest.fn().mockResolvedValue(page(DISCOVERED_MODELS));
    const { service } = build({ list });
    const getSecret = jest.fn().mockImplementation(() => Promise.resolve(key));

    // Replace the secret reader to simulate key rotation.
    (service as unknown as { secrets: unknown }).secrets = {
      get: getSecret,
    };

    await service.discover('teacher-1');
    key = 'gemini-key-2';
    await service.discover('teacher-1');

    expect(list).toHaveBeenCalledTimes(2);
  });

  it('invalidates cached entries when the Gemini credential changes', async () => {
    const { service, list } = build();

    await service.discover('teacher-1');
    service.invalidateCache();
    await service.discover('teacher-1');

    expect(list).toHaveBeenCalledTimes(2);
  });

  it('serves the previous cached list with a warning when refresh fails', async () => {
    const now = 1_000_000;
    jest.spyOn(Date, 'now').mockReturnValue(now);
    const list = jest
      .fn()
      .mockResolvedValueOnce(page(DISCOVERED_MODELS))
      .mockRejectedValueOnce({ status: 429 });
    const { service, logger } = build({ list });

    const first = await service.discover('teacher-1');
    jest.spyOn(Date, 'now').mockReturnValue(now + GEMINI_CATALOG_TTL_MS + 1);
    const second = await service.discover('teacher-1');

    expect(second.failed).toBe(false);
    expect(second.text).toEqual(first.text);
    expect(second.image).toEqual(first.image);
    expect(second.tts).toEqual(first.tts);
    expect(logger.warn).toHaveBeenCalled();
  });

  it('reports list_failed with empty lists when refresh fails with no cache', async () => {
    const list = jest.fn().mockRejectedValue({ status: 401 });
    const { service, logger } = build({ list });

    const catalog = await service.discover('teacher-1');

    expect(catalog).toEqual({
      text: [],
      image: [],
      tts: [],
      failed: true,
    });
    expect(logger.warn).toHaveBeenCalled();
  });

  it('reports list_failed when no Gemini key is available', async () => {
    const { service, list } = build({ key: null });

    const catalog = await service.discover('teacher-1');

    expect(catalog).toEqual({
      text: [],
      image: [],
      tts: [],
      failed: true,
    });
    expect(list).not.toHaveBeenCalled();
  });

  it('exposes cached slugs for resolution without refreshing', async () => {
    const { service, list } = build();

    await expect(service.getCachedModels('teacher-1')).resolves.toBeUndefined();

    await service.discover('teacher-1');
    const cached = await service.getCachedModels('teacher-1');

    expect(cached?.text).toContain('gemini-3.8-flash');
    expect(cached?.image).toEqual(['gemini-3.1-flash-image']);
    expect(cached?.tts).toEqual(['gemini-3.8-flash-tts']);
    expect(list).toHaveBeenCalledTimes(1);
  });
});
