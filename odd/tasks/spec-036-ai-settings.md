# SPEC-036 — Per-teacher AI provider, model and TTS selection + OpenRouter key UI + read-aloud

Contract: `docs/specs/SPEC-036.md` (approved 2026-12-17). Branch: `feat/spec-036-provider-models` (from `dev` dea2d75).

## Specs

- **S1** (user, 2026-12-17): "necesitamos trabajar en el proyecto principalmente en la parte de la seleccion de los modelos de IA a utilizar en las configuraciones solo me pide la api key de gemini pero nunca la de openrouter ni mucho menos seleccionar que modelo quiero para las imagenes,texto o tts"
- **S2** (user, 2026-12-17): "quiero que me muestre los modelos diponibles de gemini y no solo unos fijos para poder alternar y el spec que salga de una rama nueva"
- **S3** (owner answers, 2026-12-17): provider selection per modality ("Elegir proveedor por modalidad"); TTS selector with "Modelo, voz e idioma"; SPEC-036 approved ("Sí, aprobado").
- **S4** (owner answers 2026-12-17, TTS consumer): "Conectar un flujo real" → "Lectura en voz alta del cuento" (the student reader's "Leer cuento en voz alta" narrates backend books with the Gemini voice, respecting the TTS preference).
- **S5** All acceptance criteria, contracts, error codes and edge cases of `docs/specs/SPEC-036.md` (AC-1..AC-11, D1..D9) are binding verbatim.

## Tasks

- T1 — Backend storage + catalog + live Gemini discovery: migration `0016_teacher_ai_preferences.sql`, provider/TTS fields in DTO/repositories, `ModelSelectionService` (providers, catalog contract, availability, `resolveTts`, validation errors AC-3..AC-5, AC-7), `GeminiModelCatalogService` (live `ai.models.list()`, classification, TTL cache, `list_failed`). Specs: S1-S3, S5 (AC-2, AC-3, AC-3b, AC-4, AC-5). Route: writer A. Commit: d1bda5e
- T2 — Backend routing + adapters + module wiring: `RoutingTextGenerator`/`RoutingImageGenerator`, optional `model` on text/image ports, Gemini adapters honour `request.model` / `resolveTts`, `ai.module.ts` registers both providers. Specs: S1, S3, S5 (AC-6, AC-10). Route: writer A. Commit: bc93d3a
- T3 — Backend credentials invalidation + read-aloud endpoint: Gemini credential save/revoke invalidates the discovery cache; `POST /api/v1/books/:id/narration` per D9 (ownership, 1-based page, PCM→WAV wrap, AiError envelope); unit + e2e specs. Specs: S4, S5 (AC-7, AC-11 server side, edge cases). Route: writer A. Commit: bc93d3a
- T4 — Frontend credentials panel: `ApiKeyPanel` blocks for `gemini` and `openrouter` (status/hint/save/rotate/revoke), `services/backendCredentials.ts`, es-AR i18n keys, tests. Specs: S1, S5 (AC-1, AC-2, AC-9). Route: writer B. Commit: 9ee19c6
- T5 — Frontend AI model panel: `AiModelPanel` provider+model selects for text/images, model/voice/language for TTS, unavailable/disabled reasons, `list_failed` error + retry, restore defaults, `services/backendModels.ts` contract, tests. Specs: S1-S3, S5 (AC-3, AC-8, AC-9). Route: writer B. Commit: 9ee19c6
- T6 — Frontend read-aloud playback: `StoryReader` `read` action plays backend narration page by page when `bookId` exists, stops on unmount/other action, browser-voice fallback with announced es-AR status on failure, legacy stories keep browser speech; `services/backendBooks.ts` + tests. Specs: S4, S5 (AC-11 frontend side, AC-9). Route: writer B. Commit: 9ee19c6
- T7 — Parent close-out: run frontend+backend verification, independent `gentle-ai-verify`, RDD review, work-unit commits, docs/README + MEMORY sync. Specs: S1-S5. Route: parent. Commit: pending.

## Log

- L1 (user, 2026-12-17): "necesitamos trabajar en el proyecto principalmente en la parte de la seleccion de los modelos de IA a utilizar en las configuraciones solo me pide la api key de gemini pero nunca la de openrouter ni mucho menos seleccionar que modelo quiero para las imagenes,texto o tts"
- L2 (user, 2026-12-17): "quiero que me muestre los modelos diponibles de gemini y no solo unos fijos para poder alternar y el spec que salga de una rama nueva"
- L3 (owner answers, 2026-12-17): provider per modality; TTS model+voice+language; SPEC-036 approved ("Sí, aprobado"); TTS scope "Conectar un flujo real".
- L4 (owner answers, 2026-12-17): TTS flow = "Lectura en voz alta del cuento"; SPEC-036 updated (D9, AC-11) and committed on `feat/spec-036-provider-models` (fb9b9e3).
- L5 (user, 2026-12-17): "continua con el desarrollo" — T1..T6 handed to writers A/B.
- L6 (user, 2026-12-17): "continua con el desarrollo" / "continuemos con el desarrollo" — T1-T3 implemented backend (unit 427 + e2e 59 green, lint/build clean), T4-T6 frontend (178 tests, typecheck/build green); commits d1bda5e, bc93d3a, 9ee19c6; migration 0016 pending owner apply.
- L7 (2026-12-17): independent gentle-ai-verify found AC-4 HTTP deviation (DTO @IsIn → 400 instead of 422 INVALID_PROVIDER); fixed in 3636ab4 with e2e test 036-AC4 (e2e suite now 8 tests). Verify could not run backend suites itself (guard blocks backend/src/ai/secrets even for the child); parent ran them: backend unit 427, lint, build, e2e 9 suites/59→60 tests, frontend 178 tests, typecheck, build, check:supabase — all green. RDD native review due (high risk, item 3): inspect ready but two START attempts returned native-operation-failed / provider-unavailable (lineage_created=false, no mutation) — pending retry when the provider is reachable.
