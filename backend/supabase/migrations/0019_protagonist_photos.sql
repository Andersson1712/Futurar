-- SPEC-040: protagonist photo retention and private storage buckets.

create table if not exists public.protagonist_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  profile_id uuid not null,
  storage_path text not null,
  mime_type text not null,
  size_bytes integer not null,
  consent_version text not null,
  consent_accepted_at timestamptz not null,
  traits jsonb,
  sheet_path text,
  expires_at timestamptz not null,
  deleted_at timestamptz,
  delete_reason text,
  deletion_attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists protagonist_photos_user_profile_idx
  on public.protagonist_photos (user_id, profile_id);

create index if not exists protagonist_photos_expires_at_idx
  on public.protagonist_photos (expires_at)
  where deleted_at is null;

alter table public.protagonist_photos enable row level security;

-- The backend uses the service-role key and bypasses RLS; no public policies.

insert into storage.buckets (id, name, public)
values
  ('protagonist-photos', 'protagonist-photos', false),
  ('character-sheets', 'character-sheets', false)
on conflict (id) do nothing;
