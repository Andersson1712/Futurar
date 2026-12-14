# SPEC-029B — Presentaciones (tercer vertical, texto)

- Status: **approved** (owner, 2026-11-23); not started
- Depends on: SPEC-002 (ports), SPEC-004/005 (prompts/validación),
  SPEC-006/007 (jobs/SSE), SPEC-008 (persistencia/auditoría),
  SPEC-023 (catálogo), SPEC-027 (correlación/métricas),
  SPEC-029 (framework de verticales + patrón Diseños)
- Follow-ups: 029C Comunicación, 029E dedicatoria/favoritos para
  presentaciones, 031 export PDF/EPUB

## Objective

Agregar **Presentaciones** como tercer vertical sobre el framework de
SPEC-029: un deck de diapositivas **solo texto** generado por el mismo
wizard accesible (barrido o input directo), persistido con versiones y
auditoría, y leído diapositiva por diapositiva con TTS y navegación por
switch. Sin imágenes, sin editor, sin colaboración.

## Why

El propósito del producto es crear, guardar, leer y dedicar productos
digitales; hoy existen libros y diseños, y Presentaciones es el próximo
vertical declarado en `plan.md`. El pipeline ya está abstraído: este
SPEC reutiliza prompts versionados, validación, jobs/SSE, moderación,
límites, métricas y el patrón de persistencia de Diseños. Clonar el
wizard o el pipeline por vertical generaría deriva de prompts y huecos
de moderación.

## Design

### Contrato de entrada

`POST /api/v1/ai/presentations/generate` (202, `Idempotency-Key`
obligatorio, throttle 5/min, flag `PRESENTATION_ENDPOINTS_ENABLED`,
default `false`):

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

### Contrato de salida

JSON estricto (`additionalProperties: false`):

```ts
interface GeneratedPresentation {
  title: string;          // max 80
  slides: Array<{
    slideNumber: number;  // 1..slideCount, consecutivo
    title: string;        // max 60
    bullets: string[];    // 1..5, cada uno max 120
  }>;                     // exactamente slideCount
}
```

- La diapositiva 1 es portada: título + 1..3 bullets.
- Sin markdown, sin HTML, sin emojis obligatorios; texto plano es-AR.
- `slideCount` exacto: si el proveedor devuelve otra cantidad →
  `INVALID_OUTPUT` (502), nunca se recorta ni se completa en silencio.
- Moderación whole-word por audiencia, mismos códigos que libros/diseños
  (`CONTENT_BLOCKED` 422).
- Límites duros en el validador: título 80, título de slide 60, 1..5
  bullets, bullet 120, 3/5/8 slides.

### Backend

- `backend/src/ai/prompts/presentation/v1/`: `presentation.prompt.ts`,
  `presentation.schema.ts`, `index.ts`,
  `PRESENTATION_PROMPT_VERSION = 'presentation/v1'`.
- `PresentationPromptBuilder` (mismo patrón que book/design): mapea
  `purpose`, `topic`, `audience`, `slideCount`, `style`; guía por
  audiencia; salida JSON; sin imágenes.
- `PresentationOutputParser` + `PresentationOutputValidator` (strict,
  tolerante solo a fences de markdown como los existentes).
- `PresentationGenerationRunner` sobre el puerto `TEXT_GENERATOR`
  (Gemini default, OpenRouter opcional), con métricas de tokens/costo y
  `costUsd` tipado.
- Jobs/SSE reutilizados sin cambios (`JobRecord` ya es genérico).
- `backend/src/presentations/`: módulo, controller, service, DTOs,
  repository (Supabase + in-memory) y migración
  `0011_presentations.sql`:
  - `presentations` (id, teacher_id, profile_id, title,
    generation_job_id unique, is_favorite default false, soft delete,
    timestamps).
  - `presentation_versions` (id, presentation_id, version, content
    jsonb, prompt_version, model, cost_usd, created_at).
  - Índices por `teacher_id`, `profile_id`, `generation_job_id`;
    `deleted_at` para soft delete; sin bucket ni URLs firmadas.
- Endpoints docentes (scoped por JWT, mismos guards que books/designs):
  `GET /api/v1/presentations?profileId=`,
  `GET /api/v1/presentations/:id`,
  `DELETE /api/v1/presentations/:id` (soft delete).
- `PRESENTATION_ENDPOINTS_ENABLED=true` exige Supabase + proveedor de
  texto en el boot (misma regla ruidosa que `DESIGN_ENDPOINTS_ENABLED`).
- `PRESENTATION_ENDPOINTS_ENABLED` se documenta en
  `backend/.env.example` junto con los flags de Diseños/OpenRouter que
  hoy faltan.

### Frontend

- `services/backendPresentations.ts`: mismo patrón que
  `backendDesigns`/`bookGeneration` (JWT refresh/retry, SSE + polling,
  abort, mapeo snake↔camel, errores es-AR).
