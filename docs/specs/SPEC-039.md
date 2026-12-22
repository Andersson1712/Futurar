# SPEC-039 — Mobile-first UI, container queries and advanced transitions

- Status: **approved** (owner approved 2026-12-21; implemented on `feat/spec-038-ts71-book-contract` / stacked SPEC-039 slice)
- Implementation: mobile-first tokens/safe areas, named container queries with `@supports` fallbacks, collapsed kiosk nav on phones, scrollable dialogs/popups, 44px targets, transform/opacity motion + `@starting-style`/`allow-discrete`, reduced-motion/contrast preserved. Mobile verification: `e2e/mobile.spec.ts` at 360/390/430/640x360/768/1440 + 44 screenshots reviewed; root 221 unit + 65 e2e (1 skipped) green.
- Depends on: SPEC-015 (accessibility profile), SPEC-016 (dialog a11y), SPEC-037
  (storybook reader / PDF), SPEC-038 (current branch's wizard → book contract)
- Branch (after approval): `feat/spec-039-mobile-first-ui` (stacked from the
  `feat/spec-038-ts71-book-contract` work if that branch is still unmerged)
- Dependencies: **none new** — pure CSS/JSX/test changes (no new libraries).
- Context7 MCP is unavailable; CSS features used are baseline/standard
  (`@container`, `@starting-style`, `:has()`, `dvh`, `env()`) with `@supports`
  and media-query fallbacks, no invented package versions.

## Verbatim owner request (L1)

> quiero comentarte y aprovechando que estamos adaptando los cambios necesito
> que verifiques que el diseño de la UI lusca muy bien en telefonos que utilice
> la metodoligia de movil first utilizando tecnicas avnzadas de css para
> transiciones y container queries

## Objective

Audit and fix the production UI so it is genuinely mobile-first and looks
polished on phones (320–430 CSS px wide and short landscape viewports), using
component-level CSS container queries and performant, advanced CSS transitions,
without breaking the accessible single-switch kiosk behavior or desktop/tablet
layouts.

## Current audit (evidence summary)

- All styles live inline in `index.html`; Tailwind CDN utilities (`sm/md/lg`)
  are used in JSX. There are no CSS files, no container queries
  (`container-type`/`@container`), no `env(safe-area-inset-*)` and no
  `viewport-fit=cover`.
- Kiosk shell `StudentApp.tsx:1372` always reserves an 84px rail, leaving
  <280px for content at 360px. Wizard/two-column layouts use `lg:` only;
  `StudentEditor`/`TeacherPanel` tabs and headers can overflow; `StoryDetails`
  choice dialog (`:563`) lacks max-height/scroll; `FloatingControls` popup
  (`:292-297`) lacks max-height/scroll and safe-area offsets.
- Global `body { user-select:none; touch-action: pan-y }` (`index.html:65-68`)
  blocks text selection/pinch zoom; `overflow-x:hidden` masks overflow instead
  of fixing it. Several controls are below 44×44 CSS px (speed submenu, toggles,
  edit icons, retry, storybook cover CTA).
- Existing animations include layout-animating `scan-progress` width
  (`index.html:33`) and progress bars; `.storybook-pages-open` has no CSS rule;
  `animate-scale-in` is referenced but undefined; reduced-motion is globally
  collapsed (`:115-129`). Playwright has a Pixel 7 project (`playwright.config.ts`),
  but only `scroll.spec.ts` checks one screen; no per-screen mobile overflow,
  target-size, short-viewport dialog or container-query assertions.

## Acceptance criteria (S#)

### S1 — Mobile-first CSS architecture with container queries
- Base CSS is authored mobile-first (320px base, progressive `min-width`
  enhancements and component container queries). Preserve desktop/tablet
  behavior at ≥768px/≥1024px.
- Define a small token layer in CSS (`--space-*`, `--touch-target: 44px`,
  `--motion-*`, `--radius-*`, safe-area vars) and use `clamp()`/`min()`/`max()`
  for fluid type and spacing.
- Set `viewport-fit=cover`; use `env(safe-area-inset-*)` for bottom/side
  controls; add named `container-type: inline-size` wrappers around reusable
  regions (kiosk content, FocusStage option grid/cards, wizard panels, reader,
  dialogs, library, TeacherPanel/StudentEditor cards) and actual `@container`
  rules for column counts/type/spacing. Every container-query rule that affects
  layout has a `@supports not (container-type: inline-size)` media fallback.

### S2 — Phone layouts by screen (320/360/390/414/430px)
- Zero horizontal overflow (`scrollWidth <= clientWidth + 1`) on login, student
  home, wizard steps/config modal, library, story detail, story reader, teacher
  panel/editor, and floating controls at 320px and common phone widths; no
  clipping of titles, buttons, dialogs, shadows or transformed cards.
- Kiosk rail collapses on narrow screens into a compact, accessible navigation
  control (top or bottom bar with safe-area padding) so content uses the full
  width; desktop rail remains at wide widths. Wizard/config two-pane layouts
  stack below their container/breakpoint; modal bodies scroll with sticky
  headers/actions when content exceeds viewport height (including short
  landscape ~640×360).
- Reader becomes a single-column vertical flow (storybook first, actions/next
  controls below) with full-width pages and an obvious page/position indicator;
  story detail cover/metadata stack cleanly; long titles/labels wrap.
- TeacherPanel/StudentEditor headers wrap; tabs scroll horizontally in their own
  container with visible active state/focus; forms/cards switch 1→2→3/4 columns
  through container queries.
- FloatingControls stay inside viewport safe areas; popup/submenu has a bounded
  max-height and internal scrolling; it never permanently covers primary actions.
- All interactive controls meet ≥44×44 CSS px hit areas (visual size may stay
  compact with adequate padding/pseudo-element hit area). Remove global
  `touch-action: pan-y`/`user-select:none` barriers so pinch zoom and reader/form
  text selection work; keep single-switch scanning/pointerdown behavior intact.

### S3 — Advanced, performant CSS transitions
- Motion tokens define durations/easings; interactions animate only
  `transform`/`opacity` (plus bounded color/background/shadow transitions) —
  replace width-animated scan/progress bars with transform (`scaleX`) and
  layout-safe indicators.
- Use modern CSS where supported: `@starting-style` + `transition-behavior:
  allow-discrete` for dialog/popup entrances, `:has()` for stateful container
  emphasis, `color-mix()` for subtle state surfaces, `clamp()` transitions
  where safe, and staggered entrance via nth-child/`--i` custom property; guard
  newer features with `@supports` so unsupported browsers still show final
  state. Ensure `@starting-style`/dialogs remain keyboard and screen-reader
  accessible (no `display:none` traps; focus moved deliberately).
- Motion feeds state, never replaces it: loading/success/error/scan active
  states still have text/icon/focus/live-region cues; hover-only effects confined
  to `@media (hover:hover)`; touch active/focus feedback appears within ~100ms.
- `prefers-reduced-motion: reduce` snaps to final states (no travel/loops),
  `prefers-contrast: more` remains legible, animations cannot cause overflow or
  jank, and existing storybook cover/page-turn behavior remains.

### S4 — Accessibility, i18n and existing contracts preserved
- No changes to single-switch scanning semantics (pointerdown beats scan focus,
  never act on release), dialog focus trap/Escape, aria-live `Página X de Y`,
  switch scan pause/resume, aria labels, i18n es-AR strings, contrast, focus
  visibility, or reduced-motion accessibility. No new hardcoded UI strings and
  no business logic added to React components.
- All existing unit/axe tests, backend contract work (SPEC-038) and
  `check:supabase` remain green.

### S5 — Mobile verification (tests + visual proof)
- Playwright covers representative phone viewports (360×640, 390×844,
  430×932), short landscape (640×360) where relevant, and desktop (1440×900)/
  tablet (768×1024); add/extend tests per key screen to assert:
  no horizontal overflow, ≥44px touch targets, container-query-driven layout
  changes (computed grid/columns/size), modal/popup fits and scrolls on short
  viewport, reduced-motion final state, and keyboard/scan focus remains visible.
- Capture and inspect mobile screenshots of the main surfaces (login/home,
  wizard/config, library, story detail, reader, teacher) at phone widths; report
  observations and fix visual issues before finishing.
- Root `typecheck`, `test`, `build`, `test:e2e`, `check:supabase` and backend
  checks from SPEC-038 pass.

## Edge cases
- 320px ultra-narrow, 200% text zoom / long es-AR labels, 360px-wide modal with
  virtual keyboard, landscape phone short height, mobile safe-area notch/home
  indicator, reduced-motion + high-contrast combinations, touch vs mouse hover,
  switch keyboard scanning while rail is collapsed, long book titles/dedications,
  dialog open during scan pause, image-heavy story pages without layout shift.

## Out of scope (report as follow-up if confirmed)
- Rebranding/color/token redesign, changing reader/PDF story content, new UI
  libraries/dependencies, replacing the Tailwind CDN or Google Fonts/Material
  Symbols loading (CSP/offline/performance risk noted; separate decision).

## File impact (expected)
- `index.html` (global CSS tokens, mobile-first base, container queries,
  transitions, reduced-motion/contrast, safe areas, viewport meta) and/or a new
  local stylesheet imported by `index.tsx` if cleaner (no external deps).
- `components/StudentApp.tsx`, `FocusStage.tsx`, `GlobalConfigModal.tsx`,
  `StoryDetails.tsx`, `StoryReader.tsx`, `StudentLibrary.tsx`,
  `TeacherPanel.tsx`, `StudentEditor.tsx`, `FloatingControls.tsx`,
  `LoginForm.tsx`, related tests.
- `playwright.config.ts`, `e2e/*.spec.ts`, test helpers/snapshots/screenshots as needed.
- Docs/MEMORY update + ODD task log after approval.

## Verification plan
1. Implement tests-first where behavior is testable (Playwright mobile specs and
   computed-style assertions), observe RED then GREEN.
2. Run root/backend full suites from SPEC-038 + new mobile Playwright projects.
3. Capture mobile screenshots for visual review; verify with browser/Playwright.
4. Report screenshots/observations, checks, and any residual out-of-scope risk.
