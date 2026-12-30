import { ConfigService } from '@nestjs/config';
import { fakePinoLogger } from '../../observability/fake-pino-logger';
import type { ImageGeneratorPort } from '../domain/ports/image-generator.port';
import type {
  BookRepository,
  SaveBookInput,
  StoredBook,
} from '../../books/book.repository';
import type { BookStorage } from '../../books/book-storage.port';
import type { GeneratedBookDto } from '../dto/generated-book.dto';
import {
  BookPersistenceService,
  buildImagePath,
} from './book-persistence.service';

const BOOK: GeneratedBookDto = {
  title: 'La aventura del dragón',
  dedication: 'Para Ana',
  totalPages: 2,
  pages: [
    { pageNumber: 1, content: 'Había una vez', imagePrompt: 'a dragon' },
    { pageNumber: 2, content: 'Y fueron felices' },
  ],
};

const STORY_CONFIG = {
  protagonist: 'Un dragón curioso',
  scenery: 'Un bosque mágico',
  mission: 'Encontrar la estrella perdida',
  style: 'Acuarela',
  storySize: 'small' as const,
  audience: 'child' as const,
};

function buildService(
  options: {
    imagesEnabled?: boolean;
    imageFails?: boolean;
    imageCostUsd?: number;
    saveFails?: boolean;
  } = {},
) {
  const save = jest
    .fn()
    .mockImplementation((input: SaveBookInput): Promise<StoredBook> => {
      if (options.saveFails) {
        return Promise.reject(new Error('db save failed'));
      }

      const now = new Date('2026-01-01T00:00:00.000Z');

      return Promise.resolve({
        id: 'book-1',
        userId: input.userId,
        profileId: input.profileId,
        title: input.snapshot.title,
        pageCount: input.snapshot.pages.length,
        currentVersion: 1,
        createdAt: now,
        updatedAt: now,
        dedication: input.dedication,
        version: {
          version: 1,
          title: input.snapshot.title,
          dedication: input.snapshot.dedication,
          config: input.snapshot.config,
          pages: input.snapshot.pages,
          audit: input.audit,
          createdAt: now,
        },
      });
    });
  const books = { save } as unknown as BookRepository;
  const upload = jest.fn().mockResolvedValue(undefined);
  const remove = jest.fn().mockResolvedValue(undefined);
  const signedUrl = jest
    .fn()
    .mockImplementation((path: string) =>
      Promise.resolve(`https://signed.example/${path}`),
    );
  const storage = { upload, remove, signedUrl } as unknown as BookStorage;
  const generate = options.imageFails
    ? jest.fn().mockRejectedValue(new Error('image provider down'))
    : jest.fn().mockResolvedValue({
        data: Buffer.from('image'),
        mimeType: 'image/png',
        model: 'image-model',
        ...(options.imageCostUsd !== undefined
          ? { usage: { costUsd: options.imageCostUsd } }
          : {}),
      });
  const imageGenerator = { generate } as unknown as ImageGeneratorPort;
  const configService = new ConfigService(
    options.imagesEnabled
      ? {
          BOOK_IMAGES_ENABLED: true,
          BOOK_IMAGE_SIGNED_URL_TTL_SECONDS: 120,
        }
      : {},
  );
  const service = new BookPersistenceService(
    books,
    storage,
    imageGenerator,
    configService,
    fakePinoLogger(),
  );

  return { service, save, upload, remove, signedUrl, generate };
}

function firstSaveInput(save: jest.Mock): SaveBookInput {
  const calls = save.mock.calls as unknown as Array<[SaveBookInput]>;

  return calls[0][0];
}

