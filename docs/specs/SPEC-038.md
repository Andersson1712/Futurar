# SPEC-038 — TypeScript 7.1 upgrade and wizard → prompt → book contract verification

- Status: **approved** (owner approved 2026-12-21; implemented on `feat/spec-038-ts71-book-contract`)
- Implementation: TS 7.1.2 root+backend (`@swc/jest`, `oxlint`); contract S2–S12 in validator/prompt/runner/persistence/jobs/idempotency; migration `0017_book_contract_tokens_atomic.sql`; frontend wizard options/defaults/dedication/idempotency and Playwright flow. Local checks: root typecheck + 221 unit + 65 e2e (1 skipped) + build + check:supabase; backend typecheck/build + 463 unit + 71 e2e + lint.
- Depends on: SPEC-008 (book persistence/images), SPEC-021 (profile defaults),
  SPEC-022 (dedications), SPEC-023B/C (wizard options), SPEC-037 (`book/v2`
  prompt, storybook reader, PDF dedication/render)
- Blocks: nothing known
- Branch (after approval): `feat/spec-038-ts71-book-contract` from `dev`
  (never commit to `main`/`dev`)
- Dependencies: **owner approval required**. New/changed:
  - TypeScript `~7.1.2` in root and `backend` (replaces `~5.8.2` / `^6.0.3`,
    locked 5.8.3 / 6.0.3)
  - backend test transform: `ts-jest` (peer `typescript <7`) replaced by
    `@swc/jest` + `@swc/core` (decorators metadata preserved)
  - backend lint: `typescript-eslint` 8.x (peer `typescript <6.1.0`) replaced
    by `oxlint`; remove ESLint/TS-ESLint stack
  - remove backend `@nestjs/cli`/`@nestjs/schematics`, `ts-loader`, `ts-node`,
    `tsconfig-paths` (they either bundle TS 6 or use the removed TS compiler
    API); `build`/`start` run project TS 7.1 + Node directly
  - no new runtime dependencies; no version invented.
- Version validation: Context7 MCP is not available in this session. Checked
  npm registry and the official TypeScript announcement: latest stable
  `typescript` is **7.1.2** (published 2026-12-17); `ts-loader@10.0.0` supports
  `>=7.1.2`, while `ts-jest@29.4.15` peer is `<7` and `typescript-eslint@8.77.0`
  peer is `<6.1.0`. `@swc/jest@0.2.39` and `oxlint@1.99.0` are the current
  stable lines.

## Verbatim owner request (L1)

> vamos a trabajar un cambio importante en el proyecto futurar el cual es que
> actualicemos el uso de typescript a lña version 7.1 para que optimicemos el
> uso de memoria y funcionamiento ademas de que verifiques los siguiente Te
> encargás de verificar y corregir, por API y por flujo real, que cada elección
> del wizard llegue al prompt y al libro final: - 5/10/15 páginas → cantidad
> exacta, numeradas, sin páginas vacías. - protagonista, escenario y misión
> aparecen en el contenido. - estilo elegido se refleja en el libro; si las
> imágenes están habilitadas, en el imagePrompt. - audiencia
> niño/adolescente/adulto → tono y moderación correctos; niño nunca recibe
> temas adultos. - dedicatoria: a quién, motivo y posición (inicio/fin); máx.
> 200; sin filtrar PII de más. - estructura personalizada se respeta;
> estructura vacía es válida. - si el request no trae tamaño/audiencia, usa los
> defaults del perfil; si no, medium/child. - output inválido → 502; contenido
> bloqueado → 422; no persiste a medias. - reintento con la misma
> Idempotency-Key → mismo job, un solo libro. - costo y tokens registrados.

## Objective

1. Run frontend and backend type-checking/build on TypeScript 7.1.2 (native
   compiler) to reduce memory/CPU vs TS 5.8/6.0, keeping CI green and replacing
   tools whose peer/API does not support TS 7 (ts-jest, typescript-eslint,
   Nest CLI compiler).
