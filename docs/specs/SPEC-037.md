# SPEC-037 — Story detail scanning, dedication choice, animated storybook reader and richer book generation

- Status: **approved** (owner approved 2026-12-19)
- Depends on: SPEC-008 (book persistence + page images), SPEC-009/010
  (library/reader), SPEC-011 (pointerdown beats scan focus), SPEC-014
  (progress persistence), SPEC-015 (per-profile scanning/accessibility),
  SPEC-016 (dialog a11y), SPEC-022 (dedications/contacts), SPEC-031
  (EPUB export), SPEC-036 (TTS narration)
- Blocks: nothing known
- Branch (after approval): `feat/spec-037-book-experience` from `dev`
  (never commit to `main`/`dev`)
- Dependencies: **none new**; no React/Vite/Nest/TS version changes. Library
  APIs in use are already installed (jsPDF, CSS transforms, existing Nest
  ports). Context7 is not needed for new library APIs; no versions are invented.

## Implementation notes
- Implemented on `feat/spec-037-book-experience` (2026-12-19): FocusStage detail
  view, PDF dedication choice + API persistence, `useDialogA11y` stable callback
  + initial focus, animated storybook reader with real pages/images and
  narration page sync, `book/v2` prompt/schema/validator, 4:3/2K tenant-routed
  image generation, pages-based client PDF and bounded page persistence.
- Verified locally: frontend `typecheck`, 204 unit tests (41 files), 41 e2e
  tests passed (1 skipped), `build`; backend 429 unit tests, 60 e2e tests,
  `build`, `lint`.
- Storybook styles live in `index.html` inline `<style>` (the repo has no
  separate CSS file); `index.css` is not present.

## Objective

Close the four owner-reported gaps after a story is created:

1. **Scanning on the story detail view.** The screen opened once a story exists
   (title, cover, Leer Cuento, Descargar PDF, Descargar EPUB, Guardar, Volver)
   must run under the same single-switch scanning system as the rest of the
   kiosk, so a student can choose an action with a switch, keyboard or pointer.
2. **Dedicated or not, decided explicitly, and typeable.** Pressing download
   must ask whether the story carries a dedication before opening the form;
   inside the form, typing must work continuously — focus must not jump back
   to the arrow/close button on every keystroke.
3. **Book-like reading experience.** Asking to read a story must present a
   storybook: a cover that opens with an animation and pages that turn with an
   animation as the reader advances, using the real book pages and page
   illustrations.
4. **Richer children's story generation and page design.** Improve the story
   prompt as a children's-book author/art director would, generate and display
   per-page illustrations, and give pages backgrounds, frames and a polished
   layout. This also fixes PDF generation, which currently produces no story
   pages for backend books.

Verbatim owner request (L1, Spanish, unedited):

> cundo el cuento ya se creo y hay detalles a considerar que el sistema de
> barrido tambien debe estar activo en esta vista para que puedan decidir que
> opcion tomar ademas al ponerlo en descargar me habilita el modal para las
> dedicatorias cuando creo esa debe ser una opcion a elegir si ese cuento tiene
> que ser dedicado o no pero al estar en el modal y querer escribir el mensaje
> de dedicatoria por cada tecla que presiono me saca del cuadro de texto y pone
> el foco en la flecha y asi tengo que estar con cada caracter y es incomodo no
> puedo escribir de corrido quiero que cuando pidan leer el cuento tenga un
> diseño como si fuera un libro es decir un efecto de que el libro se abre y
> conforme va avanzado a otra pagina de el efecto de que se cambia de pagina y
> la generacion del cuento es muy pobre no tiene fondos ni diseños menos
> imagenes en las paginas mejora eso como un experto en creacion de cuentos
> infantiles

## Current behavior (audit)

- `components/StudentApp.tsx:1379-1421` renders `StoryDetails` directly inside
  the kiosk frame, not through `FocusStage`; `StoryDetails.tsx:270-325` only
  wires `onClick`, so there is no scan focus, no scan timer, no voice
  announcement and no Space/Enter activation on that view (matches the
  attached screenshot).
- `components/StoryDetails.tsx:73-75,279-288,352-452`: selecting Descargar PDF
  opens the dedication modal immediately; there is no "without dedication"
  choice. The modal also keeps dedication only in React state for the client
  PDF and does not persist it to the book.
