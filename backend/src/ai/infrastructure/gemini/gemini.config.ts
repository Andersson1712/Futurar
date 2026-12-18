import { ConfigService } from '@nestjs/config';

export const GEMINI_DEFAULTS = {
  textModel: 'gemini-3.8-flash',
  imageModel: 'gemini-3.1-flash-image',
  ttsModel: 'gemini-3.8-flash-tts',
  ttsVoice: 'Kore',
  ttsLanguage: 'es-419',
} as const;

// SPEC-036 D5: Gemini does not list TTS voices/languages in models.list();
// these stay documented constants (Gemini speech-generation docs).
export const GEMINI_TTS_VOICES = ['Kore'] as const;
export const GEMINI_TTS_LANGUAGES = ['es-419'] as const;

export function resolveGeminiConfigValue(
  configService: ConfigService,
  key: string,
  fallback: string,
): string {
  return configService.get<string>(key)?.trim() || fallback;
}