2. Make every wizard choice an enforceable, tested contract from the request
   through prompt construction, validation/moderation, persistence and the
   final book (API + real UI flow), fixing the gaps found in the audit:
   - `StudentApp` hardcodes `audience: 'child'` and uses localStorage
     `storySize` instead of profile defaults; wizard has no audience/dedication
     inputs.
   - validator does not enforce exact 5/10/15 pages, non-empty trimmed pages,
     protagonist/scenery/mission presence, style in `imagePrompt`, or exact
     request/audience/option propagation; input moderation omits style and
     dedication.
   - persistence saves `books` and `book_versions` in two non-transactional
     inserts and uploads images before save; failed version insert can leave an
     orphan `books` row/orphan images.
   - generation jobs have no token columns; Gemini does not report `cost_usd`;
     e2e does not assert token/cost rows on job+version.
   - frontend generates a new `Idempotency-Key` for every call, so client
     retries cannot replay.
3. Verify all of the above by API contract tests and by the real app flow
   (Playwright wizard → request → persisted/final book), not only unit mocks.

## Acceptance criteria (S#)

### S1 — TypeScript 7.1.2 across frontend and backend
- Root `typescript` = `~7.1.2`; backend `typescript` = `~7.1.2`;
  `package-lock.json` / `backend/package-lock.json` resolve 7.1.2.
- `npm run typecheck` (root) and backend `build` use the project TS 7.1.2
  binary, not Nest CLI's bundled TS 6. Root TS 7 diagnostics observed in the
  pre-check (9 lines) are fixed without weakening checks:
  `SettingsPanel.tsx:46`, `TeacherPanel.tsx:127` (nullable profile settings),
  `hooks/useInputDevice.ts:120,140,174` (event listener typing),
  `services/backendDesigns.test.ts:185`, `utils/messages.ts:293-294`,
  `utils/pdfGenerator.ts:41` (`"anonymous"`).
- Backend production build (`tsc -p tsconfig.build.json`) succeeds; backend
  dev script uses TS 7.1.2 compilation; unit/e2e tests use `@swc/jest` with
  `legacyDecorator` + `decoratorMetadata` so Nest DI still works; `lint` runs
  `oxlint`; `@nestjs/cli` TS 6 is no longer in the dependency tree.
- Commands pass: root `typecheck`, `test`, `build`, `test:e2e`,
  `check:supabase`; backend `build`, `test`, `test:e2e`, `lint`.
- Evidence for memory/perf: record wall time and max RSS of root/backend
  type-check/build before vs after (informational, not a hard gate).

### S2 — 5/10/15 pages: exact count, numbered, no empty pages
- `small=5`, `medium=10`, `large=15` (resolved `storySize`, request or profile
  default). Prompt uses the exact count and page word ranges.
- Output validator rejects with `INVALID_OUTPUT` → **502** when:
  `pages.length !== expected` (5/10/15), `pageNumber` is not exactly
  `1..N` in order, or `content.trim()` is empty. Title/dedication trim checks
  also reject whitespace-only values. No never-mutated stored data is kept.
- Final API book response/reader/PDF shows exactly those N story pages,
  numbered; optional dedication page is not counted among the N story pages.
- Tests: validator valid 5/10/15 and invalid wrong count/missing or duplicate
  number/empty page; API e2e per size; Playwright flow shows N numbered pages.

### S3 — Protagonist, scenery and mission appear in book content
- Prompt injects the three values verbatim and explicitly requires them in the
  story pages (not only title/dedication).
- Validator checks normalized presence (lowercase, no diacritics, collapsed
  whitespace) of each full value in the concatenated page `content`; missing
  any → `INVALID_OUTPUT` → **502** before persistence.
- Tests: prompt contains all three; validator accepts present and rejects each
  missing; e2e persisted book contains all three; Playwright flow displays them.

### S4 — Style reflects in book; present in `imagePrompt` when images enabled
- Style is injected verbatim into the story prompt, persisted in
  `book_versions.story_config.style`, and returned with the book config.
