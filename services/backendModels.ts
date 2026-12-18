import { apiFetch } from './backendApi';

/**
 * SPEC-036 — provider-aware AI model catalog and preference.
 * The catalog is read-only (the backend allowlist and live Gemini discovery
 * are the single source of truth); the preference is stored server-side and
 * applied per generation.
 */
export type AiProvider = 'gemini' | 'openrouter';

export type ProviderAvailability =
  | 'ready'
  | 'missing_key'
  | 'unreadable_key'
  | 'flag_disabled'
  | 'list_failed';

export interface ModelCatalog {
  text: Record<AiProvider, string[]>;
  image: Record<AiProvider, string[]>;
  tts: {
    gemini: {
      models: string[];
      voices: string[];
      languages: string[];
    };
  };
  defaults: {
    text: { provider: AiProvider; model: string };
    image: { provider: AiProvider; model: string };
    tts: { model: string; voice: string; language: string };
  };
  providers: Record<AiProvider, { availability: ProviderAvailability }>;
}

export interface ModelPreference {
  textProvider?: AiProvider;
  textModel?: string;
  imageProvider?: AiProvider;
  imageModel?: string;
  ttsModel?: string;
  ttsVoice?: string;
  ttsLanguage?: string;
}

export async function getModelCatalog(): Promise<ModelCatalog> {
  return apiFetch<ModelCatalog>('/api/v1/ai/models');
}

export async function getModelPreference(): Promise<ModelPreference> {
  return apiFetch<ModelPreference>('/api/v1/ai/model-preferences');
}

export async function saveModelPreference(
  preference: ModelPreference,
): Promise<ModelPreference> {
  return apiFetch<ModelPreference>('/api/v1/ai/model-preferences', {
    method: 'PUT',
    body: JSON.stringify(preference),
  });
}
