# SPEC-029B — Presentaciones (tercer vertical, texto)

Feature document. Approved by owner 2026-11-23 (`docs/specs/SPEC-029B.md`).
Implementation started 2026-12-13 on branch `feat/spec-029b-presentations` from `dev`.

## Specs

S1. `POST /api/v1/ai/presentations/generate` (202, `Idempotency-Key`
obligatorio, throttle 5/min, flag `PRESENTATION_ENDPOINTS_ENABLED`,
default `false`), con el DTO exacto:

```ts
interface GeneratePresentationRequestDto {
  purpose: 'school' | 'birthday' | 'project' | 'other';
  topic: string;          // 3..140 caracteres, texto plano
  audience: 'child' | 'teen' | 'adult'; // default 'child'
  slideCount: 3 | 5 | 8;  // default 5
  style: string;          // 1..80 caracteres
  profileId?: string;     // uuid opcional, scoped al docente
}
```

S2. Salida JSON estricta (`additionalProperties: false`) con
`title` (max 80), `slides[]` con `slideNumber` 1..slideCount consecutivo,
`title` max 60, `bullets` 1..5 de max 120 cada uno, y **exactamente
`slideCount`** slides: "si el proveedor devuelve otra cantidad →
`INVALID_OUTPUT` (502), nunca se recorta ni se completa en silencio".

S3. Moderación whole-word por audiencia, mismos códigos que libros y
diseños: `CONTENT_BLOCKED` (422).

S4. Backend: `backend/src/ai/prompts/presentation/v1/` con
`PRESENTATION_PROMPT_VERSION = 'presentation/v1'`,
`PresentationPromptBuilder`, `PresentationOutputParser`,
`PresentationOutputValidator`, `PresentationGenerationRunner` sobre el
puerto `TEXT_GENERATOR`. `backend/src/presentations/`: módulo,
controller, service, DTOs, repository (Supabase + in-memory).

S5. Persistencia en `0011_presentations.sql`: `presentations` (id,
teacher_id, profile_id, title, generation_job_id unique, is_favorite
default false, soft delete, timestamps) y `presentation_versions` (id,
presentation_id, version, content jsonb, prompt_version, model,
cost_usd, created_at); índices por `teacher_id`, `profile_id`,
`generation_job_id`; "sin bucket ni URLs firmadas".

S6. Endpoints docentes scoped por JWT: `GET /api/v1/presentations?profileId=`,
`GET /api/v1/presentations/:id`, `DELETE /api/v1/presentations/:id`
(soft delete). Aceptación: "401 sin JWT; 403/404 al intentar leer una
presentación ajena".

S7. `PRESENTATION_ENDPOINTS_ENABLED=true` exige Supabase + proveedor de
texto en el boot, "misma regla ruidosa que `DESIGN_ENDPOINTS_ENABLED`".

S8. Frontend: `services/backendPresentations.ts` con el patrón de
`backendDesigns`/`bookGeneration` (JWT refresh/retry, SSE + polling,
abort, mapeo snake↔camel, errores es-AR); wizard en `StudentApp` con
`SELECT_PRESENTATION_PURPOSE` → `SELECT_PRESENTATION_TOPIC` →
`SELECT_PRESENTATION_SLIDES` → `SELECT_PRESENTATION_STYLE` →
`GENERATING_PRESENTATION`; el input de texto "pausa el barrido mientras
tiene foco" y `pointerdown` sigue ganando al foco del scan.

S9. `PresentationReader`: navegación anterior/siguiente por botones
grandes + switch, indicador visible y hablado `Página X de Y`, TTS del
título y los bullets, targets ≥44 px, "sin autoplay ni movimiento
automático".

S10. Biblioteca: presentaciones junto a libros y diseños (merge
read-only), icono/tipo propio, sin duplicar guardados legacy. i18n es-AR
con `t()`; "cero strings hardcodeados"; claves nuevas en
`utils/messages.ts`. Fuera de 029B: dedicatoria, favoritos y edición
(van a 029E).

S11. Verificación: `npm test`, `npm run test:e2e`, `npm run build`,
`npm run lint` (backend) + `typecheck`, `check:supabase`, `npm test`
(frontend) verdes. El owner aplica `0011` y habilita el flag.

## Tasks

| ID | Tarea | Specs | Ruta | Commit |
| --- | --- | --- | --- | --- |
| 029B-1 | Prompts `presentation/v1` + tipos de dominio + parser/validator | S2, S3, S4 | inline (parent; writers sin raíz Git) | a28a2b2 |
| 029B-2 | Módulo `presentations` (controller/service/DTO/repository) + wiring + flag de boot | S1, S4, S6, S7 | inline (parent) | a28a2b2 |
| 029B-3 | Migración `0011_presentations.sql` | S5 | inline (parent) | a28a2b2 |
| 029B-4 | `services/backendPresentations.ts` + tests | S8 | inline (parent) | 8d75f19 |
| 029B-5 | Wizard en `StudentApp` (pasos + input de texto que pausa el barrido) | S8 | inline (parent) | 23fe3b2 |
| 029B-6 | `PresentationReader` + claves i18n en `utils/messages.ts` | S9, S10 | inline (parent) | 66c9b17 |
| 029B-7 | Merge en biblioteca (`StudentLibrary`) con tipo propio | S10 | inline (parent) | 23fe3b2 |
| 029B-8 | Verificación completa (suite, e2e, build, lint, typecheck) | S11 | inline (parent) | 23fe3b2+ |
| 029B-9 | Docs (`plan.md`, `MEMORY.md`, OpenAPI) + push/PR | S11 | owner | — |

