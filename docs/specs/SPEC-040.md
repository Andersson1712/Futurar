# SPEC-040 — Cuento personalizado con foto del niño como protagonista

- Status: **implemented, native review approved, delivered as a chained PR
  series to `dev`** (2026-12-29). PR slices: 1) photo protection + character
  sheet API + generator reference-image ports/adapters, 2) protagonist-driven
  generation + `book/v3`, 3) adult panel + wizard option, 4) docs. Native
  review lineages: `review-df874714a734ecd3` (protection, approved after the
  deactivation-cascade correction), `review-16b126621d5dc9d6` (generation),
  `review-79507b64b6f0477a` (frontend). Advisory findings are follow-ups, not
  blockers.
- Depends on: SPEC-038 (book contract, `book/v2`, atomic persistence), SPEC-036
  (provider/model routing), SPEC-031 (export), SPEC-016 (dialog a11y).
- Dependencies: **none new**. Owner declined `sharp` (D6); metadata strip is
  implemented byte-level (JPEG APP1..APP15/COM, PNG tEXt/iTXt/zTXt/eXIf/tIME,
  WEBP EXIF/XMP chunks).
- Context7 MCP is unavailable in this session; provider reference-image support
  will be verified against the installed SDK types (`@google/genai`,
  OpenRouter adapter) at implementation time, not invented.
