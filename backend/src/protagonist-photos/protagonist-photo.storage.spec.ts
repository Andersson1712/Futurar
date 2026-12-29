import type { SupabaseService } from '../supabase/supabase.service';
import { DisabledProtagonistPhotoStorage } from './disabled-protagonist-photo.storage';
import { SupabaseProtagonistPhotoStorage } from './supabase-protagonist-photo.storage';

function buildStorage(options: { hasClient?: boolean; error?: unknown } = {}) {
  const upload = jest
    .fn()
    .mockResolvedValue({ data: { path: 'p' }, error: options.error ?? null });
  const createSignedUrl = jest.fn().mockResolvedValue({
    data: options.error ? null : { signedUrl: 'https://signed.example/p' },
    error: options.error ?? null,
  });
  const remove = jest.fn().mockResolvedValue({ error: options.error ?? null });
  const download = jest.fn().mockResolvedValue({
    data: options.error
      ? null
      : {
          arrayBuffer: () => Promise.resolve(Buffer.from('downloaded')),
        },
    error: options.error ?? null,
  });
  const from = jest.fn(() => ({ upload, createSignedUrl, download, remove }));
  const client = { storage: { from } };
  const supabaseService = {
    getClient: () => (options.hasClient === false ? null : client),
  } as unknown as SupabaseService;

  return {
    storage: new SupabaseProtagonistPhotoStorage(
      supabaseService,
      'protagonist-photos',
      'character-sheets',
    ),
    from,
    upload,
    createSignedUrl,
    download,
    remove,
  };
}

describe('SupabaseProtagonistPhotoStorage (SPEC-040)', () => {
  it('uploads, signs and removes photos in the private photo bucket', async () => {
    const { storage, from, upload, createSignedUrl, remove } = buildStorage();
    const data = Buffer.from('photo');

    await storage.upload('users/u/protagonists/p', data, 'image/jpeg');
    await expect(storage.signedUrl('users/u/protagonists/p', 300)).resolves.toBe(
      'https://signed.example/p',
    );
    await storage.remove('users/u/protagonists/p');

    expect(from).toHaveBeenCalledWith('protagonist-photos');
    expect(upload).toHaveBeenCalledWith('users/u/protagonists/p', data, {
      contentType: 'image/jpeg',
      upsert: true,
    });
    expect(createSignedUrl).toHaveBeenCalledWith(
      'users/u/protagonists/p',
      300,
    );
    expect(remove).toHaveBeenCalledWith(['users/u/protagonists/p']);
  });

  it('uses the character-sheets bucket for sheet objects', async () => {
    const { storage, from, upload, remove, download } = buildStorage();

    await storage.uploadSheet('users/u/profiles/p/sheet.png', Buffer.from('s'), 'image/png');
    await storage.signedSheetUrl('users/u/profiles/p/sheet.png', 300);
    await expect(
      storage.downloadSheet('users/u/profiles/p/sheet.png'),
    ).resolves.toEqual(Buffer.from('downloaded'));
    await storage.removeSheet('users/u/profiles/p/sheet.png');

    expect(from).toHaveBeenCalledWith('character-sheets');
    expect(upload).toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith(['users/u/profiles/p/sheet.png']);
    expect(download).toHaveBeenCalledWith('users/u/profiles/p/sheet.png');
  });

  it('downloads original photo bytes from the private photo bucket', async () => {
    const { storage, from, download } = buildStorage();

    await expect(
      storage.download('users/u/protagonists/p'),
    ).resolves.toEqual(Buffer.from('downloaded'));
    expect(from).toHaveBeenCalledWith('protagonist-photos');
    expect(download).toHaveBeenCalledWith('users/u/protagonists/p');
  });

  it('fails with 503 PROVIDER_UNAVAILABLE on storage errors or missing client', async () => {
    const failing = buildStorage({ error: new Error('down') });
    await expect(
      failing.storage.upload('p', Buffer.from('x'), 'image/jpeg'),
    ).rejects.toMatchObject({ status: 503, code: 'PROVIDER_UNAVAILABLE' });
    await expect(failing.storage.remove('p')).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
    });
    await expect(failing.storage.download('p')).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
    });
    await expect(failing.storage.downloadSheet('p')).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
    });

    const missing = buildStorage({ hasClient: false });
    await expect(missing.storage.signedUrl('p', 300)).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
    });
  });
});

describe('DisabledProtagonistPhotoStorage (SPEC-040)', () => {
  const storage = new DisabledProtagonistPhotoStorage();

  it('rejects all operations with PROVIDER_UNAVAILABLE', async () => {
    await expect(
      storage.upload('p', Buffer.from('x'), 'image/jpeg'),
    ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
    await expect(storage.signedUrl('p', 60)).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
    });
    await expect(storage.remove('p')).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
    });
    await expect(storage.download('p')).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
    });
    await expect(storage.downloadSheet('p')).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
    });
    await expect(storage.removeSheet('p')).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
    });
  });
});