## Log

L1 (2026-12-13, owner, verbatim): "en el proyecto de futurar necesito que
analices que tenemos pendiente para que el proyecto ya pueda estar
funcional al igual al parecer se habia estructurado unas tareas para
designar a otros programadores consideremos eso tambien para que
iniciemos a trabajar"

L2 (2026-12-13, owner, verbatim): "trabajar el punto 2 y 3 que indicaste
del orden que propusiste es que no puedo mandar a main por que primero
lo debemos probar en dev que funcione por eso habilita para que ya
podamos utilizar la IA"

L3 (2026-12-13, parent, evidence): punto 2 aplicado — `plan.md`
("Estado actual", EPIC 9.1, registro de SPECs) y `MEMORY.md` dicen
"aprobada; sin iniciar"; `docs/specs/SPEC-023C|028|029|033` pasan a
`Status: implemented` con su PR de merge.

L4 (2026-12-13, parent, boundary): la política de seguridad del harness
rechaza toda lectura o escritura que nombre `backend/.env.example` y
`backend/.env`; 029B-2 y el habilitado de IA en dev no pueden tocar esos
archivos. Requiere decisión del owner.

L5 (2026-12-13, parent, boundary): los `gentle-ai-worker` no arrancan en
esta sesión — el cwd es `/home/go-developer/Escritorio/Futurar`, que no
es la raíz Git del repo, y el bootstrap del writer exige la raíz original
segura (`Writer bootstrap requires the original safe project root`). El
carril se hizo inline. Para delegar de nuevo, abrir la sesión en
`/home/go-developer/Escritorio/Futurar/Futurar`.

L6 (2026-12-13, parent, evidence): commits 8fbfb68 (docs/roadmap),
a28a2b2 (backend SPEC-029B), 8d75f19 (servicio frontend), 66c9b17
(PresentationReader + i18n). Verificado: `npm run build` (backend)
limpio; jest backend 63 suites / 347 tests verdes (21 nuevos del vertical);
vitest `services/backendPresentations.test.ts` 5/5 y
`components/PresentationReader.test.tsx` 5/5; `tsc --noEmit` frontend
limpio.

L7 (2026-12-13, parent, pending): quedan 029B-5 (wizard en
`StudentApp.tsx`) y 029B-7 (merge en `StudentLibrary.tsx`), más 029B-8
(verificación completa: e2e, lint backend) y 029B-9 (docs/PR). El lector
existe pero todavía no tiene entrada en el wizard.

L8 (2026-12-13, parent, evidence): 029B-5 y 029B-7 cerrados en `23fe3b2`
(opción de menú Presentación, pasos purpose/topic/slides/style, formulario
de tema que reemplaza la grilla de barrido mientras tiene foco, generación
hacia el lector, y presentaciones mergeadas read-only en la biblioteca con
su propio camino de detalle). Extendidas las uniones persistidas de
`progressStore` y de la config de historia al nuevo vertical.

L9 (2026-12-13, parent, evidence): verificación 029B-8. Backend:
`npm run lint` limpio (`0adb9f1`-style pass en el commit siguiente),
`npm run build` limpio, jest 63 suites / 347 tests. Frontend: `tsc --noEmit`
limpio, vitest 29 archivos / 145 tests, `npm run build` OK (solo el warning
preexistente de chunk >500 kB), `check:supabase` OK. E2E Playwright:
ver resultado del job lanzado junto a este registro.

L10 (2026-12-13, parent, boundary): el owner editó `backend/.env.example`
(`AI_ENDPOINTS_ENABLED` y `BOOK_IMAGES_ENABLED` a `true`) en vez de
`backend/.env`. `.env.example` es la plantilla versionada y el backend NO la
lee: la IA sigue apagada hasta que el cambio vaya a `backend/.env`. Pendiente
también agregar a la plantilla `DESIGN_ENDPOINTS_ENABLED`,
`PRESENTATION_ENDPOINTS_ENABLED` y `LOG_LEVEL`.

L11 (2026-12-13, parent, evidence): 029B-8 cerrado. `npm run lint` (backend)
limpio; `npm run build` (backend) limpio; jest 63 suites / 347 tests;
`tsc --noEmit` limpio; vitest 29 archivos / 145 tests; `npm run build`
(frontend) OK con el warning preexistente de chunk >500 kB; `check:supabase`
OK. E2E nuevo `e2e/presentation-entry.spec.ts` (wizard → lector, biblioteca,
error localizado) 6/6. Suite e2e completa: 26 passed, 1 skipped, 1 failed por
un timeout de página en blanco en `student-entry.spec.ts` (desktop); ese
spec pasa 4/4 aislado y el mismo síntoma apareció antes en otro test y se
curó al reintentar: es flake de arranque bajo 4 workers, no del vertical.

L12 (2026-12-13, parent, pending): queda 029B-9 — PR de
`feat/spec-029b-presentations` a `dev`, actualizar el registro de SPECs al
mergear y que el owner aplique `0011_presentations.sql` y prenda
`PRESENTATION_ENDPOINTS_ENABLED` en `backend/.env`.
