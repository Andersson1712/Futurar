import { ConfigService } from '@nestjs/config';
import { AiErrorException } from '../common/errors/ai-error.exception';
import type { ProfilesService } from '../profiles/profiles.service';
import { InMemoryProtagonistPhotoRepository } from './in-memory-protagonist-photo.repository';
import type { ProtagonistPhotoStorage } from './protagonist-photo-storage.port';
import { ProtagonistPhotosService } from './protagonist-photos.service';
import type { UploadedPhotoFile } from './protagonist-photos.controller';

function jpegSegment(marker: number, payload: Buffer): Buffer {
  const length = Buffer.alloc(2);
  length.writeUInt16BE(payload.length + 2, 0);

  return Buffer.concat([Buffer.from([0xff, marker]), length, payload]);
}

function validJpeg(): Buffer {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSegment(0xe0, Buffer.from('JFIF\0\x01\x01\0', 'binary')),
    jpegSegment(
      0xe1,
      Buffer.concat([
        Buffer.from('Exif\0\0', 'binary'),
        Buffer.from('SecretGpsCoordinates', 'ascii'),
      ]),
    ),
    jpegSegment(0xda, Buffer.from([0x12, 0x34, 0x56, 0x78])),
    Buffer.from([0xff, 0xd9]),
  ]);
}

function makeFile(
  buffer: Buffer = validJpeg(),
  overrides: Partial<UploadedPhotoFile> = {},
): UploadedPhotoFile {
  return {
    buffer,
    mimetype: 'image/jpeg',
    size: buffer.length,
    originalname: 'private-child-name.jpg',
    ...overrides,
  };
}

function makeStorage(options: { failRemove?: jest.Mock } = {}) {
  const upload = jest.fn().mockResolvedValue(undefined);
  const signedUrl = jest
    .fn()
    .mockImplementation((path: string) =>
      Promise.resolve(`https://photo.example/${path}`),
    );
  const download = jest.fn().mockResolvedValue(Buffer.from('photo'));
  const remove = jest.fn().mockResolvedValue(undefined);
  const uploadSheet = jest.fn().mockResolvedValue(undefined);
  const signedSheetUrl = jest
    .fn()
    .mockImplementation((path: string) =>
      Promise.resolve(`https://sheet.example/${path}`),
    );
  const downloadSheet = jest.fn().mockResolvedValue(Buffer.from('sheet'));
  const removeSheet = jest.fn().mockResolvedValue(undefined);
  if (options.failRemove) {
    remove.mockImplementation(options.failRemove);
  }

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

  return {
    storage,
    upload,
    signedUrl,
    download,
    remove,
    uploadSheet,
    signedSheetUrl,
    downloadSheet,
    removeSheet,
  };
}

function buildService(
  options: {
    enabled?: boolean;
    maxBytes?: number;
    retentionHours?: number;
    profileError?: unknown;
    storageOptions?: { failRemove?: jest.Mock };
  } = {},
) {
  const repository = new InMemoryProtagonistPhotoRepository();
  const storageParts = makeStorage(options.storageOptions);
  const profiles = {
    get: options.profileError
      ? jest.fn().mockRejectedValue(options.profileError)
      : jest.fn().mockResolvedValue({ id: 'profile-1', teacherId: 'user-1' }),
  } as unknown as ProfilesService;
  const config = new ConfigService({
    PERSONALIZED_PROTAGONIST_ENABLED: options.enabled ?? true,
    PROTAGONIST_PHOTO_MAX_BYTES: options.maxBytes ?? 1024,
    PROTAGONIST_PHOTO_RETENTION_HOURS: options.retentionHours ?? 24,
  });
  const service = new ProtagonistPhotosService(
    repository,
    storageParts.storage,
    config,
    profiles,
  );

  return { service, repository, profiles, ...storageParts };
}

const DTO = {
  profileId: '123e4567-e89b-42d3-a456-426614174000',
  consentVersion: 'v1',
  consentAccepted: true,
};

