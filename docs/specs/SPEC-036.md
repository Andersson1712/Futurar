# SPEC-036 — Per-teacher AI provider, model and TTS selection + OpenRouter key UI

- Status: **approved** (owner approved 2026-12-17; TTS consumer flow decided
  the same day: read-aloud of the book)
- Phase: 9 / EPIC 9.5
- Depends on: SPEC-033 (OpenRouter allowlist), SPEC-033B (per-teacher model
  picker), SPEC-033D (provider-aware secret resolution), SPEC-020 (encrypted
  credentials)
- Blocks: nothing known
- Branch: `feat/spec-036-provider-models` (from `dev` at dea2d75, after SPEC-035
  merged as #62) — resolves the O3 open point of the first draft.

## Objective

Make the teacher settings panel match reality: let a teacher (1) store and
rotate **both** provider keys (Gemini and OpenRouter), (2) choose, per
modality, **which provider and which model** the generations use — text,
images and TTS — including the TTS voice and language, and (3) pick Gemini
models from the catalog the Gemini API **actually offers today**, discovered
live instead of read from a hardcoded list.

## Why

The owner reported: the settings panel only asks for a Gemini API key and
never for an OpenRouter key, and there is no way to pick the model used for
images, text or TTS. The backend already accepts an OpenRouter credential and
already has a curated model picker for text and images, but the frontend
hardcodes Gemini for the key and hides the pickers unless OpenRouter is on;
TTS has no preference at all. The owner also required (verbatim): *"quiero
que me muestre los modelos disponibles de gemini y no solo unos fijos para
poder alternar"* — a fixed Gemini list goes stale and hides models the key can
use. The result today is a panel that looks like a Gemini-only product and
leaves the teacher with no control over model quality or cost.

## Current behavior (audit)

- `components/ApiKeyPanel.tsx:47,62` hardcode `'gemini'` for save and revoke.
  The backend already accepts `gemini` and `openrouter`
  (`backend/src/ai/secrets/credential.repository.ts:5-6`; migration 0010
  widens the check constraint).
- `components/AiModelPanel.tsx:99-106` renders the picker only when
  `catalog.openRouterEnabled === true`; it has text and image `<select>`s
  (`:108-149`) and no TTS control.
- Catalog is OpenRouter-only: `OPENROUTER_KNOWN_TEXT_MODELS` (1 slug) and
  `OPENROUTER_KNOWN_IMAGE_MODELS` (3 slugs) in
  `backend/src/ai/infrastructure/openrouter/openrouter.config.ts:28-34`; Gemini
  has no catalog at all beyond `GEMINI_DEFAULTS` in
  `backend/src/ai/infrastructure/gemini/gemini.config.ts`.
- Provider is bound once at boot (`backend/src/ai/ai.module.ts:193-217`):
  `TEXT_GENERATOR`/`IMAGE_GENERATOR` pick OpenRouter when `OPENROUTER_ENABLED`
  is on, else Gemini; `TTS_GENERATOR` is always `GeminiTtsAdapter`.
- Ports carry `tenantId` and `vertical` but no `model`
  (`domain/ports/text-generator.port.ts`, `image-generator.port.ts`); the TTS
  port has `voiceName`/`languageCode`/`tenantId` and no `model`
  (`domain/ports/tts.port.ts`).
- Gemini adapters resolve the model from env only
  (`AI_MODEL_TEXT`, `AI_MODEL_IMAGE`, `AI_MODEL_TTS`); OpenRouter adapters
  call `ModelSelectionService.resolveText/resolveImage`.
- `@google/genai` ^2.25.0 is already a dependency and its installed typings
  expose `ai.models.list(params?): Promise<Pager<Model>>`
  (`node_modules/@google/genai/dist/genai.d.ts:11988`) — live discovery needs
  no new dependency.
- Storage `teacher_ai_settings` has only `text_model` and `image_model`
  (migration `0014_teacher_ai_settings.sql`; repository
  `application/teacher-ai-settings.repository.ts:14-32`).
- `TTS_GENERATOR` is provided and exported (`ai.module.ts:217,443`) but no
  service in `backend/src` consumes it (grep: only the module and the adapter
  itself). The TTS preference therefore has **no runtime consumer today** —
  see AC-10 and the open point O2.

## Decisions

- **D1 Provider per modality, stored per teacher.** Add
  `text_provider`, `image_provider` to `teacher_ai_settings` (nullable,
  `check (… in ('gemini','openrouter'))`). TTS provider stays Gemini: no
  other TTS provider exists and no code is written for a value nothing reads.
  Alternative: a jsonb preferences column — rejected, the current table is
  already flat and auditable.
- **D2 `OPENROUTER_ENABLED` remains an owner privacy gate.** Even with a
  stored OpenRouter key, OpenRouter is only *selectable* when the backend
  flag is on (`openrouter.config.ts` privacy comment). When it is off the
  catalog reports OpenRouter as unavailable with reason `flag_disabled` and a
  `PUT` choosing it is rejected (`422 PROVIDER_DISABLED`); an already stored
  OpenRouter preference falls back to Gemini **with a warning** at resolve
  time (the owner's flag must not brick a teacher's generations).
- **D3 Catalog is provider-aware and reports availability.** `GET /ai/models`
  returns per modality the model slugs of each provider, plus per-provider
  availability computed from the flag, `SecretProvider` presence and discovery
  state (never the key itself): `ready` | `missing_key` | `unreadable_key` |
  `flag_disabled` | `list_failed`. `unreadable_key` keeps the SPEC-033D
  loud-failure rule visible instead of pretending the key is absent.
- **D4 Validation and failure mode.** A chosen OpenRouter model must be in the
  curated OpenRouter allowlist (SPEC-033 privacy gate, unchanged); a chosen
  Gemini model must be in the **live discovered** Gemini catalog of the
  current request. Unknown provider → `422 INVALID_PROVIDER`; unknown slug →
  `422 INVALID_MODEL`; disabled OpenRouter → `422 PROVIDER_DISABLED`; a
  Gemini slug submitted while discovery is unavailable and there is no cached
  list → `503 CATALOG_UNAVAILABLE`. Every rejection leaves the stored row
  unchanged. Saving a provider whose key is missing is **allowed** (the panel
  is where the key gets added). At generation time a stored preference whose
  provider has no usable key fails **loudly**; it never silently switches
  vendor with children's content.
- **D5 Live Gemini model discovery (replaces the first draft's curated Gemini
  catalogs).**
  - New `GeminiModelCatalogService` calls `ai.models.list()` through the
    existing tenant-aware `GeminiClientProvider` (teacher key first, env
    fallback — SPEC-033D rules, same resolution as the adapters), walks every
    page, turns `Model.name` (`models/<slug>`) into `<slug>`, and classifies
    each model into `text`, `image` or `tts` using the capability metadata the
    installed `@google/genai` 2.25 exposes (fields confirmed against the SDK
    typings during implementation; non-generative entries such as embeddings
    are dropped). `gemini.config.ts` holds **no** hardcoded Gemini model list;
    `GEMINI_DEFAULTS` stays only as the deployment default/fallback slugs.
  - Results are cached in memory per Gemini key hash for 10 minutes (TTL
    constant), storing slugs only, never key bytes; saving or revoking the
    Gemini credential invalidates the entry. If a refresh fails while a
    previous list exists, the previous list is served and a warning is logged;
    if there is none, Gemini availability is `list_failed` with empty lists —
    the backend never invents a Gemini catalog.
  - TTS voices and languages are not part of `models.list`: they are constants
    `GEMINI_TTS_VOICES` / `GEMINI_TTS_LANGUAGES` in `gemini.config.ts`, seeded
    with the values already pinned (`Kore`, `es-419`) and extended only from
    the official Gemini speech-generation documentation confirmed at
    implementation time. `es-AR` is not offered (Gemini TTS lacks it per
    `MEMORY.md`).
  - OpenRouter keeps the SPEC-033 curated allowlist (privacy/cost gate);
    extending live discovery to OpenRouter needs its own privacy review and is
    out of scope.
- **D6 TTS preference resolution.** `ModelSelectionService.resolveTts(tenantId)`
  returns `{ model, voice, language }`, precedence `teacher preference → env
  (AI_MODEL_TTS / AI_TTS_VOICE / AI_TTS_LANGUAGE) → default`, consumed by
  `GeminiTtsAdapter` instead of reading env directly.
- **D7 Runtime routing.** New `RoutingTextGenerator` / `RoutingImageGenerator`
  implementing the ports: resolve `{ provider, model }` from
  `ModelSelectionService`, then delegate to the matching adapter, passing the
  resolved model through a new optional `model?: string` on
  `TextGenerationRequest` / `ImageGenerationRequest`. Adapters honour
  `request.model` before env. `ai.module.ts` stops binding one adapter at
  boot (both stay registered).
- **D8 Frontend.** `ApiKeyPanel` renders one block per provider
  (`gemini`, `openrouter`) — hint, placeholder, status, save/rotate/revoke,
  all i18n (`utils/messages.ts`, es-AR). `AiModelPanel` renders, for text and
  images, a provider select + a model select populated from the catalog; and
  for TTS a model, voice and language select. Unavailable providers/models are
  rendered disabled with the reason; when Gemini discovery is `list_failed`
  the Gemini model selects are disabled and an accessible error with a retry
  action is shown. "Restaurar valores" restores provider + model + TTS fields.
- **D9 TTS read-aloud consumer (owner decision 2026-12-17: "Conectar un flujo
  real" → "Lectura en voz alta del cuento").** The student reader's existing
  "Leer cuento en voz alta" action (`components/StoryReader.tsx` `id: 'read'`)
  narrates backend-stored books with the Gemini voice instead of the browser
  voice. Contract:
  - `POST /api/v1/books/:id/narration` (bearer teacher, `SupabaseAuthGuard`),
    JSON body `{ "page": <1-based page number> }`. The server reads the text
    of that page from the stored book version (`BooksService.get` — ownership
    checked, 404 when not owned), calls `TTS_GENERATOR.synthesize({ text,
    tenantId: <ownerId> })` (which resolves model/voice/language through
    `resolveTts`), wraps raw `audio/L16` PCM in a WAV (RIFF) container so the
    browser can play it, and answers 200 JSON:
    `{ "page": 1, "totalPages": 10, "audioBase64": "…", "mimeType":
    "audio/wav", "model": "…", "voice": "…", "language": "…" }`.
    Other provider mime types (already playable) pass through unchanged.
    Errors use the existing `AiError` envelope: `404 BOOK_NOT_FOUND`,
    `422 INVALID_PAGE` (out of range), provider/credential failures as
    mapped by `toProviderError` (a missing Gemini key fails loudly, 503/
    `PROVIDER_AUTH_FAILED`-class codes — never a silent browser fallback
    server-side).
  - Student reader (`StoryReader`): when `bookId` is present the `read`
    action plays page 1 then requests pages 2…`totalPages` sequentially,
    playing each with an `Audio`/blob URL until the book ends; `stopSpeaking`
    and unmount stop playback. Narration stops when the student selects any
    other action. Each request is one page so audio payloads stay small
    (a page's PCM is well under a megabyte). Legacy stories without `bookId`
    keep the current browser-voice `onRead(content)` behaviour. If narration
    fails (network, provider, missing key) the reader falls back to the
    browser voice for the whole content via `onRead(content)` so the student
    is never left silent, and announces an accessible status message
    (`role="status"`, `aria-live="polite"`, es-AR via `t()`).
  - No server-side audio cache or storage in this spec: each play of a page
    synthesizes it (cost tracking stays on the existing job metrics; tenant
    budgets are SPEC-033C).

## Contracts

`GET /api/v1/ai/models` (bearer teacher):

```json
{
  "text":  {
    "gemini": ["gemini-3.8-flash", "gemini-3.1-pro-preview"],
    "openrouter": ["google/gemini-3.8-flash"]
  },
  "image": {
    "gemini": ["gemini-3.1-flash-image"],
    "openrouter": ["google/gemini-3.1-flash-image"]
  },
  "tts": {
    "gemini": {
      "models": ["gemini-3.8-flash-tts"],
      "voices": ["Kore"],
      "languages": ["es-419"]
    }
  },
  "defaults": {
    "text":  { "provider": "gemini", "model": "gemini-3.8-flash" },
    "image": { "provider": "gemini", "model": "gemini-3.1-flash-image" },
    "tts":   { "model": "gemini-3.8-flash-tts", "voice": "Kore", "language": "es-419" }
  },
  "providers": {
    "gemini":     { "availability": "ready" },
    "openrouter": { "availability": "flag_disabled" }
  }
}
```

The Gemini arrays above are illustrative only: at runtime they contain exactly
the live discovered slugs. `providers.*.availability` values: `ready` |
`missing_key` | `unreadable_key` | `flag_disabled` (OpenRouter) |
`list_failed` (Gemini discovery unavailable with no cache).

`GET/PUT /api/v1/ai/model-preferences`:

```json
{ "textProvider": "gemini", "textModel": "gemini-3.8-flash",
  "imageProvider": "openrouter", "imageModel": "google/gemini-3.1-flash-image",
  "ttsModel": "gemini-3.8-flash-tts", "ttsVoice": "Kore", "ttsLanguage": "es-419" }
```

`PUT` stays partial: omitted fields preserve the stored value. Responses never
contain a key. `openRouterEnabled` is replaced by `providers.*.availability`
(only consumer is `components/AiModelPanel.tsx` + `services/backendModels.ts`).

Migration `backend/supabase/migrations/0016_teacher_ai_preferences.sql`:

```sql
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
```

RLS stays on with no public policies (same access model as 0014). The owner
applies the migration (`supabase migration up` locally; production per the
normal flow) — the code does not auto-apply it.

## Acceptance criteria

- **AC-1** The credentials panel shows both Gemini and OpenRouter, each with
  its own status/hint/save/rotate/revoke; saving one never touches the other,
  and no key is ever rendered back or logged.
- **AC-2** `GET /ai/credentials` metadata for both providers is rendered
  without leaking the key (existing contract, unchanged).
- **AC-3** `GET /ai/models` returns the provider-aware catalog and availability
  of the contract above, and `PUT /ai/model-preferences` persists provider,
  model, TTS model, voice and language per teacher, isolated per owner.
- **AC-3b (live Gemini discovery)** With a mocked Gemini client returning a
  set of models, the catalog offers exactly the discovered slugs classified
  per modality — a model present in the provider response is offered and one
  absent is not; no Gemini slug list exists in code (a test proves a slug not
  in `GEMINI_DEFAULTS` appears when the provider lists it). Discovery is
  cached per key hash for the TTL and invalidated when the Gemini credential
  is saved or revoked. When discovery fails with no cache, `providers.gemini.
  availability` is `list_failed` and the Gemini lists are empty.
- **AC-4** Unknown provider → `422 INVALID_PROVIDER`; unknown slug →
  `422 INVALID_MODEL`; OpenRouter chosen while the flag is off →
  `422 PROVIDER_DISABLED`; Gemini slug with discovery unavailable and no
  cache → `503 CATALOG_UNAVAILABLE`; in every rejection the stored row is
  unchanged.
- **AC-5** Resolution precedence per modality: teacher provider+model → env
  default of that provider/vertical → hard default. A legacy row
  (`text_provider` null, `text_model` set, from SPEC-033B) keeps working:
  provider = effective deployment default (flag → OpenRouter else Gemini);
  the stored slug is used only when it belongs to that provider (OpenRouter
  slugs contain `/`, Gemini slugs do not), otherwise the provider's env
  default is used with a warning. A Gemini slug missing from a cached live
  list falls back to the Gemini env default with a warning; with no cached
  list the stored slug is passed through.
- **AC-6** `RoutingTextGenerator`/`RoutingImageGenerator` dispatch on the
  resolved provider and pass the resolved model to the adapter; Gemini
  adapters honour `request.model` before `AI_MODEL_*`.
- **AC-7** A stored preference whose provider has no usable key fails loudly
  at generation time (no silent vendor switch); an OpenRouter preference while
  the flag is off falls back to Gemini with a warning.
- **AC-8** `AiModelPanel` renders provider + model selects for text and images
  and model/voice/language selects for TTS, populated from the catalog;
  unavailable options are disabled with an accessible reason; a failed Gemini
  discovery shows an accessible error and a retry action; restore-defaults
  resets all fields; save shows success/error; all copy via `t()` (es-AR).
- **AC-9** All controls are ≥44×44px, labelled, keyboard operable, and every
  status/error message is announced (`role="status"`, `aria-live="polite"`).
- **AC-10** `GeminiTtsAdapter` uses `resolveTts(tenantId)` and its unit spec
  proves the teacher's model/voice/language override env.
- **AC-11 (read-aloud)** `POST /api/v1/books/:id/narration` returns the WAV
  audio for the requested page of an owned book, using the resolved TTS
  preference; pages are 1-based, out-of-range → `422 INVALID_PAGE`, unknown or
  foreign book → `404 BOOK_NOT_FOUND`, no stored row/data is modified on any
  outcome. `StoryReader`'s `read` action plays every page in order using the
  backend narration when `bookId` exists, stops on unmount/other action, and
  on failure falls back to browser speech with an announced es-AR status
  message; a legacy story without `bookId` still uses browser speech.

## Edge cases

- Tenant-less requests (`tenantId` undefined) → env/flag defaults.
- Provider key revoked after being chosen → generation error naming the
  provider; the settings panel shows `missing_key` next to it.
- Flag turned off after a teacher chose OpenRouter → Gemini fallback + warning;
  the catalog never offers OpenRouter while disabled.
- Gemini model retired after being chosen → the next panel load no longer
  offers it; at generation time the provider's own error surfaces loudly as an
  `AiError` (no silent vendor switch), and the cached-list rule of AC-5
  falls back with a warning when a cached list is available.
- Discovery failure (bad key, network, 429) → previous cached list served with
  a warning if one exists, otherwise `list_failed` + empty lists + accessible
  error in the panel; `PUT` of a Gemini model then gets `503
  CATALOG_UNAVAILABLE` and the stored row stays as it was.
- Migration not yet applied (Supabase row missing new columns) → the
  repository reports the failure loudly, it does not silently store preferences
  in memory.
- TTS language: `es-AR` is not offered (Gemini TTS lacks it per `MEMORY.md`);
  only documented values are selectable.

## File impact

Backend:
- `backend/supabase/migrations/0016_teacher_ai_preferences.sql` (new)
- `backend/src/ai/dto/model-preference.dto.ts`
- `backend/src/ai/application/model-selection.service.ts` (+ spec)
- `backend/src/books/books.module.ts`, `books.controller.ts`,
  `books.service.ts` (narration endpoint + WAV wrapping) (+ specs)
- `backend/src/ai/application/gemini-model-catalog.service.ts` (new, + spec)
- `backend/src/ai/application/teacher-ai-settings.repository.ts`,
  `supabase-teacher-ai-settings.repository.ts`,
  `in-memory-teacher-ai-settings.repository.ts` (+ spec)
- `backend/src/ai/application/routing-text.generator.ts`,
  `routing-image.generator.ts` (new, + specs)
- `backend/src/ai/infrastructure/gemini/gemini.config.ts`,
  `gemini-client.provider.ts`, `gemini-text.adapter.ts`,
  `gemini-image.adapter.ts`, `gemini-tts.adapter.ts` (+ specs)
- `backend/src/ai/secrets/credentials.service.ts` (cache invalidation on
  save/revoke) (+ spec)
- `backend/src/ai/domain/ports/text-generator.port.ts`,
  `image-generator.port.ts` (optional `model`)
- `backend/src/ai/ai.module.ts`
- `backend/test/ai-model-selection.e2e-spec.ts`

Frontend:
- `components/ApiKeyPanel.tsx`, `components/AiModelPanel.tsx` (+ tests)
- `components/StoryReader.tsx` (backend narration playback + fallback)
- `services/backendCredentials.ts`, `services/backendModels.ts`,
  `services/backendBooks.ts` (+ tests)
- `utils/messages.ts` (new es-AR keys: `credentials.*` per provider,
  `models.providerLabel`, `models.ttsModelLabel`, `models.ttsVoiceLabel`,
  `models.ttsLanguageLabel`, `models.retry`, availability reasons,
  `reader.narrationError`)

Docs: `README.md`, `README.es.md`, `docs/architecture/*` (model/provider
selection + OpenRouter key), `MEMORY.md` (≤50 lines).

## Versions / dependencies

Context7 MCP is **not available** in this session, so no version claim is made
from it: this spec relies only on versions already pinned by the repo (NestJS
12 / TS 6 backend, React 19 / Vite 6 frontend, `@google/genai` ^2.25.0 whose
installed typings expose `models.list()` and `Pager<Model>`). No new
dependency is required; none will be added.

## Risk

High: it changes a shared contract consumed by the frontend (item 3) and
touches credentials/provider selection (item 2). Requires independent
`gentle-ai-verify` and the normal RDD review on the work-unit commits.

## Verification plan

- Frontend: `npm run test -- components/ApiKeyPanel.test.tsx components/AiModelPanel.test.ts services/backendModels.test.ts services/backendCredentials.test.ts`, `npm run typecheck`, `npm run build`.
- Backend (inside `backend`): `NODE_OPTIONS=--experimental-vm-modules npx jest src/ai`, `npm run lint`, `npm run build`, and the e2e spec with the env from `MEMORY.md` (`AI_ENDPOINTS_ENABLED=true`, mock keys, `npx jest --config ./test/jest-e2e.json --runInBand`).
- Migration: applied locally by the owner before e2e (`supabase migration up`).

## Open points for the owner

- None open. Resolved: **O1** (Gemini catalogs → live discovery; TTS
  voices/languages stay documented constants), **O2** (TTS consumer → D9
  read-aloud of the book), **O3** (branch → new branch from `dev`, see header).

## Out of scope

- Budgets/quotas per tenant (SPEC-033C).
- Adds/changes to generation endpoints, prompts, or the student flow.
- Replacing the browser TTS used by the student view.
- Live discovery for OpenRouter (kept on the SPEC-033 curated allowlist).