- `hooks/useDialogA11y.ts:30-65` depends on the `onClose` callback. Callers
  pass inline arrows (`StoryDetails.tsx:53-57`, `StoryReader.tsx:161-163`), so
  every keystroke re-creates the callback, the effect cleans up (restoring
  focus to the previously focused element) and re-runs (focusing the first
  focusable, the close button). This is the per-keystroke focus loss.
- `components/StoryReader.tsx:579-750` is a preview excerpt plus a vertical
  action list, not a paginated book. Chapters are parsed by splitting on
  `CAPÍTULO N` (`:73-83`) and illustrated with hardcoded Unsplash scenery
  photos (`utils/images.ts:7-38`).
- Backend books are stored as structured pages with `imagePrompt` and optional
  image paths (`backend/src/ai/application/book-persistence.service.ts`), and
  `GET /books/:id` returns `pages[].content` + `pages[].imageUrl`. The frontend
  discards them: `services/bookMappers.ts:24` joins page text and drops
  `pages`/image URLs; the `Story` type and `StoryConfig` carry no pages.
- `utils/pdfGenerator.ts:132-135` splits content on `CAPÍTULO N`; backend books
  have no such markers, so the generated PDF has cover/dedication only. It
  also receives only `story.image_url` as page-0 image
  (`StoryDetails.tsx:191-204`).
- `backend/src/ai/prompts/book/v1/book.prompt.ts` asks for generic pages and a
  short `imagePrompt`; no story arc, no character/art-direction consistency
  across pages. Images are only generated when `BOOK_IMAGES_ENABLED=true`
  (`book-persistence.service.ts:50-92`), at `1:1` / `1K`
  (`:19-20`), and `generate` is called without tenant/vertical routing
  (`:70-74`).
- Detail cover (`StoryDetails.tsx:236-248`) relies on `story.image_url`, which
  is always `null` in library summaries (`bookMappers.ts:84`), showing the
  placeholder icon from the screenshot.

## Decisions (proposed)

### D1 — Scan the story detail view (FocusStage)

- Replace the un-scanned button area of `StoryDetails` with the shared
  `FocusStage` scanning surface (same two-zone kiosk layout used by MENU and
  the library). The spotlight stage shows the cover, title, tags and mission
  detail; the option map lists the actions:
  **Leer Cuento**, **Descargar PDF**, **Descargar EPUB** (books only),
  **Guardar**, **Volver a la Biblioteca** and **Volver al Menú Principal**.
- Semantics stay identical to SPEC-011/015: `pointerdown` on an option selects
  the pressed option immediately (release never selects); Space/Enter (and
  HID switch) select the scan-focused option; the active option is spoken;
  profile `sweepEnabled`/`inputMode`/`scanInterval`/columns are respected.
- `StoryDetails` receives `scanInterval`, `soundEnabled`, `isPaused`
  (`scanningPaused` from `StudentApp`), `studentName`, `studentIcon`,
  `columns` and propagates `setModalOpen(true/false)` while its own dialogs
  (dedication choice/form) are open, so the scan and global activation are
  paused and Space/Enter type inside fields instead of activating options.
- Export/guardar in-flight states disable re-selection and are announced.
  `designId` keeps its server-side flyer PDF action; `bookId` keeps EPUB.
- Error/toast status areas keep `aria-live="polite"`.

### D2 — Explicit dedication choice before PDF download

- Selecting **Descargar PDF** (books) opens a scan-accessible choice dialog:
  "¿Este cuento lleva dedicatoria?" with two primary choices:
  - **Sin dedicatoria** — download the PDF immediately without a dedication
    page; never includes stale dedication text and never deletes an existing
    stored dedication.
  - **Con dedicatoria** — open the dedication form (same fields/contacts as
    today: contact chips, name, optional reason, position start/end, privacy
    notice), then download with the dedication.
- For persisted books (`bookId`), saving the dedication uses the existing
  `PUT /api/v1/books/:id/dedication` via `services/backendBooks.ts` and updates
  the story config (as `StoryReader` already does), so detail, reader, EPUB
  and future PDFs agree. Clearing uses `DELETE` (`Quitar dedicatoria`) like the
  reader. Legacy/non-book stories keep local behavior. Design exports are
  unchanged.
- The choice step and the form are proper accessible dialogs (dialog role,
  aria-modal, Escape closes, focus trap) and pause the scan behind them.
- PDF generation uses the structured pages and the chosen dedication (see D4);
  it no longer depends on `CAPÍTULO` markers.

### D3 — Fix focus loss in dedication dialogs