- Wizard (`StudentApp`): nueva opción “Presentación” en el menú y pasos
  `SELECT_PRESENTATION_PURPOSE` → `SELECT_PRESENTATION_TOPIC` (input de
  texto) → `SELECT_PRESENTATION_SLIDES` → `SELECT_PRESENTATION_STYLE` →
  `GENERATING_PRESENTATION`.
- El input de texto pausa el barrido mientras tiene foco, no secuestra
  el teclado y vuelve al grid con una salida explícita; `pointerdown`
  sigue ganando al foco del scan.
- Visor nuevo `PresentationReader`: navegación anterior/siguiente por
  botones grandes + switch, indicador visible y hablado
  `Página X de Y`, TTS del título y los bullets, foco visible, targets
  ≥44 px, sin autoplay ni movimiento automático.
- Biblioteca: presentaciones junto a libros y diseños (merge
  read-only), icono/tipo propio, sin duplicar guardados legacy.
- i18n es-AR con `t()`; cero strings hardcodeados; claves nuevas en
  `utils/messages.ts`.
- Fuera del visor: dedicatoria, favoritos y edición. 029B muestra el
  deck de solo lectura.

## Acceptance criteria

- [ ] `POST /ai/presentations/generate` → 202 + job → driver inline →
  `GET /ai/jobs/:id` terminal → `GET /presentations/:id` devuelve el
  schema validado con exactamente `slideCount` slides.
- [ ] Un output con cantidad de slides distinta, bullets fuera de rango
  o campos extra → `INVALID_OUTPUT` (502), sin persistencia parcial.
- [ ] Contenido bloqueado por audiencia → `CONTENT_BLOCKED` (422).
- [ ] `Idempotency-Key` repetida → mismo job, una sola presentación.
- [ ] `GET /presentations?profileId=` lista solo las del docente y
  excluye soft-deleted; `DELETE` es soft delete.
- [ ] 401 sin JWT; 403/404 al intentar leer una presentación ajena.
- [ ] Frontend: wizard completo con mocks y con backend real; visor con
  anterior/siguiente, indicador `Página X de Y`, TTS y scan; axe sin
  violaciones; reduced motion respetado.
- [ ] `npm test`, `npm run test:e2e`, `npm run build`, `npm run lint`
  (backend) + `typecheck`, `check:supabase`, `npm test` (frontend)
  verdes. Owner aplica `0011` y habilita el flag.

## Edge cases

- `topic` vacío o solo espacios → 400; >140 → 400.
- `slideCount` fuera de `3|5|8` → 400.
- Proveedor devuelve 0 slides, slides duplicadas o `slideNumber`
  incorrecto → `INVALID_OUTPUT`.
- Texto con fences ```json → parser tolerante; con markdown interno →
  se limpia o falla por schema, nunca se persiste crudo.
- Timeout/5xx del proveedor → retries + breaker existentes, job
  `failed`, sin persistencia parcial.
- Docente sin perfil / `profileId` de otro docente → mismo
  comportamiento que books/designs (scoped, no fuga).
- TTS sin voz es-AR → orden existente es-AR→es-419→es-US; si no hay
  voz, el texto sigue visible y navegable.
- Cambio de slide con lector de pantalla → anuncio una sola vez
  (`aria-live`), sin re-anunciar en cada render.
- Deck generado con `slideCount` 8 en móvil: scroll vertical permitido,
  nunca `overflow: hidden` global.

## File impact

- Backend nuevo: `backend/src/ai/prompts/presentation/v1/*`,
  `backend/src/ai/domain/presentation-generation.types.ts`,
  `backend/src/ai/dto/{generate-presentation-request,generated-presentation}.dto.ts`,
  `backend/src/ai/application/presentation-*`,
  `backend/src/presentations/*`,
  `backend/supabase/migrations/0011_presentations.sql`.
- Backend modificado: `ai.module.ts` (wiring), `app.module.ts`
  (módulo), `config/env.validation.ts` + `.env.example` (flag),
  `ai/domain/ports` solo si hace falta un tipo compartido (no cambiar
  firmas existentes).
- Frontend nuevo: `services/backendPresentations.ts`,
  `components/PresentationReader.tsx` + tests.
- Frontend modificado: `StudentApp.tsx` (wizard/estado),
  `StudentLibrary.tsx` (merge/tipo), `utils/messages.ts` (i18n),
  `types.ts` solo si el tipo `Story` necesita el vertical.
- Docs: este SPEC, `plan.md`, `MEMORY.md`, OpenAPI autogenerado.

## Approved decisions (2026-11-23)

1. [x] 029B es **solo texto**: sin imágenes ni temas visuales por slide.
2. [x] `slideCount` fijo en **3/5/8** (no slider libre) para no romper el
   barrido ni la carga cognitiva.
3. [x] `purpose` enum **school/birthday/project/other** (selección por
   scan); `topic` es el único texto libre.
4. [x] Dedicatoria/favoritos de presentaciones quedan para **029E**, no
   en este SPEC.