describe('ProtagonistPhotosService (SPEC-040)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-06-01T00:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('stores a sanitized photo under an opaque path and sets expires_at', async () => {
    const { service, repository, upload, profiles } = buildService();
    const file = makeFile();

    const result = await service.upload('user-1', file, DTO);

    expect(result).toMatchObject({
      mimeType: 'image/jpeg',
      expiresAt: '2026-06-02T00:00:00.000Z',
    });
    expect(result.photoId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(upload).toHaveBeenCalledTimes(1);
    const [path, storedBytes, mimeType] = (
      upload.mock.calls as unknown as Array<[string, Buffer, string]>
    )[0];
    expect(path).toBe(`users/user-1/protagonists/${result.photoId}`);
    expect(path).not.toContain('private-child-name');
    expect(storedBytes.includes(Buffer.from('SecretGpsCoordinates'))).toBe(
      false,
    );
    expect(storedBytes[0]).toBe(0xff);
    expect(storedBytes[1]).toBe(0xd8);
    expect(mimeType).toBe('image/jpeg');
    expect(result.sizeBytes).toBe(storedBytes.length);
    expect(profiles.get).toHaveBeenCalledWith(DTO.profileId, 'user-1');

    const stored = await repository.findById(result.photoId, 'user-1');
    expect(stored).toMatchObject({
      userId: 'user-1',
      profileId: DTO.profileId,
      consentVersion: 'v1',
      deletionAttempts: 0,
    });
  });

  it.each([
    ['flag off', { enabled: false }, DTO, makeFile(), 'PROTAGONIST_FEATURE_DISABLED', 503],
    [
      'consent not accepted',
      {},
      { ...DTO, consentAccepted: false },
      makeFile(),
      'VALIDATION_ERROR',
      422,
    ],
    [
      'blank consent version',
      {},
      { ...DTO, consentVersion: '   ' },
      makeFile(),
      'VALIDATION_ERROR',
      422,
    ],
    [
      'unsupported declared mime',
      {},
      DTO,
      makeFile(validJpeg(), { mimetype: 'image/heic' }),
      'VALIDATION_ERROR',
      415,
    ],
    [
      'mime and magic mismatch',
      {},
      DTO,
      makeFile(validJpeg(), { mimetype: 'image/png' }),
      'VALIDATION_ERROR',
      422,
    ],
    [
      'unknown magic bytes',
      {},
      DTO,
      makeFile(Buffer.from('not-an-image'), {
        mimetype: 'image/jpeg',
        size: 12,
      }),
      'VALIDATION_ERROR',
      422,
    ],
    [
      'oversized photo',
      { maxBytes: 20 },
      DTO,
      makeFile(Buffer.alloc(21, 1), { mimetype: 'image/jpeg' }),
      'VALIDATION_ERROR',
      422,
    ],
    [
      'missing file',
      {},
      DTO,
      undefined as unknown as UploadedPhotoFile,
      'VALIDATION_ERROR',
      422,
    ],
  ])(
    'rejects upload with %s without storing anything',
    async (_name, serviceOptions, dto, file, code, status) => {
      const { service, repository, upload } = buildService(serviceOptions);

      const error = await service
        .upload('user-1', file, dto)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(AiErrorException);
      expect(error).toMatchObject({ code });
      expect((error as AiErrorException).getStatus()).toBe(status);
      expect(upload).not.toHaveBeenCalled();
      await expect(repository.listByProfile('user-1', DTO.profileId)).resolves.toEqual(
        [],
      );
    },
  );

  it('rejects uploads for a profile not owned by the user', async () => {
    const { service, upload, repository, profiles } = buildService({
      profileError: new AiErrorException(404, 'NOT_FOUND', 'Profile not found'),
    });

    await expect(service.upload('user-1', makeFile(), DTO)).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );
    expect(profiles.get).toHaveBeenCalledWith(DTO.profileId, 'user-1');
    expect(upload).not.toHaveBeenCalled();
    await expect(repository.listByProfile('user-1', DTO.profileId)).resolves.toEqual(
      [],
    );
  });

  it('persists validated traits and returns metadata with signed preview URLs', async () => {
    const { service, signedUrl, signedSheetUrl } = buildService();
    const uploaded = await service.upload('user-1', makeFile(), DTO);

    const updated = await service.updateTraits('user-1', uploaded.photoId, {
      hairColor: 'brown',
      glasses: 'round',
      assistiveDevices: ['wheelchair'],
    });

    expect(updated.traits).toEqual({
      hairColor: 'brown',
      glasses: 'round',
      assistiveDevices: ['wheelchair'],
    });
    expect(updated.id).toBe(uploaded.photoId);
    expect(updated.photoId).toBe(uploaded.photoId);
    expect(updated.status).toBe('active');
    expect(updated.deletedAt).toBeNull();
    expect(updated.sheetPath).toBeNull();
    expect(updated.photoPreviewUrl).toBe(
      `https://photo.example/users/user-1/protagonists/${uploaded.photoId}`,
    );
    expect(updated.sheetPreviewUrl).toBeNull();
    expect(signedUrl).toHaveBeenCalledWith(
      `users/user-1/protagonists/${uploaded.photoId}`,
      300,
    );

    await service.saveSheet(
      'user-1',
      uploaded.photoId,
      'users/user-1/profiles/profile-1/character-sheet.png',
    );
    const detail = await service.get('user-1', uploaded.photoId);

    expect(detail.status).toBe('sheet_ready');
    expect(detail.sheetPath).toBe(
      'users/user-1/profiles/profile-1/character-sheet.png',
    );
    expect(detail.sheetPreviewUrl).toBe(
      'https://sheet.example/users/user-1/profiles/profile-1/character-sheet.png',
    );
    expect(signedSheetUrl).toHaveBeenCalledWith(
      'users/user-1/profiles/profile-1/character-sheet.png',
      300,
    );
  });

  it('lists profile photos for the UI including expired rows but not deleted ones', async () => {
    const { service, signedSheetUrl } = buildService();
    const first = await service.upload('user-1', makeFile(), DTO);
    await service.saveSheet(
      'user-1',
      first.photoId,
      'users/user-1/profiles/profile-1/character-sheet.png',
    );
    const expired = await service.upload('user-1', makeFile(), DTO);
    const deleted = await service.upload('user-1', makeFile(), DTO);
    await service.remove('user-1', deleted.photoId);

    jest.setSystemTime(new Date('2026-06-01T12:00:00.000Z'));
    const listed = await service.listProfilePhotos(
      'user-1',
      DTO.profileId,
    );
    expect(listed).toHaveLength(2);
    const ready = listed.find((item) => item.photoId === first.photoId);
    expect(ready).toMatchObject({
      id: first.photoId,
      photoId: first.photoId,
      status: 'sheet_ready',
      deletedAt: null,
      sheetPath: 'users/user-1/profiles/profile-1/character-sheet.png',
    });
    expect(ready?.photoPreviewUrl).toContain('https://photo.example/');
    expect(ready?.sheetPath).not.toBeNull();
    expect(signedSheetUrl).toHaveBeenCalledWith(
      'users/user-1/profiles/profile-1/character-sheet.png',
      300,
    );

    jest.setSystemTime(new Date('2026-06-02T00:00:00.000Z'));
    const afterExpiry = await service.listProfilePhotos(
      'user-1',
      DTO.profileId,
    );
    expect(afterExpiry).toHaveLength(2);
    const expiredItem = afterExpiry.find(
      (item) => item.photoId === expired.photoId,
    );
    expect(expiredItem).toMatchObject({
      status: 'expired',
      photoPreviewUrl: null,
      sheetPreviewUrl: null,
      sheetPath: null,
      deletedAt: null,
    });
    expect(
      afterExpiry.some((item) => item.photoId === deleted.photoId),
    ).toBe(false);
  });

  it('is fail-closed for expired photos before the sweeper runs', async () => {
    const { service, remove } = buildService();
    const uploaded = await service.upload('user-1', makeFile(), DTO);

    jest.setSystemTime(new Date('2026-06-02T00:00:00.000Z'));

    await expect(service.get('user-1', uploaded.photoId)).rejects.toMatchObject({
      status: 410,
      code: 'PROTAGONIST_PHOTO_EXPIRED',
    });
    await expect(
      service.updateTraits('user-1', uploaded.photoId, { hairColor: 'black' }),
    ).rejects.toMatchObject({ code: 'PROTAGONIST_PHOTO_EXPIRED' });
    await expect(
      service.resolveActivePhoto('user-1', uploaded.photoId),
    ).rejects.toMatchObject({ code: 'PROTAGONIST_PHOTO_EXPIRED' });
    await expect(
      service.listByProfile('user-1', DTO.profileId),
    ).resolves.toEqual([]);
    await expect(service.saveSheet('user-1', uploaded.photoId, 'sheet.png')).rejects.toMatchObject(
      { code: 'PROTAGONIST_PHOTO_EXPIRED' },
    );
    expect(remove).not.toHaveBeenCalled();
  });

  it('enforces ownership isolation and never leaks deleted photos', async () => {
    const { service } = buildService();
    const uploaded = await service.upload('user-1', makeFile(), DTO);

    await expect(
      service.get('user-2', uploaded.photoId),
    ).rejects.toMatchObject({ status: 404, code: 'PROTAGONIST_PHOTO_NOT_FOUND' });
    await expect(
      service.resolveActivePhoto('user-2', uploaded.photoId),
    ).rejects.toMatchObject({ code: 'PROTAGONIST_PHOTO_NOT_FOUND' });
    await expect(
      service.updateTraits('user-2', uploaded.photoId, { hairColor: 'x' }),
    ).rejects.toMatchObject({ code: 'PROTAGONIST_PHOTO_NOT_FOUND' });

    await expect(
      service.remove('user-2', uploaded.photoId),
    ).rejects.toMatchObject({ code: 'PROTAGONIST_PHOTO_NOT_FOUND' });
    await expect(
      service.resolveActivePhoto('user-1', uploaded.photoId),
    ).resolves.toMatchObject({ id: uploaded.photoId });

    await service.deletePhoto('user-1', uploaded.photoId);
    await expect(
      service.get('user-1', uploaded.photoId),
    ).rejects.toMatchObject({ code: 'PROTAGONIST_PHOTO_NOT_FOUND' });
  });

  it('deletes idempotently and never marks deleted when storage removal fails', async () => {
    const failRemove = jest
      .fn()
      .mockRejectedValueOnce(new Error('storage down'))
      .mockResolvedValue(undefined);
    const { service, repository, remove } = buildService({
      storageOptions: { failRemove },
    });
    const uploaded = await service.upload('user-1', makeFile(), DTO);

    const failed = await service
      .remove('user-1', uploaded.photoId)
      .catch((caught: unknown) => caught);
    expect(failed).toBeInstanceOf(AiErrorException);
    expect(failed).toMatchObject({ status: 503, code: 'PROVIDER_UNAVAILABLE' });
    expect(remove).toHaveBeenCalledTimes(1);
    const stillThere = await repository.findById(uploaded.photoId, 'user-1');
    expect(stillThere?.deletedAt).toBeUndefined();

    await service.remove('user-1', uploaded.photoId);
    const deleted = await repository.findById(uploaded.photoId, 'user-1');
    expect(deleted?.deletedAt).toBeInstanceOf(Date);
    expect(deleted?.deleteReason).toBe('user_requested');
    expect(remove).toHaveBeenCalledTimes(2);

    await expect(
      service.remove('user-1', uploaded.photoId),
    ).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it('deletes the original with sheet_created reason', async () => {
    const { service, repository } = buildService();
    const uploaded = await service.upload('user-1', makeFile(), DTO);
    await service.saveSheet('user-1', uploaded.photoId, 'sheet.png');

    await service.deletePhoto('user-1', uploaded.photoId, 'sheet_created');

    const row = await repository.findById(uploaded.photoId, 'user-1');
    expect(row?.deletedAt).toBeInstanceOf(Date);
    expect(row?.deleteReason).toBe('sheet_created');
    expect(row?.sheetPath).toBe('sheet.png');
  });

  it('removes storage objects before marking deleted', async () => {
    let resolveRemove: (() => void) | undefined;
    const removePending = new Promise<void>((resolve) => {
      resolveRemove = resolve;
    });
    const { service, repository, remove } = buildService();
    remove.mockReturnValueOnce(removePending);
    const uploaded = await service.upload('user-1', makeFile(), DTO);

    const deleting = service.remove('user-1', uploaded.photoId);
    await Promise.resolve();
    const during = await repository.findById(uploaded.photoId, 'user-1');
    expect(during?.deletedAt).toBeUndefined();

    resolveRemove?.();
    await deleting;
    const after = await repository.findById(uploaded.photoId, 'user-1');
    expect(after?.deletedAt).toBeInstanceOf(Date);
  });

  it('cascades deletion by profile for owned photos and sheets only', async () => {
    const { service, repository, remove, removeSheet } = buildService();
    const first = await service.upload('user-1', makeFile(), DTO);
    const second = await service.upload('user-1', makeFile(), DTO);
    await service.saveSheet('user-1', first.photoId, 'sheet-first.png');
    const otherProfile = await service.upload('user-1', makeFile(), {
      ...DTO,
      profileId: '223e4567-e89b-42d3-a456-426614174000',
    });
    const otherUser = await service.upload('user-2', makeFile(), {
      ...DTO,
      profileId: DTO.profileId,
    });

    await service.deleteByProfile('user-1', DTO.profileId);

    for (const id of [first.photoId, second.photoId]) {
      const row = await repository.findById(id, 'user-1');
      expect(row?.deletedAt).toBeInstanceOf(Date);
      expect(row?.deleteReason).toBe('profile_deleted');
    }
    expect(remove).toHaveBeenCalledTimes(2);
    expect(removeSheet).toHaveBeenCalledWith('sheet-first.png');

    const untouchedProfile = await repository.findById(
      otherProfile.photoId,
      'user-1',
    );
    expect(untouchedProfile?.deletedAt).toBeUndefined();
    const untouchedUser = await repository.findById(
      otherUser.photoId,
      'user-2',
    );
    expect(untouchedUser?.deletedAt).toBeUndefined();
  });
});