- `useDialogA11y` stores `onClose` in a ref (or requires a stable callback) so
  the effect runs only on open/close, never on re-render; typing in an input or
  textarea keeps focus for arbitrarily long text.
- Add an optional `initialFocusRef`/selector so the dedication form focuses the
  first text field (or the first contact chip when present) when opened; the
  close button remains reachable by Tab/direct pointerdown, and closing
  restores focus to the element that opened the dialog.
- Applies to both `StoryDetails` and `StoryReader` dialogs. Scan and global
  keydown handlers ignore Space/Enter while any dialog is open; Escape and Tab
  trap still work.

### D4 — Animated storybook reader with real pages and illustrations

- **Pages model.** Add a shared `StoryPage` type
  (`pageNumber`, `content`, `imagePrompt?`, `imageUrl?`) and preserve
  `pages` from `BookDetailPayload`/`GeneratedBookPayload` through
  `bookToStory`/`bookDetailToStory` → `StoryConfig` → `StudentApp` →
  `StoryDetails`/`StoryReader`. Persist pages in `progressStore` with bounded
  validation so resume keeps them (image URLs may expire; reload detail
  refreshes signed URLs). Books without `pages` (legacy/old progress) fall
  back to a deterministic parser (`utils/bookPages.ts`): split on
  `CAPÍTULO N` when present, else split paragraphs into readable pages.
- **Book presentation.** Reading view (`RESULT_VIEW`) shows a closed book cover
  (cover image from the story or first page illustration, title, protagonist/
  scenery) with CSS 3D book shell and spine. Choosing **Abrir libro** (scan
  option, keyboard or direct pointerdown) plays the cover-opening animation and
  reveals the first page; dedication at `start` appears as a dedication page
  after the cover, at `end` after the last story page. Each open page is a
  paper-like spread: warm paper background, ornamental frame/corner detail,
  readable serif typography, page number, and the page illustration (real
  `imageUrl` when available; otherwise a styled fallback illustration/frame
  with the scenery motif — never an empty box). Decorative backgrounds/frames
  are CSS-only (gradients/patterns/borders), no external assets or deps.
- **Page turns.** **Página siguiente / Página anterior** controls (min 44×44,
  visible focus) advance/retreat one page with a page-turn animation
  (`rotateY`/fold transform); cover opens with a cover-flip animation. All
  animations are disabled under `prefers-reduced-motion: reduce` (instant
  change) and decorative contrast adapts to `prefers-contrast`. Vertical scroll
  stays available; no global `overflow: hidden`; long pages never clip text.
- **Accessibility and scanning.** Reader keeps a single scan ring over its
  actions: `Abrir libro`/`Página siguiente`/`Página anterior`, `Leer`,
  `Dedicatoria`, `Favorito`, `Descargar PDF`, `Guardar`, `Otro` and `Salir`
  (existing actions remain available; page controls only enabled/offered where
  applicable). Pointerdown selects the pressed control, Space/Enter select the
  scanned control, voice announces the active control, and pointerdown on
  previous/next takes effect immediately. Every page change updates a visible
  indicator and speaks/announces exactly `Página X de Y` (aria-live polite),
  per the platform accessibility rule. Dedication modal pauses the scan.
- **Narration sync.** Backend page-by-page narration (`POST /books/:id/narration`)
  keeps its existing call sequence (`page = 1..totalPages`, tested in
  `StoryReader.narration.test.tsx`) and advances the displayed page (with the
  page-turn transition) as each page's audio starts. Browser-speech fallback
  and stop-on-close/other-selection stay unchanged.
- Respect `initialScrollTop`/progress restore for legacy content; do not break
  SPEC-014 resume. Detail cover uses the first page image when present.

### D5 — Richer children's story generation (prompt `book/v2`)

- Add versioned prompt `backend/src/ai/prompts/book/v2/` (keep `v1` for audit)
  and switch `PromptBuilderService`/`BOOK_PROMPT_VERSION` to `book/v2`.
  System instruction positions the model as an award-winning children's book
  author + art director; audience rules stay (child 5–8, teen, adult; no
  violence/adult content).