describe('BookPersistenceService', () => {
  it('persists the book without images when disabled', async () => {
    const { service, save, generate, upload, signedUrl } = buildService();

    const book = await service.persist({
      userId: 'user-1',
      profileId: 'student-1',
      book: BOOK,
      model: 'gemini-test',
      promptVersion: 'book/v1',
      storyConfig: STORY_CONFIG,
      generationJobId: 'job-1',
    });

    expect(generate).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
    expect(signedUrl).not.toHaveBeenCalled();

    const input = firstSaveInput(save);
    expect(input.snapshot.pages[0].imagePath).toBeUndefined();
    expect(input.profileId).toBe('student-1');
    expect(input.snapshot.config).toEqual(STORY_CONFIG);
    expect(input.audit).toMatchObject({
      promptVersion: 'book/v1',
      model: 'gemini-test',
      imageCount: 0,
      generationJobId: 'job-1',
      createdBy: 'user-1',
    });
    expect(book).toMatchObject({ id: 'book-1', version: 1, totalPages: 2 });
    expect(book.pages[0].imageUrl).toBeUndefined();
  });

  it('generates, uploads and signs page images when enabled', async () => {
    const { service, save, upload, signedUrl, generate } = buildService({
      imagesEnabled: true,
    });

    const book = await service.persist({
      userId: 'user-1',
      profileId: 'student-1',
      book: BOOK,
      model: 'gemini-test',
      promptVersion: 'book/v1',
      usage: { inputTokens: 10, outputTokens: 20 },
      storyConfig: STORY_CONFIG,
      generationJobId: 'job-1',
    });

    const path = buildImagePath('user-1', 'job-1', 1);

    expect(generate).toHaveBeenCalledWith({
      prompt: 'a dragon',
      aspectRatio: '4:3',
      imageSize: '2K',
      tenantId: 'user-1',
      vertical: 'book',
    });
    expect(upload).toHaveBeenCalledWith(path, expect.any(Buffer), 'image/png');
    expect(firstSaveInput(save).audit.imageCount).toBe(1);
    expect(firstSaveInput(save).audit.inputTokens).toBe(10);
    expect(book.pages[0].imageUrl).toBe(`https://signed.example/${path}`);
    expect(book.pages[1].imageUrl).toBeUndefined();
    expect(signedUrl).toHaveBeenCalledWith(path, 120);
  });

  it('never fails the book when image generation fails', async () => {
    const { service, save, upload, generate } = buildService({
      imagesEnabled: true,
      imageFails: true,
    });

    const book = await service.persist({
      userId: 'user-1',
      profileId: 'student-1',
      book: BOOK,
      model: 'gemini-test',
      promptVersion: 'book/v1',
      storyConfig: STORY_CONFIG,
      generationJobId: 'job-1',
    });

    expect(generate).toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
    expect(firstSaveInput(save).audit.imageCount).toBe(0);
    expect(book.pages[0].imageUrl).toBeUndefined();
    expect(book.id).toBe('book-1');
  });

  it('skips pages without an image prompt even when images are enabled', async () => {
    const { service, generate } = buildService({ imagesEnabled: true });

    await service.persist({
      userId: 'user-1',
      profileId: 'student-1',
      book: {
        ...BOOK,
        pages: [{ pageNumber: 1, content: 'Sin prompt' }],
      },
      model: 'gemini-test',
      promptVersion: 'book/v1',
      storyConfig: STORY_CONFIG,
      generationJobId: 'job-1',
    });

    expect(generate).not.toHaveBeenCalled();
  });

  it('stores the authoritative user dedication instead of model-invented text (SPEC-038 S6)', async () => {
    const { service, save } = buildService();
    const result = await service.persistWithUsage({
      userId: 'user-1',
      profileId: 'student-1',
      book: { ...BOOK, dedication: 'Texto inventado por el modelo' },
      dedication: { to: 'Abuela', reason: 'su cumpleaños', position: 'start' },
      model: 'gemini-test',
      promptVersion: 'book/v2',
      storyConfig: STORY_CONFIG,
      generationJobId: 'job-1',
    });

    const input = firstSaveInput(save);
    expect(input.snapshot.dedication).toBe('Para Abuela: su cumpleaños');
    expect(input.dedication).toEqual({
      to: 'Abuela',
      reason: 'su cumpleaños',
      position: 'start',
    });
    expect(result.book.dedication).toBe('Para Abuela: su cumpleaños');
    expect(result.book.dedicationTo).toBe('Abuela');
    expect(result.book.dedicationReason).toBe('su cumpleaños');
    expect(result.book.dedicationPosition).toBe('start');
  });

  it('omits the dedication when the user did not provide one', async () => {
    const { service, save } = buildService();

    const result = await service.persistWithUsage({
      userId: 'user-1',
      profileId: 'student-1',
      book: { ...BOOK, dedication: 'Texto inventado por el modelo' },
      model: 'gemini-test',
      promptVersion: 'book/v2',
      storyConfig: STORY_CONFIG,
      generationJobId: 'job-1',
    });

    expect(firstSaveInput(save).snapshot.dedication).toBeUndefined();
    expect(result.book.dedication).toBeUndefined();
    expect(result.book.dedicationTo).toBeUndefined();
  });

  it('records explicit null cost when no provider reports a monetary amount (SPEC-038 S11)', async () => {
    const { service, save } = buildService();

    const result = await service.persistWithUsage({
      userId: 'user-1',
      profileId: 'student-1',
      book: BOOK,
      model: 'gemini-test',
      promptVersion: 'book/v2',
      usage: { inputTokens: 10, outputTokens: 20 },
      storyConfig: STORY_CONFIG,
      generationJobId: 'job-1',
    });

    const input = firstSaveInput(save);
    expect(input.audit.costUsd).toBeNull();
    expect(input.audit.inputTokens).toBe(10);
    expect(input.audit.outputTokens).toBe(20);
    expect(result.usage).toEqual({
      inputTokens: 10,
      outputTokens: 20,
      costUsd: null,
    });
  });

  it('aggregates text and image provider costs on the version audit (SPEC-038 S11)', async () => {
    const { service, save } = buildService({
      imagesEnabled: true,
      imageCostUsd: 0.001,
    });

    const result = await service.persistWithUsage({
      userId: 'user-1',
      profileId: 'student-1',
      book: BOOK,
      model: 'google/gemini-3.8-flash',
      promptVersion: 'book/v2',
      usage: { inputTokens: 10, outputTokens: 20, costUsd: 0.0042 },
      storyConfig: STORY_CONFIG,
      generationJobId: 'job-1',
    });

    expect(firstSaveInput(save).audit.costUsd).toBeCloseTo(0.0052, 6);
    expect(result.usage.costUsd).toBeCloseTo(0.0052, 6);
  });

  it('cleans up uploaded images best-effort when the DB save fails (SPEC-038 S9)', async () => {
    const { service, upload, remove, save } = buildService({
      imagesEnabled: true,
      saveFails: true,
    });

    await expect(
      service.persistWithUsage({
        userId: 'user-1',
        profileId: 'student-1',
        book: BOOK,
        model: 'gemini-test',
        promptVersion: 'book/v2',
        storyConfig: STORY_CONFIG,
        generationJobId: 'job-1',
      }),
    ).rejects.toThrow('db save failed');

    const uploadedPaths = upload.mock.calls.map(
      (call: unknown[]) => call[0] as string,
    );
    expect(uploadedPaths).toHaveLength(1);
    expect(remove).toHaveBeenCalledWith(uploadedPaths);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('passes the character sheet reference to every page and persists photo-sheet metadata without bytes (SPEC-040)', async () => {
    const { service, save, generate, upload } = buildService({
      imagesEnabled: true,
    });
    generate.mockResolvedValue({
      data: Buffer.from('page-image'),
      mimeType: 'image/png',
      model: 'image-model',
      referenceApplied: true,
    });
    const sheetBytes = Buffer.from('sheet-reference-bytes');
    const traits = {
      hairColor: 'marrón',
      assistiveDevices: ['wheelchair'],
    };
    const config = {
      ...STORY_CONFIG,
      protagonist: {
        photoId: '223e4567-e89b-42d3-a456-426614174000',
        traits,
        sheetPath: 'users/user-1/profiles/student-1/character-sheet.png',
        characterBible: 'Niño de pelo marrón con silla de ruedas.',
        source: 'photo-traits' as const,
      },
      protagonistName: 'Un dragón curioso',
    };

    const result = await service.persistWithUsage({
      userId: 'user-1',
      profileId: 'student-1',
      book: {
        ...BOOK,
        characterBible: 'Niño de pelo marrón con silla de ruedas.',
        pages: [
          ...BOOK.pages,
          {
            pageNumber: 2,
            content: 'Y fueron felices',
            imagePrompt: 'another page',
          },
        ],
      },
      model: 'gemini-test',
      promptVersion: 'book/v3',
      storyConfig: config,
      generationJobId: 'job-1',
      protagonistReferenceImage: {
        data: sheetBytes,
        mimeType: 'image/png',
      },
    });

    expect(generate).toHaveBeenCalledTimes(2);
    for (const [request] of generate.mock.calls as unknown as Array<[{
      referenceImages?: Array<{ data: Buffer; mimeType: string }>;
      prompt: string;
    }]>) {
      expect(request.referenceImages).toEqual([
        { data: sheetBytes, mimeType: 'image/png' },
      ]);
    }
    expect(upload).toHaveBeenCalledTimes(2);

    const saved = firstSaveInput(save);
    const protagonist = saved.snapshot.config?.protagonist;
    expect(protagonist).toEqual({
      photoId: '223e4567-e89b-42d3-a456-426614174000',
      traits,
      sheetPath: 'users/user-1/profiles/student-1/character-sheet.png',
      characterBible: 'Niño de pelo marrón con silla de ruedas.',
      source: 'photo-sheet',
    });
    expect(saved.snapshot.config?.protagonistName).toBe('Un dragón curioso');
    const serialized = JSON.stringify(saved);
    expect(serialized).not.toContain(sheetBytes.toString('base64'));
    expect(serialized).not.toContain(sheetBytes.toString());
    expect(result.book.protagonist).toBe('Un dragón curioso');
    expect(result.book.characterBible).toBe(
      'Niño de pelo marrón con silla de ruedas.',
    );
  });

  it('falls back to photo-traits when the provider does not apply the reference (SPEC-040)', async () => {
    const { service, save, generate } = buildService({ imagesEnabled: true });
    generate.mockResolvedValue({
      data: Buffer.from('page-image'),
      mimeType: 'image/png',
      model: 'image-model',
      referenceApplied: false,
    });
    const config = {
      ...STORY_CONFIG,
      protagonist: {
        photoId: '223e4567-e89b-42d3-a456-426614174000',
        traits: { hairColor: 'rubio' },
        sheetPath: 'users/user-1/profiles/student-1/character-sheet.png',
        characterBible: 'Niño rubio.',
        source: 'photo-traits' as const,
      },
      protagonistName: 'Un dragón curioso',
    };

    await service.persist({
      userId: 'user-1',
      profileId: 'student-1',
      book: BOOK,
      model: 'openrouter-model',
      promptVersion: 'book/v3',
      storyConfig: config,
      generationJobId: 'job-1',
      protagonistReferenceImage: { data: Buffer.from('sheet'), mimeType: 'image/png' },
    });

    expect(generate).toHaveBeenCalled();
    expect(firstSaveInput(save).snapshot.config?.protagonist).toEqual({
      photoId: '223e4567-e89b-42d3-a456-426614174000',
      traits: { hairColor: 'rubio' },
      sheetPath: 'users/user-1/profiles/student-1/character-sheet.png',
      characterBible: 'Niño rubio.',
      source: 'photo-traits',
    });
  });

  it('still surfaces the DB failure when image cleanup also fails', async () => {
    const { service, remove } = buildService({
      imagesEnabled: true,
      saveFails: true,
    });
    remove.mockRejectedValue(new Error('storage down'));

    await expect(
      service.persistWithUsage({
        userId: 'user-1',
        profileId: 'student-1',
        book: BOOK,
        model: 'gemini-test',
        promptVersion: 'book/v2',
        storyConfig: STORY_CONFIG,
        generationJobId: 'job-1',
      }),
    ).rejects.toThrow('db save failed');
  });
});
