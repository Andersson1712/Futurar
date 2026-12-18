import { AiProviderError } from '../ai/ai.errors';
import { AiErrorException } from '../common/errors/ai-error.exception';
import type { BooksService } from './books.service';
import { BooksNarrationService, wrapPcmAsWav } from './books-narration.service';

const SAMPLE_PCM = Buffer.from([0x01, 0x02, 0x03, 0x04, 0x05, 0x06]);

function buildBook() {
  return {
    id: 'book-1',
    title: 'La aventura',
    totalPages: 2,
    pages: [
      { pageNumber: 1, content: 'Había una vez' },
      { pageNumber: 2, content: 'Y fueron felices' },
    ],
  };
}

function build(
  options: {
    get?: jest.Mock;
    synthesize?: jest.Mock;
    resolveTts?: jest.Mock;
  } = {},
) {
  const get = options.get ?? jest.fn().mockResolvedValue(buildBook());
  const synthesize =
    options.synthesize ??
    jest.fn().mockResolvedValue({
      audio: SAMPLE_PCM,
      mimeType: 'audio/L16; rate=24000',
      model: 'gemini-3.8-flash-tts',
    });
  const resolveTts =
    options.resolveTts ??
    jest.fn().mockResolvedValue({
      model: 'gemini-3.8-flash-tts',
      voice: 'Kore',
      language: 'es-419',
    });
  const service = new BooksNarrationService(
    { get } as unknown as BooksService,
    { synthesize },
    { resolveTts } as never,
  );

  return { service, get, synthesize, resolveTts };
}

describe('BooksNarrationService (SPEC-036 D9)', () => {
  it('synthesizes the requested page owned by the teacher and wraps L16 PCM in WAV', async () => {
    const { service, get, synthesize, resolveTts } = build();

    const result = await service.narrate('book-1', 'teacher-1', 1);

    expect(get).toHaveBeenCalledWith('book-1', 'teacher-1');
    expect(synthesize).toHaveBeenCalledWith({
      text: 'Había una vez',
      tenantId: 'teacher-1',
    });
    expect(resolveTts).toHaveBeenCalledWith('teacher-1');
    expect(result).toMatchObject({
      page: 1,
      totalPages: 2,
      mimeType: 'audio/wav',
      model: 'gemini-3.8-flash-tts',
      voice: 'Kore',
      language: 'es-419',
    });
    const wav = Buffer.from(result.audioBase64, 'base64');
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE');
    expect(wav.subarray(12, 16).toString('ascii')).toBe('fmt ');
    expect(wav.readUInt32LE(24)).toBe(24000);
    expect(wav.subarray(36, 40).toString('ascii')).toBe('data');
    expect(wav.readUInt32LE(40)).toBe(SAMPLE_PCM.length);
    expect(wav.subarray(44).equals(SAMPLE_PCM)).toBe(true);
    expect(wav.readUInt32LE(4)).toBe(36 + SAMPLE_PCM.length);
  });

  it('passes through mime types that are already playable', async () => {
    const bytes = Buffer.from('mp3-bytes');
    const { service } = build({
      synthesize: jest.fn().mockResolvedValue({
        audio: bytes,
        mimeType: 'audio/mpeg',
        model: 'gemini-3.8-flash-tts',
      }),
    });

    const result = await service.narrate('book-1', 'teacher-1', 2);

    expect(result.mimeType).toBe('audio/mpeg');
    expect(Buffer.from(result.audioBase64, 'base64').equals(bytes)).toBe(true);
  });

  it('maps an unowned or missing book to 404 BOOK_NOT_FOUND', async () => {
    const { service, synthesize } = build({
      get: jest
        .fn()
        .mockRejectedValue(
          new AiErrorException(404, 'NOT_FOUND', 'Book not found'),
        ),
    });

    await expect(
      service.narrate('missing', 'teacher-1', 1),
    ).rejects.toMatchObject({
      code: 'BOOK_NOT_FOUND',
    });
    expect(synthesize).not.toHaveBeenCalled();
  });

  it.each([0, -1, 3, 99])(
    'rejects out-of-range page %s with 422 INVALID_PAGE',
    async (page) => {
      const { service, synthesize } = build();

      const error = await service
        .narrate('book-1', 'teacher-1', page)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(AiErrorException);
      expect((error as AiErrorException).getStatus()).toBe(422);
      expect((error as AiErrorException).code).toBe('INVALID_PAGE');
      expect(synthesize).not.toHaveBeenCalled();
    },
  );

  it('fails loudly when the provider key is missing', async () => {
    const { service } = build({
      synthesize: jest
        .fn()
        .mockRejectedValue(
          new AiProviderError('PROVIDER_UNAVAILABLE', 'missing key'),
        ),
    });

    await expect(
      service.narrate('book-1', 'teacher-1', 1),
    ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
  });

  it('maps raw provider failures through toProviderError', async () => {
    const { service } = build({
      synthesize: jest.fn().mockRejectedValue({ status: 429 }),
    });

    await expect(
      service.narrate('book-1', 'teacher-1', 1),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });
});

describe('wrapPcmAsWav', () => {
  it('parses rate and channel parameters from the L16 mime type', () => {
    const pcm = Buffer.alloc(4);
    const wav = wrapPcmAsWav(pcm, 'audio/L16; rate=16000; channels=1');

    expect(wav.mimeType).toBe('audio/wav');
    expect(wav.audio.readUInt32LE(24)).toBe(16000);
    expect(wav.audio.readUInt16LE(22)).toBe(1);
  });
});