- Story craft requirements in v2:
  - Complete narrative arc across the exact page count (presentation, call to
    adventure, attempts/obstacles, climax, satisfying resolution with a
    positive lesson);
  - One consistent protagonist and setting bible across every page (repeated
    distinguishing details, no sudden changes);
  - Age-appropriate, rhythmic read-aloud language: short sentences, dialogue,
    onomatopoeia, sensory detail (colors, sounds, smells, textures), a question
    or hook at page ends where natural;
  - Attractive title; plain text per page (2–3 paragraphs), no markdown;
  - Page text bands tuned to picture books (small 5 pages 60–90 words, medium
    10 pages 70–110, large 15 pages 80–130; exact page counts unchanged);
  - Each page has a **mandatory** `imagePrompt` (English, up to 500 chars) that
    includes the same art-direction phrase (selected `style`), consistent
    protagonist description, rich background/setting, composition, lighting
    and mood, and forbids text/letters/watermarks in the illustration.
- Schema/validator: `imagePrompt` required on every page in the v2 response
  schema and `BookOutputValidator` (reject missing/blank/over-length with
  `INVALID_OUTPUT`); raise `maxImagePromptChars` to 500. Update backend
  fixtures/e2e payloads accordingly.
- Image pipeline: keep best-effort per-page image generation. Use the image
  generator with `tenantId: userId` and `vertical: 'book'` so teacher model
  routing (SPEC-036) applies; improve page image defaults (`BOOK_IMAGE_ASPECT_RATIO`
  to `4:3`, `BOOK_IMAGE_SIZE` to `2K` for print/PDF quality — update specs).
  A failed image never fails the book. When `BOOK_IMAGES_ENABLED=false` or no
  prompt exists, persistence skips images as today; reader/PDF use the styled
  fallback illustration.
- Frontend PDF (`utils/pdfGenerator.ts`) is rewritten around structured pages:
  cover with cover image/title, optional dedication page at start/end, one page
  per story page with its illustration, title header, wrapped body text, page
  number, decorative frame/background and print-safe colors. It accepts
  `pages` + per-page images; legacy `content` without pages uses the fallback
  parser and scenery fallback images. Design flyer PDF (server) is untouched.
- EPUB keeps using stored pages/images (already does).

## Contracts

```ts
export interface StoryPage {
  pageNumber: number;
  content: string;
  imagePrompt?: string;
  imageUrl?: string;
}

// FocusStage options used by the story detail view
type DetailActionId =
  | 'read' | 'pdf' | 'epub' | 'save' | 'back' | 'menu';

// PDF dedication choice
type PdfDedicationChoice = 'none' | 'dedicated';
```

- `StoryDetails` props gain optional `pages?: StoryPage[]`, `scanInterval?`,
  `soundEnabled?`, `isPaused?`, `studentName?`, `studentIcon?`, `columns?`
  (existing props remain; callers without them keep working).
- `StoryReader` props gain optional `pages?: StoryPage[]`.
- `useDialogA11y(ref, isOpen, onClose, options?: { initialFocusRef?: RefObject<HTMLElement | null> })`.
- `PromptBuilderService` reports `version: 'book/v2'`; response JSON
  `pages[].imagePrompt` is required; `BOOK_LIMITS.maxImagePromptChars = 500`.
- All new/changed visible copy lives in `utils/messages.ts` (`t()`), es-AR UI.
- No API route/DTO field renames; existing book/dedication/export/narration
  endpoints unchanged.

## File impact

Frontend:
- `hooks/useDialogA11y.ts` (+ `hooks/useDialogA11y.test.tsx`): stable callback
  + initial focus; focus-retention regression.
- `components/StoryDetails.tsx` (+ new `StoryDetails.test.tsx`): FocusStage
  scanning, dedication choice dialog, persistence, pages/cover, PDF flow.
- `components/StoryReader.tsx` (+ updated `StoryReader.dedication.test.tsx`,
  `StoryReader.narration.test.tsx`): storybook cover/pages/turns, scan
  controls, narration sync, modal focus.
- `components/StudentApp.tsx`: pass scan props/pages, carry pages from
  generation/library/restore, keep detail/read wiring.
- `components/StudentLibrary.tsx`, `services/bookMappers.ts`,
  `services/bookTypes.ts`, `types/`: preserve `pages` and cover image.
- `utils/bookPages.ts` (new, tested): page normalization/fallback parser.
- `utils/pdfGenerator.ts` (rewritten around pages; tests for page plan).
- `utils/progressStore.ts` (+ tests): bounded pages/page persistence.
- `utils/messages.ts`: new es-AR strings.
- `index.html` inline styles: CSS-only book/cover/page-turn/paper styling with
  reduced-motion/contrast overrides.
