/**
 * SPEC-038 S2–S11 — Book contract E2E over the real AppModule.
 *
 * In-memory repositories/storage, deterministic provider stub: asserts
 * request → captured prompt → validated/persisted job + book for sizes,
 * required values, style/images, audience moderation, dedication, custom
 * structure, profile defaults, error mapping, idempotency and usage.
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { BOOK_REPOSITORY } from '../src/books/book.repository';
import type { BookRepository } from '../src/books/book.repository';
import { JOB_REPOSITORY } from '../src/jobs/job.repository';
import type { JobRepository } from '../src/jobs/job.repository';
import { ProfilesService } from '../src/profiles/profiles.service';
import { CORRELATION_ID_HEADER } from '../src/observability/correlation-id';
import {
  E2E_CORRELATION_ID,
  E2E_TEST_TOKEN,
  E2E_TEST_USER_ID,
  VALID_GENERATE_BODY,
  buildValidBookText,
  closeAiE2ETestApp,
  createAiE2ETestApp,
} from './test-app';

const AUTH_HEADER = `Bearer ${E2E_TEST_TOKEN}`;

function uniqueKey(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

interface CreatedJobBody {
  jobId: string;
  status: string;
}

interface PolledJobBody {
  id: string;
  status: string;
  bookId?: string;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number | null;
  book?: {
    id?: string;
    title?: string;
    totalPages?: number;
    storySize?: string;
    audience?: string;
    customStructure?: string;
    dedication?: string;
    dedicationTo?: string;
    dedicationReason?: string;
    dedicationPosition?: string;
    pages?: Array<{
      pageNumber: number;
      content: string;
      imagePrompt?: string;
      imageUrl?: string;
    }>;
  };
}

interface CapturedPrompt {
  prompt: string;
  systemInstruction?: string;
}

function generate(
  app: INestApplication<App>,
  body: unknown,
  key: string,
) {
  return request(app.getHttpServer())
    .post('/api/v1/ai/books/generate')
    .set('Authorization', AUTH_HEADER)
    .set('Idempotency-Key', key)
    .set(CORRELATION_ID_HEADER, E2E_CORRELATION_ID)
    .send(body as object);
}

async function pollJob(
  app: INestApplication<App>,
  jobId: string,
): Promise<PolledJobBody> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/ai/jobs/${jobId}`)
      .set('Authorization', AUTH_HEADER)
      .expect(200);
    const job = response.body as PolledJobBody;
    if (job.status === 'completed' || job.status === 'failed') return job;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Job ${jobId} did not reach a terminal state`);
}

function lastPrompt(mockTextGenerate: jest.Mock): CapturedPrompt {
  const calls = mockTextGenerate.mock.calls as Array<[CapturedPrompt]>;
  return calls[calls.length - 1][0];
}

function mutateBookText(
  text: string,
  mutate: (book: {
    title: string;
    pages: Array<{
      pageNumber: number;
      content: string;
      imagePrompt: string;
    }>;
  }) => void,
): string {
  const parsed = JSON.parse(text) as {
    title: string;
    pages: Array<{
      pageNumber: number;
      content: string;
      imagePrompt: string;
    }>;
  };
  mutate(parsed);
  return JSON.stringify(parsed);
}

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 2_000,
): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error('Timed out waiting for condition');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('Book contract E2E (SPEC-038, mocked provider)', () => {
  let app: INestApplication<App>;
  let books: BookRepository;
  let jobs: JobRepository;
  let profiles: ProfilesService;
  let mockTextGenerate: jest.Mock;
  let mockImageGenerate: jest.Mock;
  let storedFiles: Map<string, Buffer>;

  beforeAll(async () => {
    const context = await createAiE2ETestApp();
    app = context.app;
    books = app.get(BOOK_REPOSITORY);
    jobs = app.get(JOB_REPOSITORY);
    profiles = app.get(ProfilesService);
    mockTextGenerate = context.mockTextGenerate;
    mockImageGenerate = context.mockImageGenerate;
    storedFiles = context.storedFiles;
  }, 60_000);

  beforeEach(() => {
    mockTextGenerate.mockReset();
    mockImageGenerate.mockReset();
    mockTextGenerate.mockResolvedValue({
      text: buildValidBookText({ pages: 5 }),
      model: 'e2e-mock-model',
      usage: { inputTokens: 10, outputTokens: 20 },
    });
  });

  afterAll(async () => {
    await closeAiE2ETestApp(app);
  });

  it('propagates all wizard choices to prompt, job and persisted book (S2/S3/S4/S6/S7/S11)', async () => {
    const body = {
      protagonist: 'Un dragón curioso',
      scenery: 'Un bosque mágico',
      mission: 'Encontrar la estrella perdida',
      style: 'Acuarela',
      storySize: 'medium',
      audience: 'teen',
      customStructure: 'Primero la luna, después el mar',
      dedication: { to: 'Abuela', reason: 'su cumpleaños', position: 'end' },
    } as const;
    mockTextGenerate.mockResolvedValue({
      text: buildValidBookText({
        pages: 10,
        protagonist: body.protagonist,
        scenery: body.scenery,
        mission: body.mission,
        style: body.style,
      }),
      model: 'e2e-mock-model',
      usage: { inputTokens: 11, outputTokens: 22 },
    });

    const created = await generate(
      app,
      body,
      uniqueKey('contract-full'),
    ).expect(202);
    const createdBody = created.body as CreatedJobBody;
    expect(createdBody.status).toBe('completed');

    const captured = lastPrompt(mockTextGenerate);
    expect(captured.prompt).toContain('Exactamente 10 páginas');
    expect(captured.prompt).toContain(body.protagonist);
    expect(captured.prompt).toContain(body.scenery);
    expect(captured.prompt).toContain(body.mission);
    expect(captured.prompt).toContain(body.style);
    expect(captured.prompt).toContain(body.customStructure);
    expect(captured.prompt).toContain('dedicada a "Abuela"');
    expect(captured.prompt).toContain('su cumpleaños');
    expect(captured.prompt).toContain('al final');
    expect(captured.systemInstruction).toContain('adolescentes');

    const job = await pollJob(app, createdBody.jobId);
    expect(job).toMatchObject({
      status: 'completed',
      inputTokens: 11,
      outputTokens: 22,
      costUsd: null,
    });
    expect(job.book).toMatchObject({
      totalPages: 10,
      storySize: 'medium',
      audience: 'teen',
      customStructure: body.customStructure,
      dedicationTo: 'Abuela',
      dedicationReason: 'su cumpleaños',
      dedicationPosition: 'end',
      protagonist: body.protagonist,
      scenery: body.scenery,
      mission: body.mission,
      style: body.style,
    });
    expect(job.book?.pages?.map((page) => page.pageNumber)).toEqual(
      Array.from({ length: 10 }, (_, index) => index + 1),
    );
    expect(
      job.book?.pages?.every((page) => page.imageUrl === undefined),
    ).toBe(true);

    const stored = await jobs.findById(createdBody.jobId);
    expect(stored).toMatchObject({
      inputTokens: 11,
      outputTokens: 22,
      costUsd: null,
    });

    const persisted = await books.findById(
      job.bookId ?? '',
      E2E_TEST_USER_ID,
    );
    expect(persisted?.version.audit).toMatchObject({
      inputTokens: 11,
      outputTokens: 22,
      costUsd: null,
      generationJobId: createdBody.jobId,
    });
    expect(persisted?.version.config).toMatchObject({
      storySize: 'medium',
      audience: 'teen',
      customStructure: body.customStructure,
    });
    expect(persisted?.version.pages).toHaveLength(10);
    expect(persisted?.dedication).toEqual(body.dedication);

    const detail = await request(app.getHttpServer())
      .get(`/api/v1/books/${job.bookId ?? ''}`)
      .set('Authorization', AUTH_HEADER)
      .expect(200);
    expect(detail.body as Record<string, unknown>).toMatchObject({
      totalPages: 10,
      storySize: 'medium',
      audience: 'teen',
      customStructure: body.customStructure,
      dedicationTo: 'Abuela',
      dedicationReason: 'su cumpleaños',
      dedicationPosition: 'end',
    });
  });

  it('uses exact 5/10/15 page counts per resolved size (S2)', async () => {
    for (const [storySize, count] of [
      ['small', 5],
      ['medium', 10],
      ['large', 15],
    ] as const) {
      mockTextGenerate.mockResolvedValueOnce({
        text: buildValidBookText({ pages: count }),
        model: 'e2e-mock-model',
        usage: { inputTokens: 10, outputTokens: 20 },
      });

      const created = await generate(
        app,
        { ...VALID_GENERATE_BODY, storySize },
        uniqueKey(`size-${storySize}`),
      ).expect(202);
      const createdBody = created.body as CreatedJobBody;
      expect(lastPrompt(mockTextGenerate).prompt).toContain(
        `Exactamente ${count} páginas`,
      );
      const job = await pollJob(app, createdBody.jobId);
      expect(job.book?.totalPages).toBe(count);
      expect(job.book?.pages?.map((page) => page.pageNumber)).toEqual(
        Array.from({ length: count }, (_, index) => index + 1),
      );
    }
  });

  it('rejects wrong counts, empty pages and missing required values with 502 and no persistence (S2/S3/S9)', async () => {
    const before = (await books.listByUser(E2E_TEST_USER_ID)).length;
    const missingMission = mutateBookText(
      buildValidBookText({ pages: 5 }),
      (book) => {
        for (const page of book.pages) {
          page.content = page.content.replace(
            VALID_GENERATE_BODY.mission,
            'Otra cosa distinta',
          );
        }
      },
    );
    const emptyPage = mutateBookText(
      buildValidBookText({ pages: 5 }),
      (book) => {
        book.pages[2].content = '   ';
      },
    );

    for (const [key, text] of [
      ['wrong-count', buildValidBookText({ pages: 4 })],
      ['empty-page', emptyPage],
      ['missing-mission', missingMission],
    ] as const) {
      mockTextGenerate.mockResolvedValueOnce({
        text,
        model: 'e2e-mock-model',
      });
      const response = await generate(
        app,
        VALID_GENERATE_BODY,
        uniqueKey(key),
      ).expect(502);
      expect(response.body).toMatchObject({ code: 'INVALID_OUTPUT' });
    }

    expect((await books.listByUser(E2E_TEST_USER_ID)).length).toBe(before);
    expect(storedFiles.size).toBe(0);
  });

  it('moderates request and generated output by audience (S5/S9)', async () => {
    const before = (await books.listByUser(E2E_TEST_USER_ID)).length;
    const callsBefore = mockTextGenerate.mock.calls.length;

    for (const [key, overrides] of [
      ['style-blocked', { style: 'Horror' }],
      [
        'dedication-blocked',
        { dedication: { to: 'Ana', reason: 'por su sangre', position: 'start' } },
      ],
      ['structure-blocked', { customStructure: 'Una guerra sangrienta' }],
    ] as const) {
      const response = await generate(
        app,
        { ...VALID_GENERATE_BODY, ...overrides },
        uniqueKey(key),
      ).expect(422);
      expect(response.body).toMatchObject({ code: 'CONTENT_BLOCKED' });
    }
    expect(mockTextGenerate.mock.calls.length).toBe(callsBefore);

    const adultMission = 'Quiere matar al ogro';
    mockTextGenerate.mockResolvedValueOnce({
      text: buildValidBookText({ pages: 5, mission: adultMission }),
      model: 'e2e-mock-model',
      usage: { inputTokens: 10, outputTokens: 20 },
    });
    const adult = await generate(
      app,
      {
        ...VALID_GENERATE_BODY,
        audience: 'adult',
        mission: adultMission,
      },
      uniqueKey('adult-allowed'),
    ).expect(202);
    expect((adult.body as CreatedJobBody).status).toBe('completed');
    expect(lastPrompt(mockTextGenerate).systemInstruction).toContain(
      'personas adultas',
    );

    const blockedOutput = mutateBookText(
      buildValidBookText({ pages: 5 }),
      (book) => {
        book.pages[0].content += ' Hay mucha sangre en el bosque.';
      },
    );
    mockTextGenerate.mockResolvedValueOnce({
      text: blockedOutput,
      model: 'e2e-mock-model',
    });
    const blocked = await generate(
      app,
      VALID_GENERATE_BODY,
      uniqueKey('output-blocked'),
    ).expect(422);
    expect(blocked.body).toMatchObject({ code: 'CONTENT_BLOCKED' });

    // The adult book persisted; neither blocked request added a book.
    expect((await books.listByUser(E2E_TEST_USER_ID)).length).toBe(before + 1);
  });

  it('resolves defaults request > profile > medium/child and applies them to moderation (S8)', async () => {
    const profile = await profiles.create('teacher-1', { name: 'Ana' });
    await profiles.saveSettings(profile.id, 'teacher-1', {
      bookStorySize: 'small',
      bookAudience: 'adult',
    });
    const profileMission = 'Quiere matar al ogro';
    mockTextGenerate.mockResolvedValueOnce({
      text: buildValidBookText({
        pages: 5,
        mission: profileMission,
        protagonist: 'Un dragon curioso',
        scenery: 'Un bosque magico',
      }),
      model: 'e2e-mock-model',
    });

    const fromProfile = await generate(
      app,
      {
        protagonist: VALID_GENERATE_BODY.protagonist,
        scenery: VALID_GENERATE_BODY.scenery,
        mission: profileMission,
        style: VALID_GENERATE_BODY.style,
        profileId: profile.id,
      },
      uniqueKey('profile-defaults'),
    ).expect(202);
    const profileJob = await pollJob(
      app,
      (fromProfile.body as CreatedJobBody).jobId,
    );
    expect(lastPrompt(mockTextGenerate).prompt).toContain(
      'Exactamente 5 páginas',
    );
    expect(lastPrompt(mockTextGenerate).systemInstruction).toContain(
      'personas adultas',
    );
    expect(profileJob.book).toMatchObject({
      storySize: 'small',
      audience: 'adult',
    });

    // Explicit request fields override the profile defaults.
    mockTextGenerate.mockResolvedValueOnce({
      text: buildValidBookText({ pages: 15 }),
      model: 'e2e-mock-model',
    });
    const explicit = await generate(
      app,
      {
        ...VALID_GENERATE_BODY,
        profileId: profile.id,
        storySize: 'large',
        audience: 'child',
      },
      uniqueKey('profile-override'),
    ).expect(202);
    const explicitJob = await pollJob(
      app,
      (explicit.body as CreatedJobBody).jobId,
    );
    expect(lastPrompt(mockTextGenerate).prompt).toContain(
      'Exactamente 15 páginas',
    );
    expect(lastPrompt(mockTextGenerate).systemInstruction).toContain(
      'niñas y niños de 5 a 8 años',
    );
    expect(explicitJob.book).toMatchObject({
      storySize: 'large',
      audience: 'child',
    });

    // No profile and no request fields fall back to medium/child.
    mockTextGenerate.mockResolvedValueOnce({
      text: buildValidBookText({ pages: 10 }),
      model: 'e2e-mock-model',
    });
    const fallback = await generate(
      app,
      {
        protagonist: VALID_GENERATE_BODY.protagonist,
        scenery: VALID_GENERATE_BODY.scenery,
        mission: VALID_GENERATE_BODY.mission,
        style: VALID_GENERATE_BODY.style,
      },
      uniqueKey('fallback-defaults'),
    ).expect(202);
    const fallbackJob = await pollJob(
      app,
      (fallback.body as CreatedJobBody).jobId,
    );
    expect(lastPrompt(mockTextGenerate).prompt).toContain(
      'Exactamente 10 páginas',
    );
    expect(lastPrompt(mockTextGenerate).systemInstruction).toContain(
      'niñas y niños de 5 a 8 años',
    );
    expect(fallbackJob.book).toMatchObject({
      storySize: 'medium',
      audience: 'child',
    });
  });

  it('validates dedication boundaries, blank custom structure and PII non-leak (S6/S7)', async () => {
    const profile = await profiles.create('teacher-1', {
      name: 'Ana',
      notes: 'private-teacher-note',
    });
    const reason = 'x'.repeat(200);
    mockTextGenerate.mockResolvedValueOnce({
      text: buildValidBookText({ pages: 5 }),
      model: 'e2e-mock-model',
    });

    const created = await generate(
      app,
      {
        ...VALID_GENERATE_BODY,
        profileId: profile.id,
        customStructure: '   ',
        dedication: { to: 'Ana', reason, position: 'start' },
      },
      uniqueKey('dedication-200'),
    ).expect(202);
    const job = await pollJob(app, (created.body as CreatedJobBody).jobId);

    const captured = lastPrompt(mockTextGenerate);
    expect(captured.prompt).toContain(`"${reason}"`);
    expect(captured.prompt).toContain('al comienzo');
    expect(captured.prompt).not.toContain('Estructura adicional');
    expect(captured.prompt).toContain('arco completo');
    expect(captured.prompt).not.toContain(profile.id);
    expect(captured.prompt).not.toContain('private-teacher-note');
    expect(job.book).toMatchObject({
      dedicationTo: 'Ana',
      dedicationReason: reason,
      dedicationPosition: 'start',
    });
    expect(job.book?.customStructure).toBeUndefined();

    const detail = await request(app.getHttpServer())
      .get(`/api/v1/books/${job.bookId ?? ''}`)
      .set('Authorization', AUTH_HEADER)
      .expect(200);
    const serialized = JSON.stringify(detail.body);
    expect(serialized).not.toContain(profile.id);
    expect(serialized).not.toContain('private-teacher-note');
    expect((detail.body as { dedicationReason?: string }).dedicationReason).toBe(
      reason,
    );

    const before = (await books.listByUser(E2E_TEST_USER_ID)).length;
    const callsBefore = mockTextGenerate.mock.calls.length;
    for (const [key, dedication] of [
      [
        'reason-too-long',
        { to: 'Ana', reason: 'x'.repeat(201), position: 'start' },
      ],
      ['blank-to', { to: '   ', reason: 'ok', position: 'start' }],
    ] as const) {
      const response = await generate(
        app,
        { ...VALID_GENERATE_BODY, dedication },
        uniqueKey(key),
      ).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    }
    expect(mockTextGenerate.mock.calls.length).toBe(callsBefore);
    expect((await books.listByUser(E2E_TEST_USER_ID)).length).toBe(before);
  });

  it('replays sequential and concurrent retries with one job/book and 409 on payload change (S10)', async () => {
    const before = (await books.listByUser(E2E_TEST_USER_ID)).length;
    const key = uniqueKey('concurrent');
    const callsBefore = mockTextGenerate.mock.calls.length;
    let release!: (value: unknown) => void;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    mockTextGenerate.mockImplementationOnce(async () => {
      await gate;
      return {
        text: buildValidBookText({ pages: 5 }),
        model: 'e2e-mock-model',
        usage: { inputTokens: 10, outputTokens: 20 },
      };
    });

    const firstPromise = generate(app, VALID_GENERATE_BODY, key)
      .expect(202)
      .then((response) => response);
    const secondPromise = generate(app, VALID_GENERATE_BODY, key)
      .expect(202)
      .then((response) => response);
    await waitFor(
      () => mockTextGenerate.mock.calls.length > callsBefore,
    );
    release(undefined);
    const [first, second] = await Promise.all([firstPromise, secondPromise]);

    expect(second.body).toEqual(first.body);
    expect(mockTextGenerate.mock.calls.length - callsBefore).toBe(1);
    expect((await books.listByUser(E2E_TEST_USER_ID)).length).toBe(
      before + 1,
    );

    const replay = await generate(
      app,
      VALID_GENERATE_BODY,
      key,
    ).expect(202);
    expect(replay.body).toEqual(first.body);
    expect((await books.listByUser(E2E_TEST_USER_ID)).length).toBe(
      before + 1,
    );

    await generate(
      app,
      { ...VALID_GENERATE_BODY, mission: 'Otra mision distinta' },
      key,
    ).expect(409);

    // A failed first attempt replays the same failure without a new job/book.
    const failedKey = uniqueKey('failed-replay');
    mockTextGenerate.mockReset();
    mockTextGenerate.mockRejectedValueOnce(new Error('provider boom'));
    const failed = await generate(
      app,
      VALID_GENERATE_BODY,
      failedKey,
    ).expect(500);
    const callsAfterFailure = mockTextGenerate.mock.calls.length;
    mockTextGenerate.mockResolvedValue({
      text: buildValidBookText({ pages: 5 }),
      model: 'e2e-mock-model',
    });
    const failedReplay = await generate(
      app,
      VALID_GENERATE_BODY,
      failedKey,
    ).expect(500);
    expect(failedReplay.body).toEqual(failed.body);
    expect(mockTextGenerate.mock.calls.length).toBe(callsAfterFailure);
    expect((await books.listByUser(E2E_TEST_USER_ID)).length).toBe(
      before + 1,
    );
  });
});

describe('Book contract E2E with images enabled (SPEC-038 S4/S9/S11)', () => {
  let app: INestApplication<App>;
  let books: BookRepository;
  let mockTextGenerate: jest.Mock;
  let mockImageGenerate: jest.Mock;
  let storedFiles: Map<string, Buffer>;

  beforeAll(async () => {
    const context = await createAiE2ETestApp({ bookImagesEnabled: true });
    app = context.app;
    books = app.get(BOOK_REPOSITORY);
    mockTextGenerate = context.mockTextGenerate;
    mockImageGenerate = context.mockImageGenerate;
    storedFiles = context.storedFiles;
  }, 60_000);

  beforeEach(() => {
    mockTextGenerate.mockReset();
    mockImageGenerate.mockReset();
    mockTextGenerate.mockResolvedValue({
      text: buildValidBookText({ pages: 5 }),
      model: 'e2e-mock-model',
      usage: { inputTokens: 100, outputTokens: 200, costUsd: 0.0042 },
    });
    mockImageGenerate.mockResolvedValue({
      data: Buffer.from('fake-png-bytes'),
      mimeType: 'image/png',
      model: 'e2e-mock-image-model',
      usage: { costUsd: 0.001 },
    });
  });

  afterAll(async () => {
    await closeAiE2ETestApp(app);
  });

  it('requires the style in every imagePrompt and aggregates image cost/tokens (S4/S11)', async () => {
    const created = await generate(
      app,
      VALID_GENERATE_BODY,
      uniqueKey('images-happy'),
    ).expect(202);
    const createdBody = created.body as CreatedJobBody;
    expect(createdBody.status).toBe('completed');

    expect(lastPrompt(mockTextGenerate).prompt).toContain(
      'estilo visual elegido',
    );
    expect(mockImageGenerate).toHaveBeenCalledTimes(5);
    const imageCalls = mockImageGenerate.mock.calls as Array<
      [{ prompt: string }]
    >;
    for (const [request] of imageCalls) {
      expect(request.prompt).toContain(VALID_GENERATE_BODY.style);
    }

    const job = await pollJob(app, createdBody.jobId);
    expect(job).toMatchObject({
      status: 'completed',
      inputTokens: 100,
      outputTokens: 200,
    });
    expect(job.costUsd).toBeCloseTo(0.0092, 6);
    expect(
      job.book?.pages?.every(
        (page) => typeof page.imageUrl === 'string',
      ),
    ).toBe(true);

    const stored = await books.findById(
      job.bookId ?? '',
      E2E_TEST_USER_ID,
    );
    expect(stored?.version.audit.inputTokens).toBe(100);
    expect(stored?.version.audit.outputTokens).toBe(200);
    expect(stored?.version.audit.costUsd).toBeCloseTo(0.0092, 6);
    expect(stored?.version.audit.imageCount).toBe(5);
    expect(storedFiles.size).toBe(5);
  });

  it('rejects a missing style in imagePrompt with 502 and zero image writes (S4/S9)', async () => {
    const before = (await books.listByUser(E2E_TEST_USER_ID)).length;
    const filesBefore = storedFiles.size;
    const imageCallsBefore = mockImageGenerate.mock.calls.length;
    const missingStyle = mutateBookText(
      buildValidBookText({ pages: 5 }),
      (book) => {
        for (const page of book.pages) {
          page.imagePrompt = `A dragon in a forest, page ${page.pageNumber}`;
        }
      },
    );
    mockTextGenerate.mockResolvedValueOnce({
      text: missingStyle,
      model: 'e2e-mock-model',
    });

    const response = await generate(
      app,
      VALID_GENERATE_BODY,
      uniqueKey('images-missing-style'),
    ).expect(502);
    expect(response.body).toMatchObject({ code: 'INVALID_OUTPUT' });
    expect(mockImageGenerate.mock.calls.length).toBe(imageCallsBefore);
    expect(storedFiles.size).toBe(filesBefore);
    expect((await books.listByUser(E2E_TEST_USER_ID)).length).toBe(before);
  });

  it('rejects blocked output with 422 and zero image writes (S5/S9)', async () => {
    const before = (await books.listByUser(E2E_TEST_USER_ID)).length;
    const filesBefore = storedFiles.size;
    const imageCallsBefore = mockImageGenerate.mock.calls.length;
    const blocked = mutateBookText(
      buildValidBookText({ pages: 5 }),
      (book) => {
        book.pages[0].content += ' Sangre por todas partes.';
      },
    );
    mockTextGenerate.mockResolvedValueOnce({
      text: blocked,
      model: 'e2e-mock-model',
    });

    const response = await generate(
      app,
      VALID_GENERATE_BODY,
      uniqueKey('images-blocked'),
    ).expect(422);
    expect(response.body).toMatchObject({ code: 'CONTENT_BLOCKED' });
    expect(mockImageGenerate.mock.calls.length).toBe(imageCallsBefore);
    expect(storedFiles.size).toBe(filesBefore);
    expect((await books.listByUser(E2E_TEST_USER_ID)).length).toBe(before);
  });

  it('cleans uploaded images and persists no book when the atomic save fails (S9)', async () => {
    const before = (await books.listByUser(E2E_TEST_USER_ID)).length;
    const filesBefore = storedFiles.size;
    (
      books as unknown as {
        failNextSave(error: Error): void;
      }
    ).failNextSave(new Error('db save failed'));

    const response = await generate(
      app,
      VALID_GENERATE_BODY,
      uniqueKey('images-save-fail'),
    ).expect(500);
    expect(response.body).toMatchObject({ code: 'INTERNAL' });
    expect(storedFiles.size).toBe(filesBefore);
    expect((await books.listByUser(E2E_TEST_USER_ID)).length).toBe(before);
  });
});
