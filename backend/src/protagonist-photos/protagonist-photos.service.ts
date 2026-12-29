import { forwardRef, Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { AiErrorException } from '../common/errors/ai-error.exception';
import type { ImageGeneratorPort } from '../ai/domain/ports/image-generator.port';
import { IMAGE_GENERATOR } from '../ai/tokens';
import { ProfilesService } from '../profiles/profiles.service';
import { ProtagonistTraitsAnalyzer } from './protagonist-traits.analyzer';
import {
  DEFAULT_PROTAGONIST_PHOTO_MAX_BYTES,
  DEFAULT_PROTAGONIST_PHOTO_RETENTION_HOURS,
  PROTAGONIST_PREVIEW_SIGNED_URL_TTL_SECONDS,
} from './protagonist-photo.constants';
import {
  PROTAGONIST_PHOTO_REPOSITORY,
} from './protagonist-photo.repository';
import type {
  ProtagonistPhoto,
  ProtagonistPhotoDeleteReason,
  ProtagonistPhotoRepository,
} from './protagonist-photo.repository';
import {
  PROTAGONIST_PHOTO_STORAGE,
} from './protagonist-photo-storage.port';
import type { ProtagonistPhotoStorage } from './protagonist-photo-storage.port';
import type { UploadedPhotoFile } from './uploaded-photo-file';
import {
  detectImageMime,
  sanitizeImageMetadata,
  SUPPORTED_IMAGE_MIMES,
  type SupportedImageMime,
} from './image-sanitizer';
import type { ProtagonistTraits } from './protagonist-traits';
import type {
  CharacterSheetResponseDto,
  ProtagonistPhotoDetailDto,
  ProtagonistPhotoUploadResponseDto,
  ProtagonistTraitsDto,
  UploadProtagonistPhotoDto,
} from './dto/protagonist-photo.dto';

export const CHARACTER_SHEET_ASPECT_RATIO = '1:1';
export const CHARACTER_SHEET_IMAGE_SIZE = '1K';

@Injectable()
export class ProtagonistPhotosService {
  constructor(
    @Inject(PROTAGONIST_PHOTO_REPOSITORY)
    private readonly photos: ProtagonistPhotoRepository,
    @Inject(PROTAGONIST_PHOTO_STORAGE)
    private readonly storage: ProtagonistPhotoStorage,
    private readonly configService: ConfigService,
    @Inject(forwardRef(() => ProfilesService))
    private readonly profiles: ProfilesService,
    @Optional()
    @Inject(ProtagonistTraitsAnalyzer)
    private readonly traitsAnalyzer?: ProtagonistTraitsAnalyzer,
    @Optional()
    @Inject(IMAGE_GENERATOR)
    private readonly imageGenerator?: ImageGeneratorPort,
  ) {}

  async upload(
    userId: string,
    file: UploadedPhotoFile | undefined,
    dto: UploadProtagonistPhotoDto,
  ): Promise<ProtagonistPhotoUploadResponseDto> {
    this.assertEnabled();

    if (dto.consentAccepted !== true) {
      throw validationError('Consent must be accepted');
    }

    const consentVersion = dto.consentVersion?.trim();
    if (!consentVersion) {
      throw validationError('Consent version is required');
    }

    if (!dto.profileId) {
      throw validationError('profileId is required');
    }

    if (!file || !file.buffer) {
      throw validationError('Photo file is required');
    }

    const maxBytes = this.maxBytes();
    const sizeBytes = file.buffer.length;
    if (
      sizeBytes <= 0 ||
      sizeBytes > maxBytes ||
      file.size > maxBytes
    ) {
      throw validationError(
        `Photo must be between 1 and ${maxBytes} bytes`,
      );
    }

    const declaredMime = file.mimetype?.toLowerCase();
    if (!isSupportedMime(declaredMime)) {
      throw new AiErrorException(
        415,
        'VALIDATION_ERROR',
        `Unsupported image type: ${file.mimetype}`,
      );
    }

    const detectedMime = detectImageMime(file.buffer);
    if (!detectedMime) {
      throw validationError('Invalid image data');
    }
    if (detectedMime !== declaredMime) {
      throw validationError('Image content does not match declared MIME type');
    }

    let sanitized: Buffer;
    try {
      sanitized = sanitizeImageMetadata(file.buffer, detectedMime);
    } catch {
      throw validationError('Invalid image data');
    }

    await this.profiles.get(dto.profileId, userId);

    const photoId = randomUUID();
    const storagePath = `users/${userId}/protagonists/${photoId}`;
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + this.retentionHours() * 60 * 60 * 1000,
    );

    await this.storage.upload(storagePath, sanitized, detectedMime);

    try {
      await this.photos.create({
        id: photoId,
        userId,
        profileId: dto.profileId,
        storagePath,
        mimeType: detectedMime,
        sizeBytes: sanitized.length,
        consentVersion,
        consentAcceptedAt: now,
        expiresAt,
        createdAt: now,
      });
    } catch (error) {
      await this.storage.remove(storagePath).catch(() => undefined);
      throw error;
    }

    return {
      photoId,
      expiresAt: expiresAt.toISOString(),
      mimeType: detectedMime,
      sizeBytes: sanitized.length,
    };
  }

  async get(
    userId: string,
    photoId: string,
  ): Promise<ProtagonistPhotoDetailDto> {
    this.assertEnabled();
    const photo = await this.photos.findById(photoId, userId);

    if (!photo) {
      throw new AiErrorException(
        404,
        'PROTAGONIST_PHOTO_NOT_FOUND',
        'Protagonist photo not found',
      );
    }

    if (isResolvableCharacterSheet(photo)) {
      return this.toDetailDto(photo);
    }

    return this.toDetailDto(await this.requireActivePhoto(userId, photoId));
  }

  async updateTraits(
    userId: string,
    photoId: string,
    dto: ProtagonistTraitsDto,
  ): Promise<ProtagonistPhotoDetailDto> {
    this.assertEnabled();
    const photo = await this.requireActivePhoto(userId, photoId);
    const saved = await this.photos.saveTraits(
      photo.id,
      userId,
      normalizeTraits(dto),
      new Date(),
    );

    if (!saved) {
      throw new AiErrorException(
        410,
        'PROTAGONIST_PHOTO_EXPIRED',
        'Protagonist photo has expired',
      );
    }

    return this.toDetailDto(saved);
  }

  /** Public endpoint path: feature-gated manual deletion. */
  async remove(userId: string, photoId: string): Promise<void> {
    this.assertEnabled();
    const photo = await this.photos.findById(photoId, userId);

    if (!photo) {
      throw new AiErrorException(
        404,
        'PROTAGONIST_PHOTO_NOT_FOUND',
        'Protagonist photo not found',
      );
    }

    if (photo.deletedAt) return;

    await this.deletePhotoRow(photo, 'user_requested');
  }

  /**
   * Internal deletion seam used by the character-sheet flow
   * (`sheet_created`) and profile cascade (`profile_deleted`).
   */
  async deletePhoto(
    userId: string,
    photoId: string,
    reason: ProtagonistPhotoDeleteReason = 'user_requested',
  ): Promise<void> {
    const photo = await this.photos.findById(photoId, userId);

    if (!photo || photo.deletedAt) {
      return;
    }

    await this.deletePhotoRow(photo, reason);
  }

  private async deletePhotoRow(
    photo: ProtagonistPhoto,
    reason: ProtagonistPhotoDeleteReason,
  ): Promise<void> {
    try {
      await this.storage.remove(photo.storagePath);
    } catch {
      throw new AiErrorException(
        503,
        'PROVIDER_UNAVAILABLE',
        'Protagonist photo storage is unavailable',
      );
    }

    await this.photos.markDeleted(photo.id, reason, new Date());
  }

  /**
   * Fail-closed lookup for T3 generation: resolves an owned active photo, or
   * its surviving synthetic character sheet after the original photo was
   * deleted (`sheet_created`) / expired. Missing or foreign rows are 404;
   * expired originals without a sheet are 410.
   */
  async resolveActivePhoto(
    userId: string,
    photoId: string,
  ): Promise<ProtagonistPhoto> {
    this.assertEnabled();
    const photo = await this.photos.findById(photoId, userId);

    if (!photo) {
      throw new AiErrorException(
        404,
        'PROTAGONIST_PHOTO_NOT_FOUND',
        'Protagonist photo not found',
      );
    }

    if (isResolvableCharacterSheet(photo)) {
      return photo;
    }

    if (photo.deletedAt) {
      throw new AiErrorException(
        404,
        'PROTAGONIST_PHOTO_NOT_FOUND',
        'Protagonist photo not found',
      );
    }

    if (photo.expiresAt.getTime() <= Date.now()) {
      throw new AiErrorException(
        410,
        'PROTAGONIST_PHOTO_EXPIRED',
        'Protagonist photo has expired',
      );
    }

    return photo;
  }

  /** Active photos for a profile (undeleted and unexpired at call time). */
  async listByProfile(
    userId: string,
    profileId: string,
  ): Promise<ProtagonistPhoto[]> {
    this.assertEnabled();
    const now = Date.now();
    const rows = await this.photos.listByProfile(userId, profileId);

    return rows.filter(
      (photo) =>
        !photo.deletedAt && photo.expiresAt.getTime() > now,
    );
  }

  /**
   * UI listing for a profile: owner-scoped, excludes deleted rows and marks
   * expired rows with their fail-closed status (never usable for use).
   */
  async listProfilePhotos(
    userId: string,
    profileId: string,
  ): Promise<ProtagonistPhotoDetailDto[]> {
    this.assertEnabled();
    const now = new Date();
    const rows = await this.photos.listByProfile(userId, profileId);
    const visible = rows.filter(
      (photo) => !photo.deletedAt || isResolvableCharacterSheet(photo),
    );

    return Promise.all(visible.map((photo) => this.toDetailDto(photo, now)));
  }

  /**
   * SPEC-040 S3: builds the canonical stylized character sheet from the
   * validated traits plus the original photo reference, stores it, deletes the
   * original photo immediately and returns only paths/traits/source.
   */
  async generateCharacterSheet(
    userId: string,
    photoId: string,
  ): Promise<CharacterSheetResponseDto> {
    this.assertEnabled();
    const photo = await this.requireActivePhoto(userId, photoId);
    const photoBytes = await this.storage.download(photo.storagePath);
    let traits = hasTraits(photo.traits) ? photo.traits : undefined;

    if (!traits) {
      if (!this.traitsAnalyzer) {
        throw new AiErrorException(
          503,
          'PROVIDER_UNAVAILABLE',
          'Protagonist traits analysis is unavailable',
        );
      }

      const analyzed = await this.traitsAnalyzer.analyze({
        data: photoBytes,
        mimeType: photo.mimeType,
        tenantId: userId,
      });
      await this.updateTraits(userId, photoId, analyzed);
      traits = analyzed;
    }

    if (!this.imageGenerator) {
      throw new AiErrorException(
        503,
        'PROVIDER_UNAVAILABLE',
        'Protagonist image generation is unavailable',
      );
    }

    const image = await this.imageGenerator.generate({
      prompt: buildCharacterSheetPrompt(traits),
      aspectRatio: CHARACTER_SHEET_ASPECT_RATIO,
      imageSize: CHARACTER_SHEET_IMAGE_SIZE,
      tenantId: userId,
      vertical: 'book',
      referenceImages: [{ data: photoBytes, mimeType: photo.mimeType }],
    });
    const sheetPath = `users/${userId}/profiles/${photo.profileId}/character-sheet.png`;

    if (photo.sheetPath) {
      await this.storage.removeSheet(photo.sheetPath);
    }

    await this.storage.uploadSheet(
      sheetPath,
      image.data,
      image.mimeType || 'image/png',
    );

    try {
      await this.saveSheet(userId, photoId, sheetPath);
    } catch (error) {
      await this.storage.removeSheet(sheetPath).catch(() => undefined);
      throw error;
    }

    await this.deletePhoto(userId, photoId, 'sheet_created');

    return {
      sheetPath,
      traits: traits as ProtagonistTraitsDto,
      source:
        image.referenceApplied === true ? 'photo-reference' : 'photo-traits',
    };
  }

  /** Records the generated character sheet path while the photo is active. */
  async saveSheet(
    userId: string,
    photoId: string,
    sheetPath: string,
  ): Promise<ProtagonistPhoto> {
    this.assertEnabled();
    const cleanPath = sheetPath?.trim();
    if (!cleanPath) {
      throw validationError('sheetPath is required');
    }

    const photo = await this.requireActivePhoto(userId, photoId);
    const saved = await this.photos.saveSheet(
      photo.id,
      userId,
      cleanPath,
      new Date(),
    );

    if (!saved) {
      throw new AiErrorException(
        410,
        'PROTAGONIST_PHOTO_EXPIRED',
        'Protagonist photo has expired',
      );
    }

    return saved;
  }

  /** Profile soft-delete cascade: removes objects, marks rows deleted. */
  async deleteByProfile(userId: string, profileId: string): Promise<void> {
    const now = new Date();
    const rows = await this.photos.listByProfile(userId, profileId);

    for (const row of rows) {
      if (row.deletedAt && !row.sheetPath) continue;

      if (!row.deletedAt) {
        try {
          await this.storage.remove(row.storagePath);
        } catch {
          await this.recordDeletionFailure(row, now);
          continue;
        }
      }

      if (row.sheetPath) {
        try {
          await this.storage.removeSheet(row.sheetPath);
        } catch {
          await this.recordDeletionFailure(row, now);
          continue;
        }
        await this.photos.clearSheetPath(row.id, now);
      }

      if (!row.deletedAt) {
        await this.photos.markDeleted(row.id, 'profile_deleted', now);
      }
    }
  }

  private async requireActivePhoto(
    userId: string,
    photoId: string,
  ): Promise<ProtagonistPhoto> {
    const photo = await this.photos.findById(photoId, userId);

    if (!photo || photo.deletedAt) {
      throw new AiErrorException(
        404,
        'PROTAGONIST_PHOTO_NOT_FOUND',
        'Protagonist photo not found',
      );
    }

    if (photo.expiresAt.getTime() <= Date.now()) {
      throw new AiErrorException(
        410,
        'PROTAGONIST_PHOTO_EXPIRED',
        'Protagonist photo has expired',
      );
    }

    return photo;
  }

  private async toDetailDto(
    photo: ProtagonistPhoto,
    now: Date = new Date(),
  ): Promise<ProtagonistPhotoDetailDto> {
    const ttlSeconds = PROTAGONIST_PREVIEW_SIGNED_URL_TTL_SECONDS;
    const deleted = photo.deletedAt !== undefined;
    const sheetOnly = isResolvableCharacterSheet(photo);
    const survivingSheet = sheetOnly && Boolean(photo.sheetPath);
    const expired = !deleted && photo.expiresAt.getTime() <= now.getTime();
    const status = sheetOnly
      ? 'sheet_ready'
      : deleted
        ? 'deleted'
        : expired
          ? 'expired'
          : photo.sheetPath
            ? 'sheet_ready'
            : 'active';
    const photoPreviewUrl =
      !deleted && !expired
        ? await this.storage.signedUrl(photo.storagePath, ttlSeconds)
        : null;
    const sheetPreviewUrl = photo.sheetPath
      ? await this.storage.signedSheetUrl(photo.sheetPath, ttlSeconds)
      : null;

    return {
      id: photo.id,
      photoId: photo.id,
      profileId: photo.profileId,
      mimeType: photo.mimeType,
      sizeBytes: photo.sizeBytes,
      consentVersion: photo.consentVersion,
      consentAcceptedAt: photo.consentAcceptedAt.toISOString(),
      traits: (photo.traits as ProtagonistTraitsDto | undefined) ?? null,
      sheetPath: photo.sheetPath ?? null,
      status,
      expiresAt: photo.expiresAt.toISOString(),
      deletedAt:
        photo.deletedAt && !survivingSheet
          ? photo.deletedAt.toISOString()
          : null,
      createdAt: photo.createdAt.toISOString(),
      updatedAt: photo.updatedAt.toISOString(),
      photoPreviewUrl,
      sheetPreviewUrl,
    };
  }

  private async recordDeletionFailure(
    photo: ProtagonistPhoto,
    now: Date,
  ): Promise<void> {
    await this.photos.recordDeletionFailure(
      photo.id,
      photo.deletionAttempts + 1,
      now,
    );
  }

  private assertEnabled(): void {
    const value = this.configService.get<unknown>(
      'PERSONALIZED_PROTAGONIST_ENABLED',
    );

    if (!(value === true || value === 'true' || value === '1')) {
      throw new AiErrorException(
        503,
        'PROTAGONIST_FEATURE_DISABLED',
        'Protagonist photos are disabled',
      );
    }
  }

  private maxBytes(): number {
    const value = this.configService.get<number | string>(
      'PROTAGONIST_PHOTO_MAX_BYTES',
    );

    return value === undefined
      ? DEFAULT_PROTAGONIST_PHOTO_MAX_BYTES
      : Number(value);
  }

  private retentionHours(): number {
    const value = this.configService.get<number | string>(
      'PROTAGONIST_PHOTO_RETENTION_HOURS',
    );

    return value === undefined
      ? DEFAULT_PROTAGONIST_PHOTO_RETENTION_HOURS
      : Number(value);
  }
}

