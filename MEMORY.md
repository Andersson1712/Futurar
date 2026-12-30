# MEMORY.md

> Living memory for agents. Read first, update last. Prune obsolete content; keep under ~50 lines.

## Current State
- MVP: accessible creation for severe motor disabilities, switch or direct input; frontend AI REMOVED (SPEC-001), generation gated by `AI_ENDPOINTS_ENABLED` until key rotation.
- SPEC-002→036 done (Nest 12 AI backend, jobs/SSE, persistence, a11y, tests/CI, encrypted keys, profiles/contacts, actions/limits, 4 verticals, exports, OpenRouter, teacher identity, per-student columns/modules, provider/model/TTS + narration, FocusStage).
- SPEC-037 done (`feat/spec-037-book-experience`, unmerged). SPEC-038/039 implemented on `feat/spec-038-ts71-book-contract`: TS 7.1.2 root+backend; atomic book contract (5/10/15 pages, options/style/audience/dedication/defaults validation, 502/422, idempotency, tokens/cost, migration 0017); mobile-first UI container queries/transitions + Playwright mobile/screenshots. Local: root typecheck + 221 unit + 65 e2e (1 skipped) + build + check:supabase; backend typecheck/build + 463 unit + 71 e2e + lint.

## Architecture Decisions
- Nest backend owns AI/data; frontend uses Supabase Auth only. Ports `src/ai/domain/ports`, adapters `…/gemini`/`…/openrouter`.
- Teacher identity DB-owned (SPEC-034, trigger migration 0015); RLS OFF on `teachers`/`stories`/`usage_sessions` by owner decision.
- `/api/v1` + Swagger (off in prod); AiError envelope; Idempotency-Key; SSE with header auth; `check:supabase` blocks imports and `.from(`/`.rpc(`.
- `QUEUE_DRIVER=inline|bullmq` (bullmq + `REDIS_URL`); jobs in Supabase with in-memory fallback; retries 3× exponential + circuit breaker.
- Books in `books`/`book_versions` (atomic `save_book_with_version` RPC migration 0017, idempotent by job id, audit tokens/cost, soft delete); images optional in private `book-images` bucket when `BOOK_IMAGES_ENABLED=true`, signed on read.
- Frontend `backendApi` + `bookGeneration` (SSE/poll); library merges backend books (legacy stories read-only). `Story`/`StoryConfig`/`progressStore` carry optional `StoryPage[]`; `bookMappers` keeps backend pages; `utils/bookPages` normalizes + legacy fallback.
- Prompts versioned: current `book/v2` (arc, character bible, mandatory 500-char `imagePrompt`; v1 kept for audit); images 4:3 / 2K, tenant/vertical routed, fail-soft. `utils/pdfGenerator` renders cover + dedication + real pages/images.
- StoryDetail uses `FocusStage`; `StoryReader` storybook (cover open, page turns, paper pages, image fallback, `Página X de Y` aria-live/speech); CSS in `index.html` is mobile-first with named container queries, safe areas, 44px targets, transform/opacity motion, reduced-motion/contrast fallbacks.
- NestJS 12 + TS 7.1.2 (ESM; backend build `tsc -p tsconfig.build.json`, Jest via `@swc/jest` decorators metadata, lint `oxlint`; root `tsc --noEmit` strict). UI es-AR; SDD; a11y WCAG 2.2 AA.
- Integration `dev`; feature branch from dev + PR to dev; `main` frozen/protected. No commit directly to main/dev.

