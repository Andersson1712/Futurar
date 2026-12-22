# Mobile-first UI (SPEC-039)

Objective: make Futurar's UI genuinely mobile-first (320–430px phones) with component CSS container queries, advanced performant transitions and Playwright/screenshot verification, preserving single-switch accessibility and desktop/tablet layouts.
Branch: feat/spec-039-mobile-first-ui (stacked on SPEC-038 branch while unmerged) · Delivery: feature branch work-unit commits · Tests: root typecheck/test/build/e2e/check:supabase + inline mobile browser/screenshot checks.

## Specs
- S1 "utilice la metodoligia de movil first utilizando tecnicas avnzadas de css para transiciones y container queries"
- S2 "verifiques que el diseño de la UI lusca muy bien en telefonos"
- S3 Mobile-first CSS tokens, safe areas, named container queries with @supports fallback, no new deps.
- S4 Zero horizontal overflow and ≥44px targets across login/home/wizard/library/detail/reader/teacher/floating controls at 320/360/390/414/430px and short landscape.
- S5 Advanced transitions: transform/opacity motion tokens, @starting-style/allow-discrete dialogs, :has()/color-mix() enhancements, reduced-motion/contrast preserved, state never motion-only.
- S6 Accessibility/scan/i18n contracts preserved; Playwright mobile viewports + short-viewport modals + screenshots reviewed; full suites green.

## Tasks
- T1 [S1-S6] Audit and SPEC-039 draft (done, approved by owner).
- T2 [S1-S3] CSS architecture: tokens, mobile-first base, safe areas, container queries, transitions/motion + component responsive fixes (worker+inline, done; 9fbc1af).
- T3 [S4-S6] Playwright mobile specs/screenshots, visual review, accessibility/scan regression checks (worker+inline, done; 9fbc1af).
- T4 [S1-S6] Full verification, MEMORY update, commits (inline, done; benchmarks in SPEC-038 log L5).

## Log
L1 (2026-12-21): Owner request verbatim in docs/specs/SPEC-039.md; owner approved SPEC-039 ("Aprobar SPEC-039 e implementar"). Implementation waits for active SPEC-038 frontend/backend workers to finish before touching shared frontend surfaces.
L2 (2026-12-21): SPEC-038 frontend worker finished; frontend surfaces free. T2/T3 mobile-first worker launched while backend contract worker runs (disjoint surfaces).
L3 (2026-12-21): Mobile-first implementation completed (worker timeout occurred during verification after code landed; parent finished checks). Added box-sizing/body-margin reset and 76px mobile kiosk-scroll bottom reserve after 2 e2e overflow failures (CDN preflight timing/FAB overlap), then full root e2e green: 65 passed, 1 skipped on 360x640/390x844/430x932/640x360/768x1024/1440x900. 44 mobile screenshots captured in /tmp/futurar-mobile-*.png; reviewed home, wizard options, reader open, config modal and teacher panel — fixed rail overflow and FAB overlap; tabs scroll intentionally. Existing scan/focus/reduced-motion contracts pass. After review-splitting history, slices are 1acef23 (CSS/motion), 9aee260 (responsive components), fd2857a (mobile tests/config); docs commit at tip. Backup backup/pre-split-0f3f1c0 keeps original 5 commits.
