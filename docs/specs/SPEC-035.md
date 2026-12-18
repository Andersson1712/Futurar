# SPEC-035 — Enforce per-student accessibility configuration 100%

- Status: **implemented** (approved by owner 2026-12-15)
- Phase: post-MVP hardening / accessibility integrity
- Depends on: SPEC-015 (per-profile accessibility), SPEC-021 (profiles API), SPEC-023 (actions/modules), SPEC-029/029B/029C (verticals)

## Objective
Make every student profile's saved configuration authoritative across the
student experience: exact column distribution in every scan grid and enabled
modules filtering the student menu. No student-facing screen may ignore a
persisted setting or substitute a hardcoded default.

## Current behavior (audit, evidence)
1. **Columns are overridden/transformed**:
   - `components/StudentApp.tsx:1765`: grid uses
     `step === 'MENU' ? 2 : Math.min(3, scanColumns + 1)`, so the MENU is always
     2 columns and wizard steps map 1→2, 2→3, 3→3, 4→3.
   - `components/StudentApp.tsx:1402` (communication board): same
     `Math.min(3, scanColumns + 1)` transform.
   - `components/StudentLibrary.tsx:351`: ignores the profile and uses
     `Math.min(3, storyOptions.length)`.
   - `components/StudentApp.tsx:1489` (profile picker, no active student)
     uses `Math.min(scanColumns, profileOptions.length)`; acceptable before a
     student is selected, but it must not leak a previous student's value.
2. **Modules are never applied**:
   - `components/StudentApp.tsx:352-358`: `menuOptions` is a static list
     (`story`, `library`, `design`, `presentation`, `communication`) and is
     never filtered by `student_settings.modules`.
   - Backend/UI only model three module keys (`create`, `library`, `design`);
     `presentation` and `communication` have no toggle, so the teacher cannot
     hide them even though they appear in the student menu.
   - `components/StudentEditor.tsx:371`: new profiles default `design` to
     `false`, diverging from backend `DEFAULT_PROFILE_MODULES` (all `true`).
3. **Settings shape mismatch risk**:
   - `student_settings.modules` is JSONB; `mapProfileSettings` and backend
     `mapSettings` must round-trip all module keys and default missing keys to
     enabled (`!== false`), preserving backward compatibility with stored rows.
4. **Related observation (out of scope for this SPEC)**:
   - Teacher API-key panel reports "disabled" because
     `AI_CREDENTIALS_ENABLED` is not `true` (and `AI_SECRETS_MASTER_KEY` is
     required) in `backend/src/config/env.validation.ts` and
     `backend/src/ai/ai-credentials.service.ts:74-85`. This is environment/
     deployment configuration, not student configuration; it will be handled
     separately.

## Decisions to confirm
- **D1 Columns (recommended)**: every student-facing `ScanningGrid` receives
  the active profile's exact `scanColumns` (validated 1–4), with no `+1`,
  no `Math.min(3, ...)`, and no hardcoded `2`. `StudentLibrary` receives
  `scanColumns` (or reads `useScanSettings().scanColumns`); board use and all
  wizard steps use it directly. Grid responsive CSS already supports 1–4
  columns. The profile picker (no active student) keeps the default 2 columns.
  Alternative: keep `min(columns, optionCount)` for small lists (not chosen:
  it hides the configured layout and does not fix the reported bug).
- **D2 Modules (recommended)**: filter `menuOptions` by the active student's
  modules:
  - `story` ← `modules.create`
  - `library` ← `modules.library`
  - `design` ← `modules.design`
  - `presentation` ← new `modules.presentation` (default `true`)
  - `communication` ← new `modules.communication` (default `true`)
  Add both keys to backend `ProfileModules`/`ProfileModulesDto` (JSONB, no SQL
  migration needed; missing keys default to `true` in both Supabase and
  in-memory repositories), to `services/backendProfiles.ts` payload types, and
  to `StudentEditor` as two extra checkboxes under "Módulos habilitados"
  ("Presentaciones", "Comunicación"). Align `StudentEditor` new-profile
  defaults with backend defaults (all modules enabled).
  Alternative: gate presentation/communication under `create` without new
  keys (less granular; teacher could not hide them independently).
- **D3 No hidden fallback**: if a module list is empty or settings are missing,
  use backend defaults (all enabled) only when no valid settings object exists;
  an explicitly saved `false` must always win. No client-side hardcoded menu.
- **D4 Vertical isolation**: if a module is disabled, its wizard steps must be
  unreachable (menu never renders it; direct step transitions only occur from
  the menu). Existing saved progress that lands on a disabled module falls back
  to the menu for that student.

