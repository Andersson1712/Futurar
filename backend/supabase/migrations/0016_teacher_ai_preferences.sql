-- SPEC-036: per-teacher provider/modality and TTS preferences.
-- Additive to 0014; nullable so existing rows and partial updates keep working.
-- Applied by the owner (same rule as previous migrations).

alter table public.teacher_ai_settings
  add column if not exists text_provider  text,
  add column if not exists image_provider text,
  add column if not exists tts_model       text,
  add column if not exists tts_voice       text,
  add column if not exists tts_language    text;

alter table public.teacher_ai_settings
  add constraint teacher_ai_settings_provider_check check (
    (text_provider  is null or text_provider  in ('gemini','openrouter')) and
    (image_provider is null or image_provider in ('gemini','openrouter'))
  );

-- RLS stays enabled with no public policies (same access model as 0014).
