# SPEC-038 — TypeScript 7.1 + wizard → prompt → book contract

Objective: upgrade frontend/backend to TypeScript 7.1.2 (native compiler) and make every wizard choice reach prompt, validation and final book, verified by API and real flow tests.
Branch: feat/spec-038-ts71-book-contract · Delivery: feature branch work-unit commits · Tests: root typecheck/test/build/e2e/check:supabase + backend build/test/e2e/lint.

## Specs
- S1 TypeScript 7.1: "actualicemos el uso de typescript a lña version 7.1 para que optimicemos el uso de memoria y funcionamiento".
- S2 "5/10/15 páginas → cantidad exacta, numeradas, sin páginas vacías."
- S3 "protagonista, escenario y misión aparecen en el contenido."
- S4 "estilo elegido se refleja en el libro; si las imágenes están habilitadas, en el imagePrompt."
- S5 "audiencia niño/adolescente/adulto → tono y moderación correctos; niño nunca recibe temas adultos."
- S6 "dedicatoria: a quién, motivo y posición (inicio/fin); máx. 200; sin filtrar PII de más."
- S7 "estructura personalizada se respeta; estructura vacía es válida."
- S8 "si el request no trae tamaño/audiencia, usa los defaults del perfil; si no, medium/child."
- S9 "output inválido → 502; contenido bloqueado → 422; no persiste a medias."
- S10 "reintento con la misma Idempotency-Key → mismo job, un solo libro."
- S11 "costo y tokens registrados."
- S12 "Te encargás de verificar y corregir, por API y por flujo real, que cada elección del wizard llegue al prompt y al libro final".

## Tasks
- T1 [S1] SPEC-038 + ODD tracking (inline, done).
- T2 [S1] TypeScript 7.1 toolchain upgrade + TS7 diagnostics (inline, done; commit 2cc0b8e, 15 files).
- T3 [S2-S9,S11] Backend contract, validator/prompt/persistence/migration/cost/idempotency + tests (worker, done; commit 925a5ee, 39 files).
- T4 [S4,S6,S8,S10,S12] Frontend wizard choices/defaults/dedication/audience/idempotency + flow tests (worker, done; commit 41376b0, 17 files).
- T5 [S1-S12] Full verification, memory/perf evidence, MEMORY.md/summary, commits (inline, done; benchmark below).
- T6 [S1-S6 of SPEC-039] Mobile-first UI/container queries/transitions + mobile verification (worker+parent, done; commit 9fbc1af, 11 files; docs commit pending).

## Log
L1 (2026-12-21): Owner request verbatim in docs/specs/SPEC-038.md; owner approved SPEC-038 including TS 7.1.2 and backend toolchain dependency changes.
L2 (2026-12-21): T2 toolchain TS 7.1.2 done (root 204 unit, backend 429 unit+60 e2e, build/lint pass). T4 frontend done (root 221 unit, 45 e2e+1 skip, typecheck/build pass): wizard book-options step (size/audience/custom structure/dedication), profile defaults, idempotency key reuse, mapper/reader/detail options, Playwright book-contract flow. T3 backend worker retry running (partial implementation already in tree; migration 0017 pending).
L3 (2026-12-21): T3 backend done: validator/prompt/runner/default/dedication/atomic persistence/idempotency/tokens-cost contract + migration 0017_book_contract_tokens_atomic.sql implemented. Backend typecheck, 463 unit, 71 e2e, lint green. Note migration path ignored by local .git/info/exclude; force-added at commit.
L4 (2026-12-21): Final verification after UI/contract fixes: root typecheck, 221 unit (44 files), 65 e2e (1 skipped), build, check:supabase all green; backend typecheck, build, 463 unit (76 suites), 71 e2e (10 suites), lint green. Migration 0017 includes atomic save_book_with_version RPC + service_role-only grants; validated via unit/mock+e2e harness (no live Supabase run). History was split for review into 15 file-level slices on top of dev (backup/pre-split-0f3f1c0 keeps the original 5 commits): 363df01 toolchain; 7d2c517 jobs tokens/cost; c00dd7d atomic books + migration 0017; c858120 backend contract pipeline; f3b9ad8 backend unit tests; 8bafb93 backend e2e; c9e60f0 wizard prefs/defaults; ffdf37e idempotency retry key; 2bc8f97 book mappers/reader/detail; 778be33 wizard options step; 5dd7cea UI flow e2e; 1acef23 mobile CSS/motion; 9aee260 responsive components; fd2857a mobile e2e; 486aa1d vitest ignore .git candidate views; final docs commit at tip. Slice boundaries: file-level cohesive groups (~140-1200 authored lines each; large CSS/e2e files stay single-file), recorded in this log for delivery; lockfiles excluded from review sizing.
L5 (2026-12-21): TS 7.1.2 benchmark (GNU time + tsc --diagnostics, warm cache, baseline via temp archive of dev HEAD with TS 5.8.3/6.0.3): root Total time 4.91s -> 0.405s (cold 1.74s), memory 377.0MB -> 140.3MB, max RSS 547.2MB -> 195.0MB; backend build config Total time 8.24s -> 1.001s, memory 478.0MB -> 96.8MB, max RSS 652.1MB -> 150.1MB. Pending boundary: real Gemini/OpenRouter provider smoke and live Supabase migration apply need credentials/local stack; @nestjs/swagger optional peer still declares TS <7 and oxlint replaces type-aware typescript-eslint rules.
