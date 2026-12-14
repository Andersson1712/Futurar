import { InMemoryPresentationRepository } from './in-memory-presentation.repository';
import type { SavePresentationInput } from './presentation.repository';

function input(
  overrides: Partial<SavePresentationInput> = {},
): SavePresentationInput {
  return {
    userId: 'teacher-1',
    snapshot: {
      title: 'Volcanes',
      purpose: 'school',
      topic: 'Los volcanes',
      audience: 'child',
      slideCount: 3,
      style: 'Simple',
      slides: [
        { slideNumber: 1, title: 'Portada', bullets: ['Volcanes'] },
        { slideNumber: 2, title: 'Como son', bullets: ['Conos y lava'] },
        { slideNumber: 3, title: 'Cierre', bullets: ['Gracias'] },
      ],
    },
    audit: {
      promptVersion: 'presentation/v1',
      model: 'gemini-3.8-flash',
      generationJobId: 'job-1',
      createdBy: 'teacher-1',
    },
    ...overrides,
  };
}

describe('InMemoryPresentationRepository', () => {
  it('stores a presentation with its first version', async () => {
    const repository = new InMemoryPresentationRepository();
    const stored = await repository.save(input());

    expect(stored.currentVersion).toBe(1);
    expect(stored.version.slides).toHaveLength(3);
    expect(stored.isFavorite).toBe(false);
  });

  it('is idempotent by generation job id', async () => {
    const repository = new InMemoryPresentationRepository();
    const first = await repository.save(input());
    const second = await repository.save(input());

    expect(second.id).toBe(first.id);
    expect(await repository.listByUser('teacher-1')).toHaveLength(1);
  });

  it('hides another teacher presentation', async () => {
    const repository = new InMemoryPresentationRepository();
    const stored = await repository.save(input());

    expect(await repository.findById(stored.id, 'teacher-2')).toBeUndefined();
    expect(await repository.findById(stored.id, 'teacher-1')).toBeDefined();
  });

  it('lists only the requested profile and excludes soft-deleted rows', async () => {
    const repository = new InMemoryPresentationRepository();
    const withProfile = await repository.save(
      input({
        profileId: 'profile-1',
        audit: {
          promptVersion: 'presentation/v1',
          model: 'gemini-3.8-flash',
          generationJobId: 'job-1',
          createdBy: 'teacher-1',
        },
      }),
    );
    await repository.save(
      input({
        profileId: 'profile-2',
        audit: {
          promptVersion: 'presentation/v1',
          model: 'gemini-3.8-flash',
          generationJobId: 'job-2',
          createdBy: 'teacher-1',
        },
      }),
    );

    expect(await repository.listByUser('teacher-1', 'profile-1')).toHaveLength(
      1,
    );

    await repository.softDelete(withProfile.id, 'teacher-1');

    expect(await repository.listByUser('teacher-1', 'profile-1')).toHaveLength(
      0,
    );
    expect(
      await repository.findById(withProfile.id, 'teacher-1'),
    ).toBeUndefined();
  });

  it('refuses to soft-delete somebody else presentation', async () => {
    const repository = new InMemoryPresentationRepository();
    const stored = await repository.save(input());

    expect(await repository.softDelete(stored.id, 'teacher-2')).toBe(false);
    expect(await repository.findById(stored.id, 'teacher-1')).toBeDefined();
  });
});
