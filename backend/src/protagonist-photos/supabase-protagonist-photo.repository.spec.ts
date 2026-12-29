import type { SupabaseClient } from '@supabase/supabase-js';
import type { SupabaseService } from '../supabase/supabase.service';
import { SupabaseProtagonistPhotoRepository } from './supabase-protagonist-photo.repository';

interface MockQuery {
  [key: string]: jest.Mock;
}

function createQuery(results: {
  single?: unknown;
  maybeSingle?: unknown;
  terminal?: unknown;
} = {}): MockQuery {
  const query: MockQuery = {};
  const chain = () => query;
  for (const method of [
    'select',
    'insert',
    'update',
    'eq',
    'is',
    'lte',
    'lt',
    'gt',
    'order',
  ]) {
    query[method] = jest.fn(chain);
  }
  query.single = jest.fn(() => Promise.resolve(results.single ?? { data: null, error: null }));
  query.maybeSingle = jest.fn(() =>
    Promise.resolve(
      results.maybeSingle ?? results.single ?? { data: null, error: null },
    ),
  );
  query.then = jest.fn((resolve: (value: unknown) => unknown) =>
    Promise.resolve(results.terminal ?? { data: null, error: null }).then(
      resolve,
    ),
  );

  return query;
}

const ROW = {
  id: 'photo-1',
  user_id: 'user-1',
  profile_id: 'profile-1',
  storage_path: 'users/user-1/protagonists/photo-1',
  mime_type: 'image/jpeg',
  size_bytes: 10,
  consent_version: 'v1',
  consent_accepted_at: '2026-06-01T00:00:00.000Z',
  traits: { hairColor: 'brown' },
  sheet_path: null,
  expires_at: '2026-06-02T00:00:00.000Z',
  deleted_at: null,
  delete_reason: null,
  deletion_attempts: 0,
  created_at: '2026-06-01T00:00:00.000Z',
  updated_at: '2026-06-01T00:00:00.000Z',
};

function buildRepository(results: {
  single?: unknown;
  maybeSingle?: unknown;
  terminal?: unknown;
} = {}) {
  const query = createQuery(results);
  const from = jest.fn(() => query);
  const client = { from } as unknown as SupabaseClient;
  const supabaseService = {
    getClient: () => client,
  } as unknown as SupabaseService;

  return {
    repository: new SupabaseProtagonistPhotoRepository(supabaseService),
    from,
    query,
  };
}

describe('SupabaseProtagonistPhotoRepository (SPEC-040)', () => {
  it('inserts rows with consent, expiry and deletion defaults', async () => {
    const { repository, from, query } = buildRepository({
      single: { data: ROW, error: null },
    });
    const now = new Date('2026-06-01T00:00:00.000Z');

    const photo = await repository.create({
      id: 'photo-1',
      userId: 'user-1',
      profileId: 'profile-1',
      storagePath: 'users/user-1/protagonists/photo-1',
      mimeType: 'image/jpeg',
      sizeBytes: 10,
      consentVersion: 'v1',
      consentAcceptedAt: now,
      expiresAt: new Date('2026-06-02T00:00:00.000Z'),
      createdAt: now,
    });

    expect(from).toHaveBeenCalledWith('protagonist_photos');
    expect(query.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'photo-1',
        user_id: 'user-1',
        profile_id: 'profile-1',
        storage_path: 'users/user-1/protagonists/photo-1',
        consent_version: 'v1',
        expires_at: '2026-06-02T00:00:00.000Z',
        deletion_attempts: 0,
      }),
    );
    expect(photo).toMatchObject({
      id: 'photo-1',
      traits: { hairColor: 'brown' },
      deletionAttempts: 0,
    });
  });

  it('claims expired rows atomically with updated_at backoff', async () => {
    const { repository, query } = buildRepository({
      terminal: { data: [ROW], error: null },
    });
    const now = new Date('2026-06-02T00:00:01.000Z');

    const claimed = await repository.claimExpired(now);

    expect(query.update).toHaveBeenCalledWith({
      updated_at: now.toISOString(),
    });
    expect(query.is).toHaveBeenCalledWith('deleted_at', null);
    expect(query.lte).toHaveBeenCalledWith('expires_at', now.toISOString());
    expect(query.lt).toHaveBeenCalledWith('updated_at', now.toISOString());
    expect(query.select).toHaveBeenCalled();
    expect(claimed).toHaveLength(1);
  });

  it('marks deleted only once and persists the delete reason', async () => {
    const { repository, query } = buildRepository({
      terminal: { data: [ROW], error: null },
    });
    const now = new Date('2026-06-02T00:00:01.000Z');

    await expect(
      repository.markDeleted('photo-1', 'expired', now),
    ).resolves.toBe(true);

    expect(query.update).toHaveBeenCalledWith({
      deleted_at: now.toISOString(),
      delete_reason: 'expired',
      updated_at: now.toISOString(),
    });
    expect(query.eq).toHaveBeenCalledWith('id', 'photo-1');
    expect(query.is).toHaveBeenCalledWith('deleted_at', null);
  });

  it('saves traits only while the row is undeleted and unexpired', async () => {
    const { repository, query } = buildRepository({
      maybeSingle: { data: { ...ROW, traits: { hairColor: 'black' } }, error: null },
    });
    const now = new Date('2026-06-01T12:00:00.000Z');

    const updated = await repository.saveTraits(
      'photo-1',
      'user-1',
      { hairColor: 'black' },
      now,
    );

    expect(query.update).toHaveBeenCalledWith({
      traits: { hairColor: 'black' },
      updated_at: now.toISOString(),
    });
    expect(query.eq).toHaveBeenCalledWith('id', 'photo-1');
    expect(query.eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(query.is).toHaveBeenCalledWith('deleted_at', null);
    expect(query.gt).toHaveBeenCalledWith('expires_at', now.toISOString());
    expect(updated?.traits).toEqual({ hairColor: 'black' });
  });
});