- High risk: item 1 (irreversible deletion of minors' images, retention),
  item 2 (security/privacy of a minor), item 3 (new public endpoints + prompt
  version). Independent verification and native review apply.

## Verbatim owner request (L1)

> vamos a trabjar en una feature nueva pero primero necesito que me ayudes para
> que pensemos como funcionara la arquitectura de la feature la idea es en la
> creacion de cuentos quiero que tenga una opcion en la cual puedan crear un
> cuento personalizado es decir donde se le pueda compartir la foto de algun
> niño el cual sera el protagonista del cuento y la idea es de que el salga en
> todo el cuento o la historia gire alrededor parecido como los cuentos
> infantiles como el principito entre otros esto es para crear cuentos donde
> los propios chicos sean los protagonistas o sea su propia historia,
> considerando temas de seguridad o privacidad como la de que las imagenes de
> los chicos que le subamos deben auto eliminarse despues de un determinado
> tiempo

## Owner decisions (2026-12-29, from design conversation)

- D1 Retention window: **24 hours** maximum for the original photo.
- D2 Resemblance: **canonical character sheet** — one synthetic illustration
  generated from the photo; the original photo is deleted **as soon as the
  sheet is generated** (24 h is the ceiling, not the minimum); the sheet guides
  every page.
- D3 Uploader: **the adult** (teacher/tutor) uploads in the student's profile;
  the student picks "mi protagonista" in the wizard with switch/scan.
- D4 Style: **stylized illustration only** — never photorealistic likeness of a
  minor.
- D5 Photo bytes never enter `generation_jobs.request` (verified: column
  `request jsonb not null`, `0001_generation_jobs.sql:9`), idempotency store,
  logs or persisted URLs.
- D6 EXIF strip **without dependencies** (owner: "No, strip de EXIF a mano"):
  byte-level removal of JPEG APP1..APP15/COM, PNG text/eXIf/tIME chunks and
  WEBP EXIF/XMP chunks; pixel bytes untouched; no re-encode.

## Objective

Let a teacher/tutor attach a child's photo to a student profile, turn it into a
canonical illustrated character (never photocopy-like), and generate books where
that character is the protagonist across all pages — while the original photo is
automatically and irreversibly deleted, with fail-closed retention, explicit
guardian consent, and no photo leakage into logs, job records or exports.

## Current constraints (evidence)

- Wizard is text-only: `components/StudentApp.tsx` steps
  `SELECT_PROTAGONIST → SELECT_SCENERY → SELECT_MISSION → SELECT_STYLE →
  BOOK_OPTIONS`; `services/bookGeneration.ts:15-24` posts JSON.
- No upload exists anywhere in `backend/src` (no multer/FileInterceptor/base64
  request DTO for images).
- Image adapters are text→image only: `gemini-image.adapter.ts:33-43`;
  `openrouter-image.adapter.ts:20-74`; `ImageGenerationRequest`
  (`image-generator.port.ts:5-15`) has no reference-image field.
- `book/v2` character continuity is prose only (`book.prompt.ts:76`); page
  `imagePrompt` mandatory ≤500 chars (`book.schema.ts:1-28`).
- Storage paths `users/{userId}/jobs/{jobId}/page-N.png`
  (`book-persistence.service.ts:213-220`); only paths persisted, signed URLs
  minted at read (`books.service.ts:115-133`), TTL 3600 s.
- `books` RLS on without public policies (`0002_books.sql:42-44`); bucket
  creation is manual today, not in migrations.
- Latest migration: `0018_student_reading_speed.sql`.

## Architecture

1. **Upload (adult)** → `POST /api/v1/protagonist-photos` (multipart) with
   `profileId` + consent fields. Validate size/mime/magic bytes, strip EXIF
   (GPS!), store privately at `users/{userId}/protagonists/{photoId}`, insert
   `protagonist_photos` row with `expires_at = now() + retention`.
2. **Traits + sheet** → vision analysis (existing text provider with image
   input) returns a validated `ProtagonistTraitsDto` (objective visible traits
   only; no ethnicity/age/gender inference, no names). Adult confirms/edits,
   then `POST /api/v1/protagonist-photos/:id/character-sheet` generates ONE
   stylized illustration (neutral background, no text) and stores it under
   `users/{userId}/profiles/{profileId}/character-sheet.png`. On success the
   original photo is deleted immediately (`delete_reason='sheet_created'`).
3. **Book generation** → wizard sends optional `protagonistPhotoId` (opaque
   uuid, never bytes). Server resolves the profile's character sheet + traits,
   uses new prompt `book/v3`, and passes the sheet as reference image to each
   page image call. `book_versions.story_config.protagonist` stores traits +
   sheet path + `source` (`photo-sheet` | `photo-traits` fallback) — paths only.
4. **Retention** → fail-closed read predicate (`deleted_at is null and
   expires_at > now()`) on every photo use; periodic sweeper (timer + Postgres
   advisory lock) removes expired objects and marks rows; on-demand delete
   endpoint; cascade on profile delete. Storage failure never marks deleted.
5. **Character sheet lifecycle** → belongs to the profile, replaced on
   regeneration (previous object removed), deleted when the profile is deleted;
   it is a synthetic illustration, not a photo, and survives the 24 h window.

## Contracts

### Endpoints (`/api/v1`, SupabaseAuthGuard, flag-gated)

- `POST /protagonist-photos` — multipart `photo` + `profileId` + `consentVersion`
  + `consentAccepted: true`; 201 `{ photoId, expiresAt, mimeType, sizeBytes }`;
  422 `VALIDATION_ERROR` (mime/size/consent/blank), 415 unsupported type.
- `GET /protagonist-photos/:id` — owner only; returns traits + status +
  `expiresAt`; never raw storage URL (signed preview URL short TTL optional).
- `PUT /protagonist-photos/:id/traits` — validated `ProtagonistTraitsDto`.
- `POST /protagonist-photos/:id/character-sheet` — generates sheet, returns
  `{ sheetPath, traits, source }`; deletes original on success.
- `DELETE /protagonist-photos/:id` — idempotent 204, removes object + marks.
- `POST /ai/books/generate` — DTO gains optional `protagonistPhotoId?: uuid`.

### `ProtagonistTraitsDto` (server-validated, `additionalProperties:false`)

`hairColor`, `hairStyle`, `skinTone`, `eyeColor`, `glasses`, `freckles`,
`assistiveDevices[]` (`wheelchair|walker|eyeglasses|hearingAid|other`),
`clothingHints`, `distinguishingFeatures` — each ≤80 chars, arrays ≤6; free
text never interpolated unvalidated into prompts.

### Error codes (AiError envelope)

`PROTAGONIST_PHOTO_EXPIRED` (410), `PROTAGONIST_PHOTO_NOT_FOUND` (404),
`PROTAGONIST_FEATURE_DISABLED` (404/503), plus existing `VALIDATION_ERROR`,
`PROVIDER_UNAVAILABLE`.

### Prompt `book/v3`

New versioned files (v2 untouched for audit). Root schema adds required
`characterBible` (≤500 chars); system prompt receives traits + instruction that
the character is a stylized illustrated child matching the reference sheet;
never photorealistic. Validator keeps style-present and page-count rules.

### Data model (migration `0019_protagonist_photos.sql`)

Table `public.protagonist_photos`: `id uuid pk`, `user_id uuid not null`,
`profile_id uuid not null`, `storage_path text not null`, `mime_type text not
null`, `size_bytes int not null`, `consent_version text not null`,
`consent_accepted_at timestamptz not null`, `traits jsonb`,
`sheet_path text`, `expires_at timestamptz not null`, `deleted_at timestamptz`,
`delete_reason text`, `deletion_attempts int not null default 0`, `created_at`,
`updated_at`. RLS ON, no public policies. Indexes `(user_id, profile_id)` and
partial `(expires_at) where deleted_at is null`.
Private buckets created in-migration (idempotent): `protagonist-photos`
(env `PROTAGONIST_PHOTO_BUCKET`).

### Env flags (`env.validation.ts`, existing pattern)

`PERSONALIZED_PROTAGONIST_ENABLED` (bool), `PROTAGONIST_PHOTO_MAX_BYTES`
(default 5 MiB), `PROTAGONIST_PHOTO_RETENTION_HOURS` (default 24, 1–168),
`PROTAGONIST_PHOTO_SWEEP_INTERVAL_SECONDS` (default 600), cross-field check:
enabled requires Supabase URL + service key.

## Acceptance criteria (S#)

- **S1 Upload seguro**: rejects wrong mime/size/over-limit/missing consent;
  validates magic bytes; strips EXIF/GPS before storage and before any provider
  call; stores privately; never exposes public URL; only the owner accesses it.
- **S2 Retención 24 h fail-closed**: `expires_at` set on upload; expired or
  deleted rows can never be read/used (even before sweep, even by id); sweeper
  removes objects and marks rows, retries on Storage failure and never marks a
  row deleted when the object removal failed; `DELETE` is idempotent; profile
  deletion removes its photos; fake-clock test proves the automatic deletion.
- **S3 Rasgos + hoja canónica**: traits validated by DTO; sheet generated once
  in stylized-illustration style (no photorealistic), neutral background, no
  text; on success the original photo is deleted immediately and its row marked
  `sheet_created`; regeneration replaces the old sheet object.
- **S4 Generación con protagonista**: `POST /ai/books/generate` accepts
  `protagonistPhotoId`; prompt `book/v3` emits `characterBible` and pages whose
  `imagePrompt` keeps the character constant; page image calls receive the sheet
  as reference when the provider supports it; unsupported provider falls back to
  traits-only and records `source='photo-traits'`; `story_config.protagonist`
  has traits + sheet path only; no photo bytes in `generation_jobs.request`,
  logs, idempotency or exports (book PDF/EPUB embeds only generated images).
- **S5 A11y UI**: adult screens (upload, preview, traits edit, generate sheet,
  retention notice "se borra el …", delete with confirmation) are keyboard and
  switch operable with ≥44 px targets and `aria-label`s; the student wizard adds
  a "Mi protagonista" option only when the profile has a ready sheet, operable
  with scan (pointerdown wins), text via `t()` in es-AR, retention text only on
  the adult screen.
- **S6 Contrato y flags**: flags declared and cross-validated; endpoint returns
  `PROTAGONIST_FEATURE_DISABLED` when off; Swagger documented; README env list
  updated (do not touch protected `.env.example` without owner plan).
- **S7 Regresiones**: existing text-only book flow byte-identical when
  `protagonistPhotoId` is absent (v2 path untouched); existing images/bucket
  behavior unchanged; full root + backend suites and lint/typecheck green.

## Edge cases

- Duplicate upload of the same photo → distinct ids, both expire.
- JPEG with GPS EXIF → stripped; PNG with text chunks → stripped.
- Unsupported format (HEIC) → clear 415 message, no partial row/object.
- Photo expires before sheet generation → 410 `PROTAGONIST_PHOTO_EXPIRED`.
- Sheet generation fails → no sheet stored, photo kept until expiry or manual
  delete, clear error surfaced.
- Book generation with a deleted/expired/other-user `protagonistPhotoId` → 410
  or 404 before any provider call.
- Profile soft-deleted or book deleted → related objects scheduled for removal;
  orphan sweep covers leftovers.
- Provider without reference-image support → documented fallback, no crash.

## File impact (expected)

Backend: new `protagonist-photos/` module (controller/service/repositories/
storage/dto), `ai/application/book-persistence.service.ts`,
`image-generator.port.ts`, both image adapters, `prompts/book/v3/*`,
`book-output.validator.ts`, `prompt-builder.service.ts`,
`generate-book-request.dto.ts`, `env.validation.ts`, `app.module.ts`,
`books/book-storage.port.ts` (or a dedicated photo storage port),
migration `0019_protagonist_photos.sql` (+ mirror in `backend/supabase`).
Frontend: `components/StudentEditor.tsx` (protagonista module),
`components/StudentApp.tsx` (wizard option), `services/backendProtagonist.ts`
(new), `services/bookGeneration.ts`, types.
Tests: unit + e2e for S1–S7 incl. fake-clock retention and EXIF assertions.

## Verification

Focused first (RED→GREEN per S#), then `npm run typecheck && npm run test &&
npm run build` (root) and `npm run typecheck && npm test && npm run lint`
(backend), migration + `check:supabase`. Independent verifier + native review
due (high risk items 1, 2, 3).
