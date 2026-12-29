import { ConfigService } from '@nestjs/config';
import { AiErrorException } from '../common/errors/ai-error.exception';
import type { ProfilesService } from '../profiles/profiles.service';
import type { ImageGeneratorPort } from '../ai/domain/ports/image-generator.port';
import { InMemoryProtagonistPhotoRepository } from './in-memory-protagonist-photo.repository';
import type { ProtagonistPhotoStorage } from './protagonist-photo-storage.port';
import type { ProtagonistTraitsAnalyzer } from './protagonist-traits.analyzer';
import {
  ProtagonistPhotosService,
  buildCharacterSheetPrompt,
} from './protagonist-photos.service';
import type { ProtagonistPhoto } from './protagonist-photo.repository';

const USER_ID = 'user-1';
const PHOTO_ID = '223e4567-e89b-42d3-a456-426614174000';
const PROFILE_ID = '123e4567-e89b-42d3-a456-426614174000';
const PHOTO_BYTES = Buffer.from('sanitized-original-photo');
const SHEET_BYTES = Buffer.from('generated-character-sheet');
const SHEET_PATH = `users/${USER_ID}/profiles/${PROFILE_ID}/character-sheet.png`;

function buildSheetService(options: {
  enabled?: boolean;
  imageReferenceApplied?: boolean;
  existingTraits?: Record<string, unknown>;
} = {}) {
  const repository = new InMemoryProtagonistPhotoRepository();
  const download = jest.fn().mockResolvedValue(PHOTO_BYTES);
  const upload = jest.fn().mockResolvedValue(undefined);
  const remove = jest.fn().mockResolvedValue(undefined);
  const uploadSheet = jest.fn().mockResolvedValue(undefined);
  const removeSheet = jest.fn().mockResolvedValue(undefined);
  const signedUrl = jest.fn().mockResolvedValue('https://photo.example/x');
  const signedSheetUrl = jest
    .fn()
    .mockResolvedValue('https://sheet.example/x');
  const downloadSheet = jest.fn().mockResolvedValue(SHEET_BYTES);
  const storage: ProtagonistPhotoStorage = {
    upload,
    signedUrl,
    download,
    remove,
    uploadSheet,
    signedSheetUrl,
    downloadSheet,
    removeSheet,
  };
  const analyze = jest.fn().mockResolvedValue({
    hairColor: 'marrón',
    glasses: 'anteojos redondos',
    assistiveDevices: ['wheelchair'],
  });
  const analyzer = { analyze } as unknown as ProtagonistTraitsAnalyzer;
  const generate = jest.fn().mockResolvedValue({
    data: SHEET_BYTES,
    mimeType: 'image/png',
    model: 'image-model',
    referenceApplied: options.imageReferenceApplied ?? true,
  });
  const imageGenerator = { generate } as unknown as ImageGeneratorPort;
  const profiles = {
    get: jest.fn().mockResolvedValue({ id: PROFILE_ID }),
  } as unknown as ProfilesService;
  const config = new ConfigService({
    PERSONALIZED_PROTAGONIST_ENABLED: options.enabled ?? true,
  });
  const service = new ProtagonistPhotosService(
    repository,
    storage,
    config,
    profiles,
    analyzer,
    imageGenerator,
  );
  const now = new Date();
  const seed = (overrides: Partial<Parameters<typeof repository.create>[0]> = {}) =>
    repository.create({
      id: PHOTO_ID,
      userId: USER_ID,
      profileId: PROFILE_ID,
      storagePath: `users/${USER_ID}/protagonists/${PHOTO_ID}`,
      mimeType: 'image/jpeg',
      sizeBytes: PHOTO_BYTES.length,
      consentVersion: 'v1',
      consentAcceptedAt: now,
      expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
      createdAt: now,
      ...overrides,
    });

  return {
    service,
    repository,
    storageParts: {
      download,
      upload,
      remove,
      uploadSheet,
      removeSheet,
      signedUrl,
      signedSheetUrl,
      downloadSheet,
    },
    analyze,
    generate,
    seed,
  };
}

function seedWithTraits(
  repository: InMemoryProtagonistPhotoRepository,
  traits: Record<string, unknown>,
): Promise<ProtagonistPhoto | undefined> {
  return repository.saveTraits(PHOTO_ID, USER_ID, traits, new Date());
}