- When `BOOK_IMAGES_ENABLED=true`, prompt requires every `page.imagePrompt` to
  include the selected style; output validator requires non-empty trimmed
  `imagePrompt` and normalized style presence in every `imagePrompt`; missing →
  `INVALID_OUTPUT` → **502**. When images are disabled, style still reaches
  prompt/config and images are not generated.
- Tests: prompt builder with/without images; validator style-missing rejection;
  e2e with images enabled captures image-prompt inputs containing the style;
  real-flow sample/stub verifies style-appropriate output.

### S5 — Audience tone/moderation; child never gets adult themes
- Resolved audience (`child|teen|adult`) selects prompt tone guidance and
  moderation list; request content moderation covers all user text fields
  (`protagonist`, `scenery`, `mission`, `style`, `customStructure`,
  `dedication.to`, `dedication.reason`).
- Blocked content in request **or** generated output returns **422**
  `CONTENT_BLOCKED` (source of error mapped consistently). `child` rejects
  adult/horror/violence themes per expanded list; `teen` rejects explicit adult
  themes; `adult` allows adult framing but still blocks prohibited content.
- Tests: per-audience prompt tone assertions; blocked term in request → 422,
  no job/book; blocked term in AI output → 422, no book persisted; audience
  change changes moderation outcome (`child` blocked, `adult` allowed for the
  same benign-for-adult term); e2e and Playwright flow per audience.

### S6 — Dedication: to, reason, position (start/end), max 200, no excess PII
- Wizard has optional dedication inputs (`to`, `reason`/motivo, `position`
  start/end) with accessible labels, max 200 on reason; request DTO validates
  the same (existing `to` max 80, `reason` max 200, `position` enum).
- Dedication is sent to prompt with all three fields; persistence stores the
  authoritative user dedication in `books.dedication_to/reason/position` and in
  the final book payload/reader/PDF at the requested position (`inicio` before
  story pages, `fin` after), not replacing it with model-invented text.
- Empty/omitted dedication is valid (no dedication page). Output dedication, if
  present, must be non-empty trimmed and ≤200; invalid → 502/422 as applicable.
- PII boundary: only user-authored `to`/`reason` are interpolated; profile
  email/id, teacher identity, contact list, and auth metadata are never added
  to prompt, logs, errors, audit or response. User dedication text is not
  silently truncated/altered beyond length/moderation validation.
- Tests: request→prompt→stored book/columns→reader/PDF position; rate limit
  200 boundary; empty dedication; PII non-leak assertions in logs/responses.

### S7 — Custom structure respected; empty structure valid
- Non-blank `customStructure` (≤500) is sent verbatim to the prompt as the
  required story structure; persisted in `story_config` for the final book.
- Empty, whitespace-only, or omitted `customStructure` is valid (no 400) and
  falls back to the default arc prompt.
- Tests: prompt includes exact non-empty structure; empty/blank request is
  accepted and prompt equals default arc; e2e/flow shows custom structure not
  rejected and persisted; output still passes page-count/option checks.

### S8 — Defaults: profile settings, else medium/child
- Resolution order: request field > profile `book_story_size`/`book_audience`
  > `medium`/`child`. Applies before prompt, validator, moderation and
  persistence; resolved values are stored in `story_config`.
- Profile absent, profile settings missing/null, or request omitting both
  fields resolve to `medium`/`child`. Explicit request values override profile.
- Frontend stops hardcoding `audience: 'child'` and stops overriding profile
  defaults with stale localStorage; it initializes wizard size/audience from
  the selected profile and sends only actual choices/omits untouched fields so
  backend defaulting is exercised.
- Tests: all combinations in `GenerationRunner` unit/e2e: no request fields +
  profile `small/adult` → small/adult; no profile/fields → medium/child;
  explicit large/teen overrides profile; prompt/validator/persisted config use
  resolved values.