- Tests: `components/a11y.test.tsx`, `StudentApp*.test.tsx`,
  `StudentLibrary*.test.tsx`, `bookMappers` tests, `e2e/book-export.spec.ts`,
  `e2e/critical-flow.spec.ts` selectors as needed.

Backend:
- `backend/src/ai/prompts/book/v2/{book.prompt.ts,book.schema.ts,index.ts}`
  (new), `backend/src/ai/application/prompt-builder.service.ts` (+ specs).
- `backend/src/ai/application/book-output.validator.ts` (+ specs).
- `backend/src/ai/application/book-persistence.service.ts` (+ specs):
  aspect ratio/size, tenant/vertical routing.
- Backend test fixtures/e2e payloads producing books (add `imagePrompt`).

## Acceptance criteria

1. Story detail view is driven by `FocusStage`: Space/Enter activates the
   scanned action, pointerdown activates the pressed action immediately,
   release never selects, voice announces the active option, scanning respects
   profile settings and pauses while a dialog is open; Leer, PDF, EPUB,
   Guardar, Volver a la Biblioteca and Volver al Menú are reachable with one
   switch. No axe violations on the detail view or its dialogs.
2. Descargar PDF first asks "¿Este cuento lleva dedicatoria?" with Con
   dedicatoria / Sin dedicatoria. Sin dedicatoria downloads a PDF with no
   dedication page and leaves stored dedication untouched; Con dedicatoria
   opens the prefilled form and downloads with the dedication at the chosen
   position. Persisted books save/clear via the books dedication API; design
   export behavior is unchanged.
3. Typing many characters into the dedication textarea/input (StoryDetails and
   StoryReader) keeps focus in that field on every keystroke and preserves the
   full value; focus no longer jumps to the close/back arrow. Escape closes
   and restores focus; Tab remains trapped.
4. Reader starts on a closed cover; Abrir libro animates opening; pages show
   real page text, page illustrations (or styled fallback), paper background
   and frame; next/previous animate a page turn (instant under reduced
   motion); each change shows and speaks `Página X de Y`; scan controls satisfy
   SPEC-011; backend narration advances pages and stops on close; existing
   narration tests keep their call order and fallbacks.
5. Prompt `book/v2` is used and tested for story arc, character/art-direction
   consistency and mandatory page `imagePrompt`; validator rejects missing or
   oversized `imagePrompt`; image generation receives tenant/vertical +
   new ratio/size and still fails soft; images enabled path stores/signs page
   images and the frontend renders them.
6. PDF of a backend book contains cover, optional dedication and one page per
   story page with text + image (no longer blank due to missing `CAPÍTULO`
   markers); legacy content still produces a readable PDF.
7. `npm run typecheck`, `npm run test`, `npm run build` and backend
   `npm test`, `npm run lint`, `npm run build` pass; e2e updated and green
   where the environment allows (Playwright browser installed).

## Edge cases

- Modal open while scan ticking; Escape/Space/Enter inside a textarea must not
  trigger a scan action or close the dialog; focus returns correctly on close.
- Signed image URL expired or image fails to load: styled fallback
  illustration, no broken image icon.
- Old stored books/pages without `pages`/`imagePrompt`, old localStorage
  progress without pages: deterministic fallback parsing and fallback art.
- Page with very long text on small screens: readable, scrollable, never
  clipped; no horizontal page scroll.
- Rapid repeated next/previous taps: selection lock/debounce prevents double
  page turns.
- `BOOK_IMAGES_ENABLED=false`, missing bucket, or image provider failure: book
  generation still completes; reader/PDF still render.
- Legacy 1-page story and stories without a bookId: no EPUB button, local PDF
  path still works.
- "Sin dedicatoria" must not wipe an existing stored dedication.

## Out of scope

- Server-side book PDF export (client PDF stays); redesign of EPUB layout
  beyond existing page images.
- New dependencies, new DB migrations, changing AI providers/models/TTS voice
  or moderation rules, contact management.
- Recording audio at generation time or changing narration pagination.

## Owner manual actions

- Confirm deployment env has `BOOK_IMAGES_ENABLED=true`, `SUPABASE_URL`,
  `SUPABASE_SERVICE_KEY`, and the private `book-images` bucket exists (SPEC-008
  owner action, still pending in production). Without it new books have no
  generated page illustrations and will use the fallback art.
- Existing books are not retroactively illustrated; create a new story to get
  `book/v2` content + images.
- Merge through feature branch → PR → `dev`, CI green; update `MEMORY.md`
  after implementation.
