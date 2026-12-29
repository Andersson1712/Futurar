import type { SupabaseClient } from '@supabase/supabase-js';
import { AiErrorException } from '../common/errors/ai-error.exception';
import type { SupabaseService } from '../supabase/supabase.service';
import type { ProtagonistTraits } from './protagonist-traits';
import type {
  CreateProtagonistPhotoInput,
  ProtagonistPhoto,
  ProtagonistPhotoDeleteReason,
  ProtagonistPhotoRepository,
} from './protagonist-photo.repository';

export const PROTAGONIST_PHOTOS_TABLE = 'protagonist_photos';

interface ProtagonistPhotoRow {
  id: string;
  user_id: string;
  profile_id: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  consent_version: string;
  consent_accepted_at: string;
  traits: unknown;
  sheet_path: string | null;
  expires_at: string;
  deleted_at: string | null;
  delete_reason: string | null;
  deletion_attempts: number | null;
  created_at: string;
  updated_at: string;
}

interface RowResponse<T> {
  data: T | null;
  error: unknown;
}

type PhotosClient = SupabaseClient;

export class SupabaseProtagonistPhotoRepository
  implements ProtagonistPhotoRepository
{
  constructor(private readonly supabaseService: SupabaseService) {}

  async create(
    input: CreateProtagonistPhotoInput,
  ): Promise<ProtagonistPhoto> {
    const client = this.requireClient();
    const nowIso = input.createdAt.toISOString();
    const response = (await client
      .from(PROTAGONIST_PHOTOS_TABLE)
      .insert({
        id: input.id,
        user_id: input.userId,
        profile_id: input.profileId,
        storage_path: input.storagePath,
        mime_type: input.mimeType,
        size_bytes: input.sizeBytes,
        consent_version: input.consentVersion,
        consent_accepted_at: input.consentAcceptedAt.toISOString(),
        traits: null,
        sheet_path: null,
        expires_at: input.expiresAt.toISOString(),
        deleted_at: null,
        delete_reason: null,
        deletion_attempts: 0,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select()
      .single()) as unknown as RowResponse<ProtagonistPhotoRow>;

    if (response.error || !response.data) {
      throw persistenceUnavailable();
    }

    return mapRow(response.data);
  }

  async findById(
    photoId: string,
    userId: string,
  ): Promise<ProtagonistPhoto | undefined> {
    const client = this.requireClient();
    const response = (await client
      .from(PROTAGONIST_PHOTOS_TABLE)
      .select()
      .eq('id', photoId)
      .eq('user_id', userId)
      .maybeSingle()) as unknown as RowResponse<ProtagonistPhotoRow>;

    if (response.error || !response.data) return undefined;

    return mapRow(response.data);
  }

  async listByProfile(
    userId: string,
    profileId: string,
  ): Promise<ProtagonistPhoto[]> {
    const client = this.requireClient();
    const response = (await client
      .from(PROTAGONIST_PHOTOS_TABLE)
      .select()
      .eq('user_id', userId)
      .eq('profile_id', profileId)
      .order('created_at', { ascending: false })) as unknown as RowResponse<
      ProtagonistPhotoRow[]
    >;

    if (response.error || !response.data) return [];

    return response.data.map(mapRow);
  }

  async saveTraits(
    photoId: string,
    userId: string,
    traits: ProtagonistTraits,
    now: Date,
  ): Promise<ProtagonistPhoto | undefined> {
    const client = this.requireClient();
    const nowIso = now.toISOString();
    const response = (await client
      .from(PROTAGONIST_PHOTOS_TABLE)
      .update({ traits, updated_at: nowIso })
      .eq('id', photoId)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .gt('expires_at', nowIso)
      .select()
      .maybeSingle()) as unknown as RowResponse<ProtagonistPhotoRow>;

    if (response.error) {
      throw persistenceUnavailable();
    }

    if (!response.data) return undefined;

    return mapRow(response.data);
  }

  async saveSheet(
    photoId: string,
    userId: string,
    sheetPath: string,
    now: Date,
  ): Promise<ProtagonistPhoto | undefined> {
    const client = this.requireClient();
    const nowIso = now.toISOString();
    const response = (await client
      .from(PROTAGONIST_PHOTOS_TABLE)
      .update({ sheet_path: sheetPath, updated_at: nowIso })
      .eq('id', photoId)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .gt('expires_at', nowIso)
      .select()
      .maybeSingle()) as unknown as RowResponse<ProtagonistPhotoRow>;

    if (response.error) {
      throw persistenceUnavailable();
    }

    if (!response.data) return undefined;

    return mapRow(response.data);
  }

  async clearSheetPath(photoId: string, now: Date): Promise<void> {
    const client = this.requireClient();
    const response = (await client
      .from(PROTAGONIST_PHOTOS_TABLE)
      .update({ sheet_path: null, updated_at: now.toISOString() })
      .eq('id', photoId)) as unknown as RowResponse<null>;

    if (response.error) {
      throw persistenceUnavailable();
    }
  }

  async markDeleted(
    photoId: string,
    reason: ProtagonistPhotoDeleteReason,
    now: Date,
  ): Promise<boolean> {
    const client = this.requireClient();
    const nowIso = now.toISOString();
    const response = (await client
      .from(PROTAGONIST_PHOTOS_TABLE)
      .update({
        deleted_at: nowIso,
        delete_reason: reason,
        updated_at: nowIso,
      })
      .eq('id', photoId)
      .is('deleted_at', null)
      .select()) as unknown as RowResponse<ProtagonistPhotoRow[]>;

    if (response.error) {
      throw persistenceUnavailable();
    }

    return (response.data?.length ?? 0) > 0;
  }

  async claimExpired(now: Date): Promise<ProtagonistPhoto[]> {
    const client = this.requireClient();
    const nowIso = now.toISOString();
    const response = (await client
      .from(PROTAGONIST_PHOTOS_TABLE)
      .update({ updated_at: nowIso })
      .is('deleted_at', null)
      .lte('expires_at', nowIso)
      .lt('updated_at', nowIso)
      .select()) as unknown as RowResponse<ProtagonistPhotoRow[]>;

    if (response.error || !response.data) {
      throw persistenceUnavailable();
    }

    return response.data.map(mapRow);
  }

  async recordDeletionFailure(
    photoId: string,
    attempts: number,
    now: Date,
  ): Promise<void> {
    const client = this.requireClient();
    const response = (await client
      .from(PROTAGONIST_PHOTOS_TABLE)
      .update({
        deletion_attempts: attempts,
        updated_at: now.toISOString(),
      })
      .eq('id', photoId)) as unknown as RowResponse<null>;

    if (response.error) {
      throw persistenceUnavailable();
    }
  }

  private requireClient(): PhotosClient {
    const client = this.supabaseService.getClient();

    if (!client) {
      throw new AiErrorException(
        503,
        'PROVIDER_UNAVAILABLE',
        'Protagonist photo persistence is unavailable',
      );
    }

    return client;
  }
}

function mapRow(row: ProtagonistPhotoRow): ProtagonistPhoto {
  return {
    id: row.id,
    userId: row.user_id,
    profileId: row.profile_id,
    storagePath: row.storage_path,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    consentVersion: row.consent_version,
    consentAcceptedAt: new Date(row.consent_accepted_at),
    traits:
      row.traits && typeof row.traits === 'object'
        ? (row.traits as ProtagonistTraits)
        : undefined,
    sheetPath: row.sheet_path ?? undefined,
    expiresAt: new Date(row.expires_at),
    deletedAt: row.deleted_at ? new Date(row.deleted_at) : undefined,
    deleteReason: row.delete_reason ?? undefined,
    deletionAttempts: row.deletion_attempts ?? 0,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function persistenceUnavailable(): AiErrorException {
  return new AiErrorException(
    503,
    'PROVIDER_UNAVAILABLE',
    'Protagonist photo persistence is unavailable',
  );
}