### S9 — Invalid output → 502; blocked content → 422; no partial persistence
- Mapping: schema/option/page/empty/style/option presence violations →
  `INVALID_OUTPUT` **502**; moderation violations (input or output) →
  `CONTENT_BLOCKED` **422**; schema/DTO validation errors stay 400; key reuse
  with different body stays 409 `IDEMPOTENCY_KEY_REUSED`.
- Validation/moderation runs before any image upload or DB write; failed job
  records error, zero book/book_version rows persisted, zero new images.
- Atomic DB save: new migration adds an atomic RPC/transaction creating
  `books` + `book_versions` together (with `generation_job_id` uniqueness
  returning the existing book on replay); on failure no partial book/version.
  If DB save fails after image upload, uploaded objects are cleaned up
  best-effort. In-memory repo preserves same atomic outcome.
- Tests: unit/e2e failure injection on second insert leaves no book/version;
  invalid/blocked e2e store zero books and zero image writes; replayed job
  returns one book; migration/function assertions in repository tests.

### S10 — Retry with same Idempotency-Key → same job, one book
- API: same user + same `Idempotency-Key` + same body (including concurrent
  retry) replays the same job id/status/body and creates one job and one book;
  different body with same key → 409.
- Frontend: `bookGeneration` retains the key for retries of the identical
  request (network failure/retry) and rotates it only when payload changes or
  a new generation starts; send/poll retry tests cover key reuse.
- Tests: backend e2e duplicate POSTs (sequential and concurrent) → same
  `jobId`, job count 1, book count 1; frontend service + Playwright retry test.

### S11 — Cost and tokens recorded
- Every generation persists `inputTokens` and `outputTokens` on the generation
  job (new migration columns) and on `book_versions` audit; provider-reported
  cost (text + image when enabled) is aggregated into `cost_usd` on job and
  version. If a provider reports no monetary cost (Gemini), `cost_usd` is
  stored as explicit `null` — no fabricated price. OpenRouter e2e asserts
  numeric cost and token values persisted on both job and version.
- Tests: Gemini token-only case (`costUsd null`, tokens >0); OpenRouter
  cost+tokens; job repository read/write; persistence audit assertion; API
  response does not expose secrets/keys.

### S12 — Verification by API and real flow
- API verification: expanded Supertest e2e over real `AppModule` (in-memory
  repos, deterministic provider stub) asserting request → captured prompt →
  validated/persisted book/job for every requirement S2–S11.
- Real flow verification: Playwright e2e drives the actual wizard UI with
  choices (size, audience, protagonist/scenery/mission/style, images on/off,
  custom structure, dedication) and asserts the outgoing request body plus
  final rendered book (N numbered pages, dedication at start/end, options
  visible). Also run the documented local stack/browser smoke when
  credentials/stack are available; if real Gemini keys are absent, report the
  real-provider smoke as pending credential boundary, never fake it.
- Existing checks remain green; test-first RED/GREEN evidence recorded in final
  report for each new behavior.

## Contracts

### `POST /api/v1/ai/books/generate`
- Request body unchanged required fields: `protagonist` (≤120),
  `scenery` (≤120), `mission` (≤200), `style` (≤80); optional `storySize`
  (`small|medium|large`), `audience` (`child|teen|adult`), `customStructure`
  (≤500, blank valid), `dedication` `{to: ≤80, reason?: ≤200, position:
  start|end}`, `profileId` UUID.
- Response 202 job acceptance; final book response includes resolved config
  (protagonist/scenery/mission/style/storySize/audience/customStructure),
  pages exactly N with `pageNumber` 1..N, content/imagePrompt, dedication
  `{to, reason, position}` and image URLs only when images enabled.
- Error envelope/codes: 400 DTO validation; 409 `IDEMPOTENCY_KEY_REUSED`;
  422 `CONTENT_BLOCKED`; 502 `INVALID_OUTPUT`; existing auth/rate limits kept.
- Idempotency scope remains `userId:key` + body hash.

### Profile defaults
- `GET /profiles/:id/options` / profile record continues exposing
  `book_story_size` (`small|medium|large`, default `medium`) and
  `book_audience` (`child|teen|adult`, default `child`); server resolution is
  authoritative.

