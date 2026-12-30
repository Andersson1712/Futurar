import type { ProtagonistTraits } from './protagonist-traits';

export const PROTAGONIST_PHOTO_REPOSITORY = Symbol(
  'PROTAGONIST_PHOTO_REPOSITORY',
);

export type ProtagonistPhotoStatus = 'active' | 'expired' | 'deleted';

export type ProtagonistPhotoDeleteReason =
  | 'user_requested'
  | 'expired'
  | 'sheet_created'
  | 'profile_deleted';

export interface ProtagonistPhoto {
  id: string;
  userId: string;
  profileId: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  consentVersion: string;
  consentAcceptedAt: Date;
  traits?: ProtagonistTraits;
  sheetPath?: string;
  expiresAt: Date;
  deletedAt?: Date;
  deleteReason?: string;
  deletionAttempts: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateProtagonistPhotoInput {
  id: string;
  userId: string;
  profileId: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  consentVersion: string;
  consentAcceptedAt: Date;
  expiresAt: Date;
  createdAt: Date;
}

export interface ProtagonistPhotoRepository {
  create(input: CreateProtagonistPhotoInput): Promise<ProtagonistPhoto>;
  findById(
    photoId: string,
    userId: string,
  ): Promise<ProtagonistPhoto | undefined>;
  listByProfile(
    userId: string,
    profileId: string,
  ): Promise<ProtagonistPhoto[]>;
  saveTraits(
    photoId: string,
    userId: string,
    traits: ProtagonistTraits,
    now: Date,
  ): Promise<ProtagonistPhoto | undefined>;
  saveSheet(
    photoId: string,
    userId: string,
    sheetPath: string,
    now: Date,
  ): Promise<ProtagonistPhoto | undefined>;
  clearSheetPath(photoId: string, now: Date): Promise<void>;
  markDeleted(
    photoId: string,
    reason: ProtagonistPhotoDeleteReason,
    now: Date,
  ): Promise<boolean>;
  claimExpired(now: Date): Promise<ProtagonistPhoto[]>;
  recordDeletionFailure(
    photoId: string,
    attempts: number,
    now: Date,
  ): Promise<void>;
}
