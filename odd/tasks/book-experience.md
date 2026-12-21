# Book experience (SPEC-037)

Objective: scan story detail, explicit PDF dedication choice + focus fix, animated storybook reader, richer book/v2 generation and page images.
Branch: feat/spec-037-book-experience · Delivery: single-pr (ask-on-risk) · Tests: `npm run test`, `npm run typecheck`, backend `npm test`, e2e.

## Specs
- S1 Story detail uses FocusStage scanning with accessible actions (SPEC-037 D1).
- S2 PDF download asks Con dedicatoria / Sin dedicatoria; persisted books save dedication via API (D2).
- S3 Dedication dialogs keep focus while typing; useDialogA11y stable callback + initial focus (D3).
- S4 Reader is an animated storybook with real pages/images, cover open, page turns, reduced motion, scan, `Página X de Y`, narration sync (D4).
- S5 Backend book/v2 prompt, mandatory imagePrompt, image routing/ratio/size; reader/PDF use pages + images (D5).
- S6 All tests/typecheck/build green; MEMORY.md updated.

## Tasks
- T1 [S3] Fix useDialogA11y focus retention + tests (inline, done).
- T2 [S5] Backend book/v2 prompt/schema/validator/persistence + specs (inline, done).
- T3 [S4/S5] Shared StoryPage/pages plumbing across mappers, progress, StudentApp (inline, done).
- T4 [S1/S2] StoryDetails FocusStage + dedication choice + PDF flow + tests (inline, done).
- T5 [S4/S5] Storybook reader + PDF pages + CSS animations + tests (inline, done).
- T6 [S6] Full verification, e2e/a11y updates, MEMORY.md, commits (inline, done).

## Log
L1 (2026-12-19): Owner request verbatim in docs/specs/SPEC-037.md. Spec approved by owner ("si aprobado").
L2 (2026-12-19): Implemented T1-T6 inline. Verification: frontend typecheck ok, 204 unit tests in 41 files ok, 41 e2e passed (1 skipped), build ok; backend 429 unit tests ok, 60 e2e ok, build ok, lint ok. Covered screens render through FocusStage; book pages flow from backend payload to reader/PDF.
