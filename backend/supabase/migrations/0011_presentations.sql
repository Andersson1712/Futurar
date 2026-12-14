-- SPEC-029B: canonical presentation storage with versions, audit and soft delete.
-- Mirrors 0009_designs.sql: text-only decks with per-version audit, idempotent by
-- generation_job_id, no bucket and no signed URLs. Applied by the owner.

create table if not exists public.presentations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  profile_id uuid,
  title text not null,
  purpose text not null,
  topic text not null,
  audience text,
  slide_count integer not null,
  style text not null,
  is_favorite boolean not null default false,
  current_version integer not null default 1,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists presentations_user_created_idx
  on public.presentations (user_id, created_at desc)
  where deleted_at is null;

create index if not exists presentations_profile_idx
  on public.presentations (profile_id)
  where deleted_at is null;

create table if not exists public.presentation_versions (
  id uuid primary key default gen_random_uuid(),
  presentation_id uuid not null references public.presentations (id) on delete cascade,
  version integer not null,
  content jsonb not null,
  purpose text not null,
  topic text not null,
  audience text,
  slide_count integer not null,
  style text not null,
  prompt_version text not null,
  model text not null,
  cost_usd numeric(12, 6),
  input_tokens integer,
  output_tokens integer,
  generation_job_id uuid,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (presentation_id, version),
  unique (generation_job_id)
);

create index if not exists presentation_versions_presentation_idx
  on public.presentation_versions (presentation_id, version desc);

create index if not exists presentation_versions_job_idx
  on public.presentation_versions (generation_job_id);

alter table public.presentations enable row level security;
alter table public.presentation_versions enable row level security;

-- The backend uses the service-role key and bypasses RLS; no public policies.
