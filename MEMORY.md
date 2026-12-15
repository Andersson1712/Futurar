# MEMORY.md

> Living memory for agents. Read first, update last. Prune obsolete content; keep under ~50 lines.

## Current State
- MVP: accessible creation of digital products (books, designs) for severe motor disabilities, switch or direct input. Frontend AI removed (SPEC-001); generation gated by `AI_ENDPOINTS_ENABLED` until the key is rotated.
- SPEC-002→033 done: Nest 12 backend (/api/v1, jobs/SSE, persistence), frontend via backend, a11y, tests+CI, encrypted keys, profiles, contacts/dedications/favorites (books only), actions catalog+quotas, docs, observability, mocked E2E, designs vertical, OpenRouter.
- Pending: legacy `stories`/`usage_sessions` read-only (no migration SPEC); `main` 44 commits behind `dev`; designs lack dedication/favorites (SPEC-029D proposed).

## Architecture Decisions
- Nest backend is the single source of truth for AI and data; the frontend uses Supabase Auth only. Ports `src/ai/domain/ports`, adapters `…/gemini` + `…/openrouter`.
- /api/v1 + Swagger (off in prod); AiError envelope; Idempotency-Key; SSE with header auth; `check:supabase` blocks new direct Supabase imports.
- `QUEUE_DRIVER=inline|bullmq` (bullmq with `REDIS_URL`); jobs in Supabase with in-memory fallback; retries 3× exponential + circuit breaker.
- Books/designs in `books`/`book_versions` + `designs`/`design_versions` (idempotent by job id, per-version audit, soft delete); images optional in a private bucket, signed URLs on read.
- Frontend `backendApi` (JWT refresh/retry) + `bookGeneration`/`backendDesigns` (SSE + polling); library merges backend books/designs with legacy `stories` read-only (no duplicate saves).
- Prompts versioned (`book/v1`, `design/v1`, 5/10/15 pages, audience, dedication); output validated/moderated/limited.
- NestJS 12 + TS 6 (ESM/require(esm)); Jest needs NODE_OPTIONS=--experimental-vm-modules. UI es-AR, código/commits EN; SDD; a11y WCAG 2.2 AA.
- Integration branch `dev`; feature branch from dev + PR to dev; `main` frozen/protected (1 review, linear, squash-only); legacy backup `dev-legacy-backup`.

## Learnings / Edge Cases
- TS 6: explicit `rootDir`/`types`, no `baseUrl`, `import type` in decorated signatures (TS1272).
- Swagger before app.listen; BullMQ needs Redis ping + `maxRetriesPerRequest: null`; raw bullmq.
- Supabase JS is untyped here: cast responses; storage paths use the job id; signed URLs never persisted.
- Gemini TTS lacks es-AR (default es-419); models gemini-3.8-flash / gemini-3.1-flash-image / gemini-3.8-flash-tts.
- Input contract: pointerdown on `[data-option]` wins over scan focus; never act on release. Rule: student decisions are accessibility-first (scan stops, deterministic timing, semantic pages, loud config errors); page changes show + speak `Página X de Y` (aria-live).
- Scroll: vertical scroll allowed (`overflow-x` only, `pan-y`, dvh, `safe-center`); never global `overflow: hidden`.
- Menus/modals: trapped dialog + backdrop (`isModalOpen` pauses grids); capture-phase keydown.
- Autosave: `futurar_progress_v1` per student (whitelisted steps, empty config valid); clears on profile switch/new story/logout.
- A11y per profile: `student_settings` (0003) seeds ScanSettings; `<html>` gets font/line/uppercase/bold; voice es-AR→es-US; reduced-motion/contrast CSS.
- A11y audit: axe-core in Vitest (color-contrast off in jsdom) + `utils/contrast` ratios; `useDialogA11y` for dialogs; declaration in `docs/accessibility/`.
- CI (SPEC-019/024): `.github/workflows/ci.yml` (frontend/e2e/backend + commitlint, Node 24; actions v7); `dev`/`main` protected (4 checks, linear; main 1 review), squash-only + auto-delete; husky+commitlint; `scripts/github-governance.sh`; PR/issue templates; MSW 2.x, coverage floor 36/35/33/37, E2E mocks Supabase+Nest, i18n `t()`.
- Credentials: `ai_credentials` + AES-256-GCM (`AI_SECRETS_MASTER_KEY`, base64 32B); async tenant-aware SecretProvider (DB → env); clients cached by key hash; `AI_CREDENTIALS_ENABLED` false by default; API returns metadata only.
- Profiles (SPEC-021): `ProfilesModule` CRUD scoped by JWT teacher, soft delete, `PUT /settings`, read-only `GET /options`; generation defaults from `book_story_size`/`book_audience`.
- Contacts/dedications (SPEC-022): `profile_contacts` (1:N, cascade); book-level `dedication_to/reason/position` + `is_favorite`; reader modal uses contacts, PDF prefills; legacy `stories` read-only.
- Actions catalog (SPEC-023/023B/023C): `actions → action_options → action_option_items`; per-profile enablement, quotas (`max_enabled`, `max_per_page`) → 422 `LIMIT_EXCEEDED`; new teachers seed 79 intro items; wizard pages by level.
- Docs (SPEC-025): README EN/ES, CONTRIBUTING/SECURITY/CODE_OF_CONDUCT, 6 ADRs, guides; drift corregido 2026-12-14: README/README.es/architecture ya dicen Gemini + OpenRouter y migraciones 0000→0011, con los módulos `designs` y `presentations`.
- Supabase MCP self-hosted: project `opencode.json` uses V2 `mcp.servers.supabase` (`oauth:false`, `protocol:legacy`); Kong `/mcp` denies by default (403) and self-hosted MCP has no OAuth (use Kong ip-restriction + SSH tunnel); Supabase skills installed in `.agents/skills` with `skills-lock.json`.

## Next Steps
- [!] Owner: rotate Gemini key; apply 0010; `AI_SECRETS_MASTER_KEY`; `book-images` bucket (+designs prefix); `LOG_LEVEL=info`; privacy review before `OPENROUTER_ENABLED=true` outside dev.
- [ ] Add `DESIGN_ENDPOINTS_ENABLED`/`DESIGN_IMAGES_ENABLED`/`PRESENTATION_ENDPOINTS_ENABLED`/`OPENROUTER_ENABLED`/`LOG_LEVEL` to `backend/.env.example` — blocked by the sensitive-path guard; needs an explicit owner plan.
- [ ] PR #39 (dev→main) and #59 (docs/dev-onboarding): green+mergeable, awaiting review/merge.
- [ ] Decide + spec designs dedication/favorites (SPEC-029D) so the purpose holds beyond books.
- [ ] SPEC-029B presentaciones approved 2026-11-23 and **implemented** on `feat/spec-029b-presentations` (backend pipeline + API + `0011`, reader, wizard, library, e2e) plus the docs-debt commit; pending PR/merge and the owner applying `0011` + `PRESENTATION_ENDPOINTS_ENABLED`; then 029C, 031 export, 030 TTS es-AR, 032, 033B/C; 026 paused.