## Contracts
```ts
interface ProfileModules {
  create: boolean;
  library: boolean;
  design: boolean;
  presentation: boolean;
  communication: boolean;
}

// StudentApp menu filtering
const visibleMenuOptions = menuOptions.filter((opt) => {
  switch (opt.id) {
    case 'story': return modules.create;
    case 'library': return modules.library;
    case 'design': return modules.design;
    case 'presentation': return modules.presentation;
    case 'communication': return modules.communication;
    default: return false;
  }
});
```
- Backend `PUT /api/v1/profiles/:id/settings` accepts optional
  `modules.presentation` and `modules.communication` booleans; response carries
  all five. Existing `modules` merge behavior is preserved.
- Frontend `ProfileSettingsPayload.modules` and `ProfileSettingsInput.modules`
  include the two new optional keys; `mapProfileSettings` maps them.
- Every `ScanningGrid` in `StudentApp`/`StudentLibrary` passes
  `columns={accessibility.scanColumns}` (clamped 1–4 by `fromStudentSettings`)
  once a student is active.

## File impact
- Frontend: `components/StudentApp.tsx`, `components/StudentLibrary.tsx`,
  `components/StudentEditor.tsx`, `services/backendProfiles.ts`,
  `utils/messages.ts` (new module labels if not already present), tests
  (`StudentApp.test.tsx`, `StudentApp.pagination.test.tsx`, `StudentLibrary`
  tests if present, `StudentEditor` tests, `services/backendProfiles.test.ts`).
- Backend: `backend/src/profiles/profile.repository.ts`,
  `backend/src/profiles/dto/profile.dto.ts`,
  `backend/src/profiles/supabase-profile.repository.ts`,
  `backend/src/profiles/in-memory-profile.repository.ts` (+ specs), and
  `profiles.service.ts` if module merging/sync needs the new keys.
- Docs: `docs/guides/docente.es.md`, `docs/guides/estudiante.es.md` module list,
  `MEMORY.md` (after implementation).

## Acceptance criteria
1. With `scan_columns` set to 1, 2, 3 or 4 in the student profile, every
   student-facing grid (menu, wizard steps, communication board use, library)
   renders exactly that many columns after selecting that student, and updates
   when switching students.
2. With any module unchecked in the teacher panel, that module's option does not
   appear in the student menu; with it checked it does. All five menu options
   are independently controllable via five module toggles.
3. Module `false` values round-trip through backend save/load (`GET`/`PUT`
   settings and `GET /profiles/active`) and survive reload; missing legacy keys
   default to `true`.
4. New profile editor defaults match backend defaults (all modules enabled);
   editing an existing profile shows its saved toggles.
5. All other saved accessibility settings continue to apply: scan interval,
   sweep on/off, input mode, voice on/off, sound on/off, voice gender, font
   size, line height, bold titles, uppercase.
6. Frontend `npm run test`, `npm run typecheck`, `npm run build`,
   `npm run check:supabase`; backend `npm run build`, `npm run lint`,
   `npm test` green (plus focused new regression tests).

## Edge cases
- Student with no `student_settings` row (backend defaults, all modules on).
- Legacy stored `modules` JSON with only `{create, library, design}`.
- Student with all modules disabled: menu shows an accessible empty state
  (no dead scan grid) and announces it.
- Restored progress pointing to a disabled module or non-MENU step.
- Switching from a 4-column student to a 1-column student and to the profile
  picker.
- Fewer options than configured columns (grid still uses configured columns).
- Columns value out of range in stored data (clamped 1–4).

## Out of scope
Teacher API-key enablement (`AI_CREDENTIALS_ENABLED` / `AI_SECRETS_MASTER_KEY`
deployment config), DB schema changes, new verticals, per-page overrides,
redesign of the teacher panel.

## Verification
Frontend: `npm run test`, `npm run typecheck`, `npm run build`,
`npm run check:supabase`. Backend: `npm run build`, `npm run lint`, `npm test`
(with `NODE_OPTIONS=--experimental-vm-modules`). Focused regression tests:
column count per profile (1–4) across menu/wizard/board/library, module
filtering for all five modules, backend settings round-trip, editor defaults.
Manual: create/edit a student, choose 1/2/3/4 columns, toggle each module, enter
as that student, verify menu and grids; switch to another student.

## Implementation notes (2026-12-15)
- Backend `ProfileModules`/`ProfileModulesDto` add `presentation` and
  `communication`; defaults and Supabase mapping keep missing legacy keys as
  `true`.
- `StudentApp` derives active modules and filters the menu, guards disabled
  steps/restored progress, shows an accessible empty state when all modules are
  off, and passes `accessibility.scanColumns` to every student grid.
- `StudentLibrary` accepts `scanColumns`; `StudentEditor` exposes five module
  toggles and aligns new-profile defaults with the backend.
- Verified: frontend 169 tests + new SPEC-035 tests, typecheck, build,
  check:supabase; backend build/lint + 391 tests.
