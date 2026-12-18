import type { SupabaseClient } from '@supabase/supabase-js';
import { AiErrorException } from '../../common/errors/ai-error.exception';
import type { SupabaseService } from '../../supabase/supabase.service';
import type {
  AiProviderId,
  TeacherAiSettings,
  TeacherAiSettingsPreferences,
  TeacherAiSettingsRepository,
} from './teacher-ai-settings.repository';

export const TEACHER_AI_SETTINGS_TABLE = 'teacher_ai_settings';

interface TeacherAiSettingsRow {
  owner_id: string;
  text_provider: string | null;
  image_provider: string | null;
  text_model: string | null;
  image_model: string | null;
  tts_model: string | null;
  tts_voice: string | null;
  tts_language: string | null;
  updated_at: string | null;
}

interface RowResponse<T> {
  data: T | null;
  error: unknown;
}

/**
 * SPEC-033B / SPEC-036 — Supabase adapter for the per-teacher AI preferences.
 * The backend uses the service-role key and bypasses RLS (no policies).
 * Mirrors the Supabase credential/profile repository conventions.
 */
export class SupabaseTeacherAiSettingsRepository implements TeacherAiSettingsRepository {
  constructor(private readonly supabaseService: SupabaseService) {}

  async get(ownerId: string): Promise<TeacherAiSettings | undefined> {
    const client = this.requireClient();
    const response = (await client
      .from(TEACHER_AI_SETTINGS_TABLE)
      .select()
      .eq('owner_id', ownerId)
      .maybeSingle()) as unknown as RowResponse<TeacherAiSettingsRow>;

    if (response.error || !response.data) return undefined;

    return mapRow(response.data);
  }

  async upsert(
    ownerId: string,
    preferences: TeacherAiSettingsPreferences,
  ): Promise<TeacherAiSettings> {
    const client = this.requireClient();
    const values: Record<string, unknown> = {
      owner_id: ownerId,
      updated_at: new Date().toISOString(),
    };

    // Omitted columns are not sent, so a Supabase upsert keeps the stored
    // value on conflict (single-row, last-write-wins per provided field).
    if (preferences.textProvider !== undefined) {
      values.text_provider = preferences.textProvider;
    }
    if (preferences.imageProvider !== undefined) {
      values.image_provider = preferences.imageProvider;
    }
    if (preferences.textModel !== undefined) {
      values.text_model = preferences.textModel;
    }
    if (preferences.imageModel !== undefined) {
      values.image_model = preferences.imageModel;
    }
    if (preferences.ttsModel !== undefined) {
      values.tts_model = preferences.ttsModel;
    }
    if (preferences.ttsVoice !== undefined) {
      values.tts_voice = preferences.ttsVoice;
    }
    if (preferences.ttsLanguage !== undefined) {
      values.tts_language = preferences.ttsLanguage;
    }

    const response = (await client
      .from(TEACHER_AI_SETTINGS_TABLE)
      .upsert(values, { onConflict: 'owner_id' })
      .select()
      .single()) as unknown as RowResponse<TeacherAiSettingsRow>;

    if (response.error || !response.data) {
      throw new AiErrorException(
        503,
        'PROVIDER_UNAVAILABLE',
        'AI model settings storage is unavailable',
      );
    }

    return mapRow(response.data);
  }

  private requireClient(): SupabaseClient {
    const client = this.supabaseService.getClient();

    if (!client) {
      throw new AiErrorException(
        503,
        'PROVIDER_UNAVAILABLE',
        'AI model settings storage is not configured',
      );
    }

    return client;
  }
}

function provider(value: string | null): AiProviderId | undefined {
  return value === 'gemini' || value === 'openrouter' ? value : undefined;
}

function mapRow(row: TeacherAiSettingsRow): TeacherAiSettings {
  return {
    ownerId: row.owner_id,
    textProvider: provider(row.text_provider),
    imageProvider: provider(row.image_provider),
    textModel: row.text_model ?? undefined,
    imageModel: row.image_model ?? undefined,
    ttsModel: row.tts_model ?? undefined,
    ttsVoice: row.tts_voice ?? undefined,
    ttsLanguage: row.tts_language ?? undefined,
    updatedAt: new Date(row.updated_at ?? Date.now()),
  };
}
