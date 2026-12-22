-- SPEC-038: token usage on generation jobs and atomic book + version save.
-- Re-runnable; additive (nullable columns, no breaking change to old rows).

ALTER TABLE public.generation_jobs
  ADD COLUMN IF NOT EXISTS input_tokens integer,
  ADD COLUMN IF NOT EXISTS output_tokens integer;

-- Creates books + book_versions together in one transaction. Replays with
-- the same generation_job_id return the existing book/version instead of
-- inserting a duplicate or leaving an orphan books row on failure.
CREATE OR REPLACE FUNCTION public.save_book_with_version(
  p_user_id uuid,
  p_profile_id uuid,
  p_title text,
  p_page_count integer,
  p_dedication_to text,
  p_dedication_reason text,
  p_dedication_position text,
  p_version_title text,
  p_version_dedication text,
  p_story_config jsonb,
  p_pages jsonb,
  p_prompt_version text,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_cost_usd numeric,
  p_image_count integer,
  p_generation_job_id uuid,
  p_created_by uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_book public.books%rowtype;
  v_version public.book_versions%rowtype;
BEGIN
  IF p_generation_job_id IS NOT NULL THEN
    SELECT * INTO v_version
    FROM public.book_versions
    WHERE generation_job_id = p_generation_job_id
    LIMIT 1;

    IF FOUND THEN
      SELECT * INTO v_book FROM public.books WHERE id = v_version.book_id;

      IF FOUND THEN
        RETURN jsonb_build_object(
          'book', to_jsonb(v_book),
          'version', to_jsonb(v_version)
        );
      END IF;
    END IF;
  END IF;

  INSERT INTO public.books (
    user_id,
    profile_id,
    title,
    page_count,
    current_version,
    dedication_to,
    dedication_reason,
    dedication_position
  )
  VALUES (
    p_user_id,
    p_profile_id,
    p_title,
    p_page_count,
    1,
    p_dedication_to,
    p_dedication_reason,
    p_dedication_position
  )
  RETURNING * INTO v_book;

  INSERT INTO public.book_versions (
    book_id,
    version,
    title,
    dedication,
    story_config,
    pages,
    prompt_version,
    model,
    input_tokens,
    output_tokens,
    cost_usd,
    image_count,
    generation_job_id,
    created_by
  )
  VALUES (
    v_book.id,
    1,
    p_version_title,
    p_version_dedication,
    COALESCE(p_story_config, '{}'::jsonb),
    COALESCE(p_pages, '[]'::jsonb),
    p_prompt_version,
    p_model,
    p_input_tokens,
    p_output_tokens,
    p_cost_usd,
    COALESCE(p_image_count, 0),
    p_generation_job_id,
    p_created_by
  )
  RETURNING * INTO v_version;

  RETURN jsonb_build_object(
    'book', to_jsonb(v_book),
    'version', to_jsonb(v_version)
  );
EXCEPTION
  WHEN unique_violation THEN
    IF p_generation_job_id IS NOT NULL THEN
      SELECT * INTO v_version
      FROM public.book_versions
      WHERE generation_job_id = p_generation_job_id
      LIMIT 1;

      IF FOUND THEN
        SELECT * INTO v_book FROM public.books WHERE id = v_version.book_id;

        IF FOUND THEN
          RETURN jsonb_build_object(
            'book', to_jsonb(v_book),
            'version', to_jsonb(v_version)
          );
        END IF;
      END IF;
    END IF;
    RAISE;
END;
$$;

-- Only the backend service role may invoke the save RPC.
REVOKE ALL ON FUNCTION public.save_book_with_version(
  uuid, uuid, text, integer, text, text, text, text, text,
  jsonb, jsonb, text, text, integer, integer, numeric, integer, uuid, uuid
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_book_with_version(
  uuid, uuid, text, integer, text, text, text, text, text,
  jsonb, jsonb, text, text, integer, integer, numeric, integer, uuid, uuid
) TO service_role;