const SHEET_TRAIT_FIELDS = [
  'hairColor',
  'hairStyle',
  'skinTone',
  'eyeColor',
  'glasses',
  'freckles',
  'assistiveDevices',
  'clothingHints',
  'distinguishingFeatures',
] as const;

export function buildCharacterSheetPrompt(traits: ProtagonistTraits): string {
  const details: string[] = [];

  for (const field of SHEET_TRAIT_FIELDS) {
    const value = traits[field];

    if (Array.isArray(value)) {
      if (value.length > 0) details.push(`${field}: ${value.join(', ')}`);
    } else if (typeof value === 'string' && value.trim().length > 0) {
      details.push(`${field}: ${value}`);
    }
  }

  return [
    "Create ONE stylized children's-book illustration of the child described below as the canonical storybook character.",
    'Full character (full body), centered, neutral plain background, no text, no letters, no watermarks.',
    "Stick to a warm child-friendly stylized children's-book illustration look; NEVER photorealistic.",
    details.length > 0
      ? `Visible traits to preserve: ${details.join('; ')}.`
      : 'Preserve the child visible features from the reference photo.',
  ].join(' ');
}

function isResolvableCharacterSheet(photo: ProtagonistPhoto): boolean {
  if (!photo.sheetPath) return false;

  if (!photo.deletedAt) return true;

  return (
    photo.deleteReason === 'sheet_created' || photo.deleteReason === 'expired'
  );
}

function hasTraits(traits: ProtagonistTraits | undefined): traits is ProtagonistTraits {
  if (!traits) return false;

  return SHEET_TRAIT_FIELDS.some((field) => {
    const value = traits[field];

    if (Array.isArray(value)) return value.length > 0;

    return typeof value === 'string' && value.trim().length > 0;
  });
}

function normalizeTraits(dto: ProtagonistTraitsDto): ProtagonistTraits {
  const traits: ProtagonistTraits = {};
  const fields = [
    'hairColor',
    'hairStyle',
    'skinTone',
    'eyeColor',
    'glasses',
    'freckles',
    'clothingHints',
    'distinguishingFeatures',
  ] as const;

  for (const field of fields) {
    if (dto[field] !== undefined) {
      traits[field] = dto[field];
    }
  }

  if (dto.assistiveDevices !== undefined) {
    traits.assistiveDevices = [...dto.assistiveDevices];
  }

  return traits;
}

function isSupportedMime(value: string | undefined): value is SupportedImageMime {
  return (
    value !== undefined &&
    (SUPPORTED_IMAGE_MIMES as readonly string[]).includes(value)
  );
}

function validationError(message: string): AiErrorException {
  return new AiErrorException(422, 'VALIDATION_ERROR', message);
}
