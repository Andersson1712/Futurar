import { AiErrorException } from '../../common/errors/ai-error.exception';
import type { JobQueue } from '../../jobs/job-queue.port';
import type { JobRecord, JobRepository } from '../../jobs/job.repository';
import { BookGenerationService } from './book-generation.service';
import { BookOutputValidator } from './book-output.validator';
import type { BookGenerationCommand } from './book-generation.use-case';
import type { ProfileSettingsProvider } from '../../profiles/profile-settings.provider';
import type { ProtagonistPhotosService } from '../../protagonist-photos/protagonist-photos.service';

const COMMAND: BookGenerationCommand = {
  protagonist: 'Un dragón curioso',
  scenery: 'Un bosque mágico',
  mission: 'Encontrar la estrella perdida',
  style: 'Acuarela',
  storySize: 'small',
  userId: 'user-1',
};

function buildJob(overrides: Partial<JobRecord> = {}): JobRecord {
  return {
    id: 'job-1',
    userId: 'user-1',
    status: 'queued',
    request: COMMAND,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function buildService(
  options: {
    current?: JobRecord;
    found?: JobRecord;
    defaults?: { storySize?: 'small' | 'medium' | 'large'; audience?: 'child' | 'teen' | 'adult' };
    resolveActivePhoto?: jest.Mock;
  } = {},
) {
  const create = jest.fn().mockResolvedValue(buildJob());
  const findById = jest
    .fn()
    .mockResolvedValue(options.current ?? buildJob({ status: 'completed' }));
  const find = jest.fn().mockResolvedValue(options.found ?? buildJob());
  const enqueue = jest.fn().mockResolvedValue(undefined);
  const jobs = { create, findById, find } as unknown as JobRepository;
  const queue = { enqueue } as unknown as JobQueue;
  const getBookDefaults = jest.fn().mockResolvedValue(options.defaults ?? {});
  const profileSettings = {
    getBookDefaults,
  } as unknown as ProfileSettingsProvider;
  const resolveActivePhoto = options.resolveActivePhoto;
  const protagonistPhotos = resolveActivePhoto
    ? ({ resolveActivePhoto } as unknown as ProtagonistPhotosService)
    : undefined;
  const service = new BookGenerationService(
    new BookOutputValidator(),
    jobs,
    queue,
    profileSettings,
    protagonistPhotos,
  );

  return {
    service,
    create,
    findById,
    find,
    enqueue,
    getBookDefaults,
    resolveActivePhoto,
  };
}

describe('BookGenerationService', () => {
  it('creates the job, enqueues it and returns the current status', async () => {
    const { service, create, enqueue } = buildService();

    const response = await service.requestGeneration(COMMAND);

    expect(create).toHaveBeenCalledWith({
      userId: 'user-1',
      request: COMMAND,
    });
    expect(enqueue).toHaveBeenCalledWith('job-1', undefined);
    expect(response).toEqual({ jobId: 'job-1', status: 'completed' });
  });

  it('propagates the correlation id to the queue (SPEC-027)', async () => {
    const { service, enqueue } = buildService();

    await service.requestGeneration({ ...COMMAND, correlationId: 'corr-1' });

    expect(enqueue).toHaveBeenCalledWith('job-1', 'corr-1');
  });

  it('returns queued status when the driver has not finished yet', async () => {
    const { service } = buildService({
      current: buildJob({ status: 'processing' }),
    });

    await expect(service.requestGeneration(COMMAND)).resolves.toEqual({
      jobId: 'job-1',
      status: 'processing',
    });
  });

  it('blocks inappropriate input before creating a job', async () => {
    const { service, create, enqueue } = buildService();

    await expect(
      service.requestGeneration({
        ...COMMAND,
        mission: 'Quiere matar al ogro',
      }),
    ).rejects.toMatchObject({ code: 'CONTENT_BLOCKED' });
    expect(create).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('uses the profile audience for input moderation when the request omits it', async () => {
    const childProfile = buildService({ defaults: { audience: 'child' } });
    await expect(
      childProfile.service.requestGeneration({
        ...COMMAND,
        profileId: 'student-1',
        audience: undefined,
        mission: 'Quiere matar al ogro',
      }),
    ).rejects.toMatchObject({ code: 'CONTENT_BLOCKED' });
    expect(childProfile.getBookDefaults).toHaveBeenCalledWith('student-1');
    expect(childProfile.create).not.toHaveBeenCalled();

    const adultProfile = buildService({ defaults: { audience: 'adult' } });
    await expect(
      adultProfile.service.requestGeneration({
        ...COMMAND,
        profileId: 'student-1',
        audience: undefined,
        mission: 'Quiere matar al ogro',
      }),
    ).resolves.toMatchObject({ jobId: 'job-1' });
    expect(adultProfile.create).toHaveBeenCalled();
  });

  it('lets an explicit request audience override the profile default', async () => {
    const { service, create } = buildService({ defaults: { audience: 'adult' } });

    await expect(
      service.requestGeneration({
        ...COMMAND,
        profileId: 'student-1',
        audience: 'child',
        mission: 'Quiere matar al ogro',
      }),
    ).rejects.toMatchObject({ code: 'CONTENT_BLOCKED' });
    expect(create).not.toHaveBeenCalled();
  });

  it('propagates queue failures', async () => {
    const { service, enqueue } = buildService();
    enqueue.mockRejectedValue(new Error('redis down'));

    await expect(service.requestGeneration(COMMAND)).rejects.toThrow(
      'redis down',
    );
  });

  it('validates the photo protagonist and persists only the opaque uuid in the job request', async () => {
    const photoId = '223e4567-e89b-42d3-a456-426614174000';
    const resolveActivePhoto = jest.fn().mockResolvedValue({
      id: photoId,
      profileId: 'student-1',
      traits: { hairColor: 'marrón' },
      sheetPath: `users/user-1/profiles/student-1/character-sheet.png`,
    });
    const { service, create, resolveActivePhoto: resolver } = buildService({
      resolveActivePhoto,
    });
    const command = {
      ...COMMAND,
      protagonistPhotoId: photoId,
      profileId: 'student-1',
    };

    await service.requestGeneration(command);

    expect(resolver).toHaveBeenCalledWith('user-1', photoId);
    expect(create).toHaveBeenCalledWith({
      userId: 'user-1',
      request: command,
    });
    const storedRequest = JSON.stringify(create.mock.calls[0][0].request);
    expect(storedRequest).toContain(photoId);
    expect(storedRequest).not.toContain('character-sheet.png');
    expect(storedRequest).not.toContain('Buffer');
  });

  it('rejects a photo protagonist without a character sheet with 422 before creating a job', async () => {
    const photoId = '223e4567-e89b-42d3-a456-426614174000';
    const resolveActivePhoto = jest.fn().mockResolvedValue({
      id: photoId,
      sheetPath: undefined,
    });
    const { service, create, enqueue } = buildService({ resolveActivePhoto });

    const error = await service
      .requestGeneration({ ...COMMAND, protagonistPhotoId: photoId })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AiErrorException);
    expect(error).toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
    expect((error as Error).message).toMatch(/character sheet/i);
    expect(create).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('propagates expired or foreign protagonist photo errors before creating a job', async () => {
    const photoId = '223e4567-e89b-42d3-a456-426614174000';
    for (const failure of [
      new AiErrorException(410, 'PROTAGONIST_PHOTO_EXPIRED', 'expired'),
      new AiErrorException(404, 'PROTAGONIST_PHOTO_NOT_FOUND', 'missing'),
    ]) {
      const build = buildService({
        resolveActivePhoto: jest.fn().mockRejectedValue(failure),
      });

      await expect(
        build.service.requestGeneration({
          ...COMMAND,
          protagonistPhotoId: photoId,
        }),
      ).rejects.toMatchObject({ code: failure.code });
      expect(build.create).not.toHaveBeenCalled();
    }
  });

  it('keeps the text-only request untouched when protagonistPhotoId is absent', async () => {
    const resolveActivePhoto = jest.fn();
    const { service, create } = buildService({ resolveActivePhoto });

    await service.requestGeneration(COMMAND);

    expect(resolveActivePhoto).not.toHaveBeenCalled();
    expect(create.mock.calls[0][0].request).toEqual(COMMAND);
  });

  it('returns the job status scoped to the user', async () => {
    const { service, find } = buildService();

    const status = await service.getJobStatus('job-1', 'user-1');

    expect(find).toHaveBeenCalledWith('job-1', 'user-1');
    expect(status).toMatchObject({ id: 'job-1', status: 'queued' });
  });

  it('rejects unknown jobs with 404', async () => {
    const { service, find } = buildService();
    find.mockResolvedValue(undefined);

    const error = await service
      .getJobStatus('missing', 'user-1')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AiErrorException);
    expect((error as AiErrorException).getStatus()).toBe(404);
  });
});
