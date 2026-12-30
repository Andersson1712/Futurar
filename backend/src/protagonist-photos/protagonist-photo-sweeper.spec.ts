import { ConfigService } from '@nestjs/config';
import { InMemoryProtagonistPhotoRepository } from './in-memory-protagonist-photo.repository';
import type { ProtagonistPhotoStorage } from './protagonist-photo-storage.port';
import { ProtagonistPhotoSweeper } from './protagonist-photo-sweeper';

const FILE = Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  Buffer.from([0xff, 0xda, 0x00, 0x04, 0x12, 0x34]),
  Buffer.from([0xff, 0xd9]),
]);

const DTO = {
  profileId: '123e4567-e89b-42d3-a456-426614174000',
  consentVersion: 'v1',
  consentAccepted: true,
};

function makeStorage(removeImpl?: jest.Mock) {
  const remove = removeImpl ?? jest.fn().mockResolvedValue(undefined);
  const storage: ProtagonistPhotoStorage = {
    upload: jest.fn().mockResolvedValue(undefined),
    signedUrl: jest.fn().mockResolvedValue('https://photo.example/x'),
    download: jest.fn().mockResolvedValue(FILE),
    remove,
    uploadSheet: jest.fn(),
    signedSheetUrl: jest.fn(),
    downloadSheet: jest.fn(),
    removeSheet: jest.fn().mockResolvedValue(undefined),
  };

  return { storage, remove };
}

async function seedExpired(options: { removeImpl?: jest.Mock } = {}) {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-06-01T00:00:00.000Z'));
  const repository = new InMemoryProtagonistPhotoRepository();
  const { storage, remove } = makeStorage(options.removeImpl);
  const now = new Date('2026-06-01T00:00:00.000Z');
  const base = {
    userId: 'user-1',
    profileId: DTO.profileId,
    storagePath: '',
    mimeType: 'image/jpeg',
    sizeBytes: FILE.length,
    consentVersion: 'v1',
    consentAcceptedAt: now,
    expiresAt: new Date('2026-06-02T00:00:00.000Z'),
    createdAt: now,
  };
  const first = await repository.create({
    ...base,
    id: 'photo-1',
    storagePath: 'users/user-1/protagonists/photo-1',
  });
  const second = await repository.create({
    ...base,
    id: 'photo-2',
    storagePath: 'users/user-1/protagonists/photo-2',
  });
  const config = new ConfigService({
    PERSONALIZED_PROTAGONIST_ENABLED: true,
    PROTAGONIST_PHOTO_SWEEP_INTERVAL_SECONDS: 600,
  });
  const sweeper = new ProtagonistPhotoSweeper(repository, storage, config);

  return { repository, storage, remove, sweeper, first, second, config };
}

describe('ProtagonistPhotoSweeper (SPEC-040)', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('removes expired storage objects then marks rows deleted', async () => {
    const { repository, remove, sweeper } = await seedExpired();
    const now = new Date('2026-06-02T00:00:01.000Z');

    const result = await sweeper.runSweep(now);

    expect(result).toEqual({ deleted: 2, failed: 0 });
    expect(remove).toHaveBeenCalledWith('users/user-1/protagonists/photo-1');
    expect(remove).toHaveBeenCalledWith('users/user-1/protagonists/photo-2');
    for (const id of ['photo-1', 'photo-2']) {
      const row = await repository.findById(id, 'user-1');
      expect(row?.deletedAt).toEqual(now);
      expect(row?.deleteReason).toBe('expired');
    }
  });

  it('keeps the row undeleted and increments attempts on storage failure, then retries', async () => {
    const failOnce = jest
      .fn()
      .mockRejectedValueOnce(new Error('storage down'))
      .mockRejectedValueOnce(new Error('storage down'))
      .mockResolvedValue(undefined);
    const { repository, remove, sweeper } = await seedExpired({
      removeImpl: failOnce,
    });
    const t1 = new Date('2026-06-02T00:00:01.000Z');

    const firstPass = await sweeper.runSweep(t1);

    expect(firstPass).toEqual({ deleted: 0, failed: 2 });
    const stillUndeleted = await repository.findById('photo-1', 'user-1');
    expect(stillUndeleted?.deletedAt).toBeUndefined();
    expect(stillUndeleted?.deleteReason).toBeUndefined();
    expect(stillUndeleted?.deletionAttempts).toBe(1);

    const callsAfterFailure = remove.mock.calls.length;
    await sweeper.runSweep(t1);
    expect(remove).toHaveBeenCalledTimes(callsAfterFailure);

    const t2 = new Date('2026-06-02T00:00:02.000Z');
    const secondPass = await sweeper.runSweep(t2);
    expect(secondPass).toEqual({ deleted: 2, failed: 0 });
    const cleaned = await repository.findById('photo-1', 'user-1');
    expect(cleaned?.deletedAt).toEqual(t2);
    expect(cleaned?.deleteReason).toBe('expired');
    expect(cleaned?.deletionAttempts).toBe(1);
  });

  it('claims disjoint rows across concurrent sweeps', async () => {
    const { repository, remove, sweeper } = await seedExpired();
    const now = new Date('2026-06-02T00:00:01.000Z');

    const [a, b] = await Promise.all([
      sweeper.runSweep(now),
      sweeper.runSweep(now),
    ]);

    expect(a.deleted + b.deleted).toBe(2);
    expect(a.failed + b.failed).toBe(0);
    expect(remove).toHaveBeenCalledTimes(2);
    const row1 = await repository.findById('photo-1', 'user-1');
    const row2 = await repository.findById('photo-2', 'user-1');
    expect(row1?.deletedAt).toEqual(now);
    expect(row2?.deletedAt).toEqual(now);
  });

  it('starts the unref timer only when the feature is enabled and clears it on destroy', () => {
    const fakeTimer = { unref: jest.fn() };
    const setIntervalSpy = jest
      .spyOn(global, 'setInterval')
      .mockReturnValue(fakeTimer as unknown as NodeJS.Timeout);
    const clearIntervalSpy = jest
      .spyOn(global, 'clearInterval')
      .mockImplementation(() => undefined);
    const repository = new InMemoryProtagonistPhotoRepository();
    const { storage } = makeStorage();

    const off = new ConfigService({
      PERSONALIZED_PROTAGONIST_ENABLED: false,
    });
    const offSweeper = new ProtagonistPhotoSweeper(repository, storage, off);
    offSweeper.onApplicationBootstrap();
    expect(setIntervalSpy).not.toHaveBeenCalled();

    const on = new ConfigService({
      PERSONALIZED_PROTAGONIST_ENABLED: true,
      PROTAGONIST_PHOTO_SWEEP_INTERVAL_SECONDS: 600,
    });
    const onSweeper = new ProtagonistPhotoSweeper(repository, storage, on);
    onSweeper.onApplicationBootstrap();

    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 600_000);
    expect(fakeTimer.unref).toHaveBeenCalled();
    onSweeper.onModuleDestroy();
    expect(clearIntervalSpy).toHaveBeenCalledWith(fakeTimer);

    setIntervalSpy.mockRestore();
    clearIntervalSpy.mockRestore();
  });
});
