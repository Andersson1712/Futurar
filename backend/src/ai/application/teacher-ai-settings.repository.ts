/**
 * SPEC-033B / SPEC-036 — per-teacher AI preferences storage.
 *
 * One row per owner (`owner_id` unique); every preference column is nullable
 * so a row may carry only one choice and partial updates preserve the rest.
 * The backend owns this table (service-role key, RLS on, no public policies)
 * — same access model as `ai_credentials` (SPEC-020).
 */
export const TEACHER_AI_SETTINGS_REPOSITORY = Symbol(
  'TEACHER_AI_SETTINGS_REPOSITORY',
);

export type AiProviderId = 'gemini' | 'openrouter';

export interface TeacherAiSettings {
  ownerId: string;
  textProvider?: AiProviderId;
  imageProvider?: AiProviderId;
  textModel?: string;
  imageModel?: string;
  ttsModel?: string;
  ttsVoice?: string;
  ttsLanguage?: string;
  updatedAt: Date;
}

/**
 * Patch accepted by `upsert`. Omitted fields preserve the stored value
 * (Supabase upsert only updates the columns present in the payload).
 */
export interface TeacherAiSettingsPreferences {
  textProvider?: AiProviderId;
  imageProvider?: AiProviderId;
  textModel?: string;
  imageModel?: string;
  ttsModel?: string;
  ttsVoice?: string;
  ttsLanguage?: string;
}

export interface TeacherAiSettingsRepository {
  get(ownerId: string): Promise<TeacherAiSettings | undefined>;
  upsert(
    ownerId: string,
    preferences: TeacherAiSettingsPreferences,
  ): Promise<TeacherAiSettings>;
}
