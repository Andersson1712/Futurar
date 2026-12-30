import { Injectable } from '@nestjs/common';
import type { ProtagonistTraits } from './protagonist-traits';
import type {
  CreateProtagonistPhotoInput,
  ProtagonistPhoto,
  ProtagonistPhotoDeleteReason,
  ProtagonistPhotoRepository,
} from './protagonist-photo.repository';

@Injectable()
export class InMemoryProtagonistPhotoRepository
  implements ProtagonistPhotoRepository
{
  private readonly photos = new Map<string, ProtagonistPhoto>();

  create(input: CreateProtagonistPhotoInput): Promise<ProtagonistPhoto> {
    const photo: ProtagonistPhoto = {
      id: input.id,
      userId: input.userId,
      profileId: input.profileId,
      storagePath: input.storagePath,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      consentVersion: input.consentVersion,
      consentAcceptedAt: input.consentAcceptedAt,
      expiresAt: input.expiresAt,
      deletionAttempts: 0,
      createdAt: input.createdAt,
      updatedAt: input.createdAt,
    };
    this.photos.set(photo.id, photo);

    return Promise.resolve(clonePhoto(photo));
  }

  findById(
    photoId: string,
    userId: string,
  ): Promise<ProtagonistPhoto | undefined> {
    const photo = this.photos.get(photoId);

    if (!photo || photo.userId !== userId) {
      return Promise.resolve(undefined);
    }

    return Promise.resolve(clonePhoto(photo));
  }

  listByProfile(
    userId: string,
    profileId: string,
  ): Promise<ProtagonistPhoto[]> {
    const list = [...this.photos.values()]
      .filter(
        (photo) => photo.userId === userId && photo.profileId === profileId,
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(clonePhoto);

    return Promise.resolve(list);
  }

  saveTraits(
    photoId: string,
    userId: string,
    traits: ProtagonistTraits,
    now: Date,
  ): Promise<ProtagonistPhoto | undefined> {
    const photo = this.photos.get(photoId);

    if (!this.isActiveOwned(photo, userId, now)) {
      return Promise.resolve(undefined);
    }

    photo!.traits = cloneTraits(traits);
    photo!.updatedAt = now;

    return Promise.resolve(clonePhoto(photo!));
  }

  saveSheet(
    photoId: string,
    userId: string,
    sheetPath: string,
    now: Date,
  ): Promise<ProtagonistPhoto | undefined> {
    const photo = this.photos.get(photoId);

    if (!this.isActiveOwned(photo, userId, now)) {
      return Promise.resolve(undefined);
    }

    photo!.sheetPath = sheetPath;
    photo!.updatedAt = now;

    return Promise.resolve(clonePhoto(photo!));
  }

  clearSheetPath(photoId: string, now: Date): Promise<void> {
    const photo = this.photos.get(photoId);

    if (photo) {
      photo.sheetPath = undefined;
      photo.updatedAt = now;
    }

    return Promise.resolve();
  }

  markDeleted(
    photoId: string,
    reason: ProtagonistPhotoDeleteReason,
    now: Date,
  ): Promise<boolean> {
    const photo = this.photos.get(photoId);

    if (!photo || photo.deletedAt) {
      return Promise.resolve(false);
    }

    photo.deletedAt = now;
    photo.deleteReason = reason;
    photo.updatedAt = now;

    return Promise.resolve(true);
  }

  claimExpired(now: Date): Promise<ProtagonistPhoto[]> {
    const claimed: ProtagonistPhoto[] = [];

    for (const photo of this.photos.values()) {
      if (
        !photo.deletedAt &&
        photo.expiresAt.getTime() <= now.getTime() &&
        photo.updatedAt.getTime() < now.getTime()
      ) {
        photo.updatedAt = now;
        claimed.push(clonePhoto(photo));
      }
    }

    return Promise.resolve(claimed);
  }

  recordDeletionFailure(
    photoId: string,
    attempts: number,
    now: Date,
  ): Promise<void> {
    const photo = this.photos.get(photoId);

    if (photo) {
      photo.deletionAttempts = attempts;
      photo.updatedAt = now;
    }

    return Promise.resolve();
  }

  private isActiveOwned(
    photo: ProtagonistPhoto | undefined,
    userId: string,
    now: Date,
  ): boolean {
    return (
      photo !== undefined &&
      photo.userId === userId &&
      !photo.deletedAt &&
      photo.expiresAt.getTime() > now.getTime()
    );
  }
}

function clonePhoto(photo: ProtagonistPhoto): ProtagonistPhoto {
  return {
    ...photo,
    traits: photo.traits ? cloneTraits(photo.traits) : undefined,
  };
}

function cloneTraits(traits: ProtagonistTraits): ProtagonistTraits {
  return {
    ...traits,
    assistiveDevices: traits.assistiveDevices
      ? [...traits.assistiveDevices]
      : undefined,
  };
}