## Learnings / Edge Cases
- TS 7.1.2: strict checks by default; native compiler ~8-12× faster and ~4-5× less memory vs TS 5.8/6.0.3. `ts-jest`/`typescript-eslint`/Nest CLI bundle TS6 incompatible — use `@swc/jest` + `oxlint` + direct `tsc`. Swagger needs `app.listen` order; raw bullmq needs Redis ping + `maxRetriesPerRequest: null`.
- Supabase JS untyped here: cast responses; storage paths use job id; signed URLs never persisted.
- Gemini TTS lacks es-AR (default es-419); models gemini-3.8-flash / gemini-3.1-flash-image / gemini-3.8-flash-tts.
- Dialog a11y: `useDialogA11y` reads `onClose` via ref (inline callbacks safe, typing never steals focus) + optional `initialFocusRef`; scan paused while dialogs open.
- Input contract: pointerdown on pressed option wins over scan focus; never act on release; keyboard/programmatic click detail 0 allowed. Page changes always show + speak `Página X de Y` (aria-live).
- Scroll: vertical allowed (`overflow-x` only, `pan-y`, dvh, `safe-center`); never global `overflow: hidden`. Menus/modals trapped + backdrop (`isModalOpen` pauses grids).
- Autosave `futurar_progress_v1` per student (whitelisted steps/pages); clears on profile switch/new story/logout.
- A11y per profile: `student_settings` (0003) seeds ScanSettings; `<html>` font/line/uppercase/bold; voice es-AR→es-US; reduced-motion/contrast CSS; axe-core in Vitest + `utils/contrast`; `useDialogA11y`.
- CI `.github/workflows/ci.yml` (frontend/e2e/backend + commitlint, Node 24); `dev`/`main` protected; `scripts/github-governance.sh`; no husky; MSW 2.x; coverage floor 36/35/33/37; i18n `t()`.
- Backend e2e: export `AI_ENDPOINTS_ENABLED=true`, mock GEMINI/OPENROUTER keys, SUPABASE_URL/SERVICE_KEY in shell BEFORE Node (`ConfigModule` snapshots at import); `npx jest --config ./test/jest-e2e.json --runInBand`.
- Credentials: `ai_credentials` + AES-256-GCM (`AI_SECRETS_MASTER_KEY`); async tenant SecretProvider (DB→env); clients cached by key hash; `AI_CREDENTIALS_ENABLED` default false; metadata only returned; provider-aware per secret (SPEC-033D).
- Profiles (SPEC-021): CRUD scoped by JWT teacher, soft delete, `PUT /settings`, `GET /options`; defaults from `book_story_size`/`book_audience`; frontend via `backendProfiles`.
- Contacts/dedications (SPEC-022): `profile_contacts`; book `dedication_to/reason/position` + `is_favorite`; PUT/DELETE `/books/:id/dedication`, PUT `/books/:id/favorite`; reader/detail modals use contacts; legacy read-only.
- Actions (SPEC-023/023B): catalog + per-profile options; `GET /profiles/:id/options`; limits 422 `LIMIT_EXCEEDED`; wizard pages via `utils/optionPages`.
- Docs (SPEC-025): README EN/ES, CONTRIBUTING/SECURITY/COC, ADRs, guides; README says Gemini+OpenRouter, migrations 0000→0016, real modules/flags.
- Backend books have structured pages (no `CAPÍTULO` markers); never split them as chapters — use `pages` / `parseStoryPages`.

- Student reader fixes (feat/student-reader-fixes): wizard step 5 asks only dedication (student contacts from `/profiles/:id/contacts`; size/audience from profile); StoryDetails Guardar replaced by favorite toggle; StoryReader shows only Salir + dynamic Abrir/Leer/Pausar/Reanudar, highlights spoken words (audio timeupdate or speech boundary), smooth 920ms page turn, mutes assistant while reading; per-student `book_reading_speed` (slow/normal/fast, migration 0018) drives audio playbackRate and speech rate. Design proposals in `design/book-reader/` (chosen: 01-libro-abierto-cercano).
- Reading speed API field: `bookReadingSpeed` in profile settings DTO/payload; DB column `student_settings.book_reading_speed` default 'normal'.
- SPEC-040 done (entregado en cadena de PRs apilados a `dev`: protección, generación, frontend, docs; revisión nativa aprobada en 3 linajes, 19 hallazgos informativos como follow-ups): foto del protagonista subida por el adulto en el perfil → rasgos validados (visión) + hoja de personaje ilustrada (estilizada, nunca fotorrealista); retención 24 h fail-closed + barrido con claim atómico; `DELETE` y cascada de perfil; prompt `book/v3` con `characterBible` + imagen de referencia (Gemini sí, OpenRouter fallback `photo-traits`); `story_config.protagonist` solo paths/rasgos; strip EXIF manual (JPEG/PNG/WEBP) sin dependencias. Backend `protagonist-photos` + frontend `backendProtagonist`/panel en StudentEditor/opción "Mi protagonista"; migración 0019 (tabla + buckets privados).

## Next Steps
- [ ] Owner: rotate key; create private `book-images` bucket + set `BOOK_IMAGES_ENABLED=true` in prod (needed for page illustrations; existing books not retroactive); `AI_SECRETS_MASTER_KEY`; `LOG_LEVEL=info`; apply migrations 0011+0012+0015+0016+0017 on non-local DBs.
- [x] SPEC-029B/C, 032, 031, 031B, 033D, 033B, 034, 035, FocusStage, 036 merged. SPEC-037/038/039 implemented locally; PR to `dev` pending.
- [ ] Deuda: `backend/.env.example` missing per-vertical flags/`OPENROUTER_ENABLED`/`LOG_LEVEL` — blocked by sensitive-path guard; owner plan needed; real list in `env.validation.ts`.
- Local stack (Linux): supabase CLI 3.6.0 in `supabase/` (API 54321, DB 54322, Studio 54323, Mailpit 54324), migrations 0000→0017; `.env` point local; teacher dev.test@futurar.local.
- Local env (Windows, outdated): POSIX `NODE_OPTIONS=` in scripts breaks cmd.exe (set `$env:NODE_OPTIONS` + `npx jest`); `ms-playwright` empty (`npx playwright install chromium`); `e2e/student-entry.spec.ts:33` spinner timeout is flaky.
