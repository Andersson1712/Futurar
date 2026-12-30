import { ConfigService } from '@nestjs/config';
import { InMemoryActionRepository } from '../actions/in-memory-action.repository';
import { ActionsService } from '../actions/actions.service';
import { InMemoryProfileRepository } from '../profiles/in-memory-profile.repository';
import type { ProfilesService as ProfilesServiceType } from '../profiles/profiles.service';
import { ProfilesService } from '../profiles/profiles.service';
import { InMemoryProtagonistPhotoRepository } from './in-memory-protagonist-photo.repository';
import type { ProtagonistPhotoStorage } from './protagonist-photo-storage.port';
import { ProtagonistPhotosService } from './protagonist-photos.service';

const PHOTO = Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  Buffer.from([0xff, 0xda, 0x00, 0x04, 0x12, 0x34]),
  Buffer.from([0xff, 0xd9]),
]);

describe('profile deletion cascade (SPEC-040)', () => {
  it('removes protagonist photos when a profile is soft-deleted', async () => {
    const profileRepository = new InMemoryProfileRepository();
    const actionRepository = new InMemoryActionRepository();
    const photosRepository = new InMemoryProtagonistPhotoRepository();
    const remove = jest.fn().mockResolvedValue(undefined);
    const storage: ProtagonistPhotoStorage = {
      upload: jest.fn().mockResolvedValue(undefined),
      signedUrl: jest.fn().mockResolvedValue('https://photo.example/x'),
      download: jest.fn().mockResolvedValue(PHOTO),
      remove,
      uploadSheet: jest.fn(),
      signedSheetUrl: jest.fn(),
      downloadSheet: jest.fn(),
      removeSheet: jest.fn().mockResolvedValue(undefined),
    };
    const config = new ConfigService({
      PERSONALIZED_PROTAGONIST_ENABLED: true,
    });
    let profiles!: ProfilesServiceType;
    const profilesProxy = {
      get: (profileId: string, userId: string) =>
        profiles.get(profileId, userId),
    } as ProfilesServiceType;
    const photoService = new ProtagonistPhotosService(
      photosRepository,
      storage,
      config,
      profilesProxy,
    );
    profiles = new ProfilesService(
      profileRepository,
      actionRepository,
      new ActionsService(actionRepository),
      photoService,
    );

    const profile = await profiles.create('teacher-1', { name: 'Ana' });
    const uploaded = await photoService.upload(
      'teacher-1',
      {
        buffer: PHOTO,
        mimetype: 'image/jpeg',
        size: PHOTO.length,
        originalname: 'photo.jpg',
      },
      {
        profileId: profile.id,
        consentVersion: 'v1',
        consentAccepted: true,
      },
    );

    await profiles.deactivate(profile.id, 'teacher-1');

    expect(remove).toHaveBeenCalledWith(
      `users/teacher-1/protagonists/${uploaded.photoId}`,
    );
    const row = await photosRepository.findById(
      uploaded.photoId,
      'teacher-1',
    );
    expect(row?.deletedAt).toBeInstanceOf(Date);
    expect(row?.deleteReason).toBe('profile_deleted');
  });

  it('keeps the profile deactivated when the photo cascade fails', async () => {
    const profileRepository = new InMemoryProfileRepository();
    const actionRepository = new InMemoryActionRepository();
    const cascade = {
      deleteByProfile: jest.fn().mockRejectedValue(new Error('storage down')),
    };
    const profiles = new ProfilesService(
      profileRepository,
      actionRepository,
      new ActionsService(actionRepository),
      cascade,
    );
    const profile = await profiles.create('teacher-1', { name: 'Ana' });

    await expect(
      profiles.deactivate(profile.id, 'teacher-1'),
    ).resolves.toBeUndefined();
    expect(cascade.deleteByProfile).toHaveBeenCalledWith(
      'teacher-1',
      profile.id,
    );
    expect(await profiles.list('teacher-1')).toHaveLength(0);
  });
});
