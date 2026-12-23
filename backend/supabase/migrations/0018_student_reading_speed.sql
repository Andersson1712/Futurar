-- Reading speed for read-aloud narration per student profile.
-- Re-runnable; additive with a default so existing rows stay valid.

ALTER TABLE public.student_settings
  ADD COLUMN IF NOT EXISTS book_reading_speed text NOT NULL DEFAULT 'normal';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'student_settings_book_reading_speed_check'
  ) THEN
    ALTER TABLE public.student_settings
      ADD CONSTRAINT student_settings_book_reading_speed_check
      CHECK (book_reading_speed IN ('slow', 'normal', 'fast'));
  END IF;
END $$;
