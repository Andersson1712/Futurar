-- Reading speed for read-aloud narration per student profile.
-- Re-runnable; additive with a default so existing rows stay valid.

ALTER TABLE public.student_settings
  ADD COLUMN IF NOT EXISTS book_reading_speed text NOT NULL DEFAULT 'normal';