### Persistence / migration
- New migration (next number after 0016, expected `0017`) adds:
  `generation_jobs.input_tokens`, `generation_jobs.output_tokens` and
  atomic book+version save function; no breaking change to existing rows
  (nullable columns, backward-compatible RPC return).
- `book_versions.story_config` includes all resolved wizard fields plus
  `customStructure`; `books` continues storing dedication columns.

### Wizard UI
- es-AR strings added to `utils/messages.ts`; no hardcoded copy.
- Accessibility preserved: 44×44 targets, visible focus, switch scanning via
  existing FocusStage/pointerdown rules, labels/aria, reduced motion; no
  business logic in render components; UI calls existing services.

## Edge cases
- `small/medium/large` with exact 5/10/15; wrong count from model → 502.
- Whitespace-only title/page/content/dedication; page numbers 0/duplicate/
  gap/out-of-order; extra pages; empty pages array.
- Protagonist/scenery/mission with accents/case/extra spaces; missing one →
  502.
- Style with images disabled vs enabled; blank `imagePrompt`; style missing
  from `imagePrompt` only fails when images enabled.
- Child + adult term in protagonist/style/dedication → 422 before job;
  generated output containing blocked term → 422 and no book.
- Dedication reason exactly 200 chars; >200 → 400; blank to/reason; position
  start vs end; no dedication.
- `customStructure` empty string/whitespace/spaces only vs 500 chars.
- Profile missing / settings null / storySize omitted / audience omitted /
  explicit overrides; local profile switch clears stale settings.
- Same key concurrent retry; same key different payload; failed job replay;
  DB second insert failure; image upload partial failure cleanup.
- Provider returns tokens without cost; provider returns cost without tokens;
  both shapes handled; no secret leakage.

## File impact (expected)
- Frontend: `package.json`, `package-lock.json`, `tsconfig.json`, fixes in
  `components/SettingsPanel.tsx`, `components/TeacherPanel.tsx`,
  `hooks/useInputDevice.ts`, `services/backendDesigns.test.ts`,
  `utils/messages.ts`; wizard/flow: `components/StudentApp.tsx`,
  `components/GlobalConfigModal.tsx`, `utils/storySettings.ts`, `types.ts`,
  `services/bookGeneration.ts`, `services/backendProfiles.ts`, UI/PDF/reader
  mapping tests.
- Backend tooling: `backend/package.json`, `backend/package-lock.json`,
  `backend/tsconfig*.json` if needed, `backend/test/jest-e2e.json`, Jest config
  in package.json, lint config replacement, `backend/scripts` only if needed.
- Backend logic: `backend/src/ai/application/{generation-runner.ts,
  book-output.validator.ts, book-persistence.service.ts,
  prompt-builder.service.ts}`, `backend/src/ai/prompts/book/v2/book.prompt.ts`,
  `backend/src/ai/dto/*`, `backend/src/books/{books.service.ts,book.repository.ts,
  supabase-book.repository.ts,dto/book.dto.ts}`, `backend/src/jobs/*`,
  `backend/supabase/migrations/0017_*.sql`, error mapping/tests.
- Tests/docs: backend unit + e2e specs, frontend Vitest + Playwright specs,
  spec/implementation notes; update `MEMORY.md` (<50 lines) and ODD task file
  after approval.

## Verification plan
1. Implement test-first per S#; observe RED then GREEN.
2. Run root: `npm run typecheck`, `npm run test`, `npm run build`,
   `npm run test:e2e`, `npm run check:supabase`.
3. Run backend: `npm run build`, `npm test`, `npm run test:e2e`, `npm run lint`.
4. Run dedicated API e2e + Playwright wizard→book flow; capture request,
   prompt/model input, persisted book/job, tokens/cost.
5. Measure TS 7.1.2 typecheck/build wall time + max RSS vs baseline.
6. Local real-stack smoke where environment/credentials allow; otherwise
   report exact credential boundary and keep automated gates green.