describe('character sheet generation (SPEC-040 S3)', () => {
  it('analyzes traits when missing, stores the stylized sheet, deletes the original and returns photo-reference', async () => {
    const {
      service,
      repository,
      storageParts,
      analyze,
      generate,
      seed,
    } = buildSheetService();
    await seed();

    const result = await service.generateCharacterSheet(USER_ID, PHOTO_ID);

    expect(result).toEqual({
      sheetPath: SHEET_PATH,
      traits: {
        hairColor: 'marrón',
        glasses: 'anteojos redondos',
        assistiveDevices: ['wheelchair'],
      },
      source: 'photo-reference',
    });
    expect(storageParts.download).toHaveBeenCalledWith(
      `users/${USER_ID}/protagonists/${PHOTO_ID}`,
    );
    expect(analyze).toHaveBeenCalledWith({
      data: PHOTO_BYTES,
      mimeType: 'image/jpeg',
      tenantId: USER_ID,
    });
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: USER_ID,
        vertical: 'book',
        referenceImages: [{ data: PHOTO_BYTES, mimeType: 'image/jpeg' }],
      }),
    );
    const imageRequest = (generate.mock.calls as unknown as Array<[{
      prompt: string;
    }]>)[0][0];
    expect(imageRequest.prompt).toContain('marrón');
    expect(imageRequest.prompt).toContain('wheelchair');
    expect(imageRequest.prompt).toMatch(/children's-book illustration/i);
    expect(imageRequest.prompt).toMatch(/neutral plain background/i);
    expect(imageRequest.prompt).toMatch(/no text/i);
    expect(imageRequest.prompt).toMatch(/NEVER photorealistic/i);
    expect(storageParts.uploadSheet).toHaveBeenCalledWith(
      SHEET_PATH,
      SHEET_BYTES,
      'image/png',
    );

    const row = await repository.findById(PHOTO_ID, USER_ID);
    expect(row?.sheetPath).toBe(SHEET_PATH);
    expect(row?.traits).toEqual({
      hairColor: 'marrón',
      glasses: 'anteojos redondos',
      assistiveDevices: ['wheelchair'],
    });
    expect(row?.deletedAt).toBeInstanceOf(Date);
    expect(row?.deleteReason).toBe('sheet_created');
    expect(storageParts.remove).toHaveBeenCalledWith(
      `users/${USER_ID}/protagonists/${PHOTO_ID}`,
    );
    // The synthetic sheet remains resolvable and listable for personalized
    // generation after the original photo object is gone.
    await expect(service.resolveActivePhoto(USER_ID, PHOTO_ID)).resolves.toMatchObject(
      { id: PHOTO_ID, sheetPath: SHEET_PATH },
    );
    const listed = await service.listProfilePhotos(USER_ID, PROFILE_ID);
    expect(listed).toEqual([
      expect.objectContaining({
        id: PHOTO_ID,
        status: 'sheet_ready',
        sheetPath: SHEET_PATH,
        photoPreviewUrl: null,
        sheetPreviewUrl: 'https://sheet.example/x',
      }),
    ]);
  });

  it('keeps existing traits and falls back to photo-traits when the provider lacks references', async () => {
    const {
      service,
      repository,
      storageParts,
      analyze,
      generate,
      seed,
    } = buildSheetService({ imageReferenceApplied: false });
    await seed();
    await seedWithTraits(repository, { hairColor: 'negro', eyeColor: 'verde' });

    const result = await service.generateCharacterSheet(USER_ID, PHOTO_ID);

    expect(result.traits).toEqual({ hairColor: 'negro', eyeColor: 'verde' });
    expect(result.source).toBe('photo-traits');
    expect(analyze).not.toHaveBeenCalled();
    expect(generate.mock.calls[0][0].prompt).toContain('negro');
    expect(storageParts.download).toHaveBeenCalledTimes(1);
  });

  it('removes the previous sheet object when regenerating', async () => {
    const { service, repository, storageParts, seed } = buildSheetService();
    await seed();
    await seedWithTraits(repository, { hairColor: 'rubio' });
    await repository.saveSheet(
      PHOTO_ID,
      USER_ID,
      `users/${USER_ID}/profiles/${PROFILE_ID}/old-sheet.png`,
      new Date(),
    );

    await service.generateCharacterSheet(USER_ID, PHOTO_ID);

    expect(storageParts.removeSheet).toHaveBeenCalledWith(
      `users/${USER_ID}/profiles/${PROFILE_ID}/old-sheet.png`,
    );
    expect(storageParts.uploadSheet).toHaveBeenCalledWith(
      SHEET_PATH,
      SHEET_BYTES,
      'image/png',
    );
  });

  it.each([
    ['expired', 'expired', 'PROTAGONIST_PHOTO_EXPIRED', 410],
    ['deleted', 'deleted', 'PROTAGONIST_PHOTO_NOT_FOUND', 404],
    ['missing', 'missing', 'PROTAGONIST_PHOTO_NOT_FOUND', 404],
  ])(
    'rejects %s photo before any provider call',
    async (_name, state, code, status) => {
      const { service, storageParts, analyze, generate, seed } =
        buildSheetService();
      if (state === 'expired') {
        await seed({
          expiresAt: new Date(Date.now() - 1_000),
        });
      } else if (state === 'deleted') {
        await seed();
        await service.deletePhoto(USER_ID, PHOTO_ID, 'user_requested');
        storageParts.download.mockClear();
      } else {
        // no row seeded
      }
      storageParts.uploadSheet.mockClear();

      const error = await service
        .generateCharacterSheet(USER_ID, PHOTO_ID)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(AiErrorException);
      expect(error).toMatchObject({ code });
      expect((error as AiErrorException).getStatus()).toBe(status);
      expect(storageParts.download).not.toHaveBeenCalled();
      expect(analyze).not.toHaveBeenCalled();
      expect(generate).not.toHaveBeenCalled();
      expect(storageParts.uploadSheet).not.toHaveBeenCalled();
    },
  );

  it('rejects when the feature flag is disabled before provider calls', async () => {
    const { service, storageParts, analyze, generate, seed } =
      buildSheetService({ enabled: false });
    await seed();

    await expect(
      service.generateCharacterSheet(USER_ID, PHOTO_ID),
    ).rejects.toMatchObject({ code: 'PROTAGONIST_FEATURE_DISABLED' });
    expect(storageParts.download).not.toHaveBeenCalled();
    expect(analyze).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });

  it('leaves the photo untouched when sheet generation fails', async () => {
    const { service, repository, storageParts, generate, seed } =
      buildSheetService();
    await seed();
    generate.mockRejectedValue(
      new AiErrorException(503, 'PROVIDER_UNAVAILABLE', 'image down'),
    );

    await expect(
      service.generateCharacterSheet(USER_ID, PHOTO_ID),
    ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });

    expect(storageParts.uploadSheet).not.toHaveBeenCalled();
    expect(storageParts.remove).not.toHaveBeenCalled();
    const row = await repository.findById(PHOTO_ID, USER_ID);
    expect(row?.deletedAt).toBeUndefined();
    expect(row?.sheetPath).toBeUndefined();
  });

  it('leaves the photo untouched when uploading the sheet fails', async () => {
    const { service, repository, storageParts, seed } = buildSheetService();
    await seed();
    storageParts.uploadSheet.mockRejectedValue(
      new AiErrorException(503, 'PROVIDER_UNAVAILABLE', 'storage down'),
    );

    await expect(
      service.generateCharacterSheet(USER_ID, PHOTO_ID),
    ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });

    expect(storageParts.remove).not.toHaveBeenCalled();
    const row = await repository.findById(PHOTO_ID, USER_ID);
    expect(row?.deletedAt).toBeUndefined();
    expect(row?.sheetPath).toBeUndefined();
  });

  it('surfaces original-photo removal failure and never marks the row deleted', async () => {
    const { service, repository, storageParts, seed } = buildSheetService();
    await seed();
    storageParts.remove.mockRejectedValue(new Error('storage down'));

    const error = await service
      .generateCharacterSheet(USER_ID, PHOTO_ID)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AiErrorException);
    expect(error).toMatchObject({ status: 503, code: 'PROVIDER_UNAVAILABLE' });
    const row = await repository.findById(PHOTO_ID, USER_ID);
    expect(row?.deletedAt).toBeUndefined();
    expect(row?.sheetPath).toBe(SHEET_PATH);
  });

  it('builds a stylized no-photorealistic prompt even without traits', () => {
    const prompt = buildCharacterSheetPrompt({});

    expect(prompt).toMatch(/children's-book illustration/i);
    expect(prompt).toMatch(/neutral plain background/i);
    expect(prompt).toMatch(/Full character/i);
    expect(prompt).toMatch(/no text/i);
    expect(prompt).toMatch(/NEVER photorealistic/i);
  });
});
