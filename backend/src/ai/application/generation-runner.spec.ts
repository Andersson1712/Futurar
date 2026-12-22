import { ConfigService } from '@nestjs/config';
import type { GenerateBookRequestDto } from '../dto/generate-book-request.dto';
import { AiProviderError } from '../ai.errors';
import type { TextGeneratorPort } from '../domain/ports/text-generator.port';
import type { JobRecord, JobRepository } from '../../jobs/job.repository';
import { BookOutputParser } from './book-output.parser';
import { BookOutputValidator } from './book-output.validator';
import type {
  BookPersistenceService,
  PersistBookInput,
} from './book-persistence.service';
import { CircuitBreaker } from './circuit-breaker';
import { GenerationRunner } from './generation-runner';
import { PromptBuilderService } from './prompt-builder.service';
import { MetricsService } from '../../observability/metrics.service';
import { fakePinoLogger } from '../../observability/fake-pino-logger';
import type { ProfileSettingsProvider } from '../../profiles/profile-settings.provider';

const REQUEST: GenerateBookRequestDto = {
  protagonist: 'Un dragón',
  scenery: 'Un bosque',
  mission: 'Encontrar la estrella',
  style: 'Acuarela',
  storySize: 'small',
};

const JOB: JobRecord = {
  id: 'job-1',
  userId: 'user-1',
  status: 'queued',
  request: REQUEST,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
};

function validBookText(count = 5): string {
  return JSON.stringify({
    title: 'La aventura del dragón',
    pages: Array.from({ length: count }, (_, index) => ({
      pageNumber: index + 1,
      content: `Un dragón cruza un bosque mágico para Encontrar la estrella en la página ${index + 1}.`,
      imagePrompt: `Acuarela illustration of a dragon in a forest, page ${index + 1}`,
    })),
  });
}

function buildRunner(
  job: JobRecord | null = JOB,
  options: { imagesEnabled?: boolean } = {},
) {
  const findById = jest.fn().mockResolvedValue(job);
  const markProcessing = jest.fn().mockResolvedValue(undefined);
  const complete = jest.fn().mockResolvedValue(undefined);
  const recordCost = jest.fn().mockResolvedValue(undefined);
  const recordUsage = jest.fn().mockResolvedValue(undefined);
  const jobs = {
    findById,
    markProcessing,
    complete,
    recordCost,
    recordUsage,
  } as unknown as JobRepository;
  const generate = jest.fn();
  const textGenerator = { generate } as unknown as TextGeneratorPort;
  const persistWithUsage = jest
    .fn()
    .mockImplementation((input: PersistBookInput) =>
      Promise.resolve({
        book: {
          id: 'book-1',
          version: 1,
          ...(input.book as object),
        },
        usage: {
          inputTokens: input.usage?.inputTokens,
          outputTokens: input.usage?.outputTokens,
          costUsd: input.usage?.costUsd ?? null,
        },
      }),
    );
  const persistence = {
    persistWithUsage,
  } as unknown as BookPersistenceService;
  const getBookDefaults = jest.fn().mockResolvedValue({});
  const profileSettings = {
    getBookDefaults,
  } as unknown as ProfileSettingsProvider;
  const metrics = new MetricsService();
  const configService = new ConfigService(
    options.imagesEnabled ? { BOOK_IMAGES_ENABLED: true } : {},
  );
  const runner = new GenerationRunner(
    jobs,
    new PromptBuilderService(),
    new BookOutputParser(),
    new BookOutputValidator(),
    new CircuitBreaker(),
    persistence,
    profileSettings,
    textGenerator,
    fakePinoLogger(),
    metrics,
    configService,
  );

  return {
    runner,
    findById,
    markProcessing,
    complete,
    recordCost,
    recordUsage,
    generate,
    persistWithUsage,
    getBookDefaults,
    metrics,
  };
}

describe('GenerationRunner', () => {
  it('runs the pipeline, persists and completes the job with the stored book', async () => {
    const { runner, markProcessing, complete, generate, persistWithUsage } =
      buildRunner();
    generate.mockResolvedValue({
      text: validBookText(),
      model: 'gemini-test',
      usage: { inputTokens: 10, outputTokens: 20 },
    });

    await runner.run('job-1');

    expect(markProcessing).toHaveBeenCalledWith('job-1');
    expect(persistWithUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        model: 'gemini-test',
        promptVersion: 'book/v2',
        generationJobId: 'job-1',
      }),
    );

    const persistCalls = persistWithUsage.mock.calls as unknown as Array<
      [PersistBookInput]
    >;
    expect(persistCalls[0][0].storyConfig).toMatchObject({
      protagonist: 'Un dragón',
      storySize: 'small',
      audience: 'child',
    });
    expect(complete).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({
        id: 'book-1',
        title: 'La aventura del dragón',
        totalPages: 5,
      }),
    );
  });

  it('falls back to the profile book defaults when the request omits them', async () => {
    const job = {
      ...JOB,
      request: {
        protagonist: 'Un dragón',
        scenery: 'Un bosque',
        mission: 'Encontrar la estrella',
        style: 'Acuarela',
        profileId: 'student-1',
      },
    };
    const { runner, persistWithUsage, getBookDefaults, generate } =
      buildRunner(job);
    getBookDefaults.mockResolvedValue({ storySize: 'large', audience: 'teen' });
    generate.mockResolvedValue({
      text: validBookText(15),
      model: 'gemini-test',
    });

    await runner.run('job-1');

    expect(getBookDefaults).toHaveBeenCalledWith('student-1');
    const persistCalls = persistWithUsage.mock.calls as unknown as Array<
      [PersistBookInput]
    >;
    expect(persistCalls[0][0].storyConfig).toMatchObject({
      storySize: 'large',
      audience: 'teen',
    });
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining('Exactamente 15 páginas'),
      }),
    );
  });

  it('defaults to medium/child when neither request nor profile provides values', async () => {
    const job = {
      ...JOB,
      request: {
        protagonist: 'Un dragón',
        scenery: 'Un bosque',
        mission: 'Encontrar la estrella',
        style: 'Acuarela',
      },
    };
    const { runner, persistWithUsage, generate } = buildRunner(job);
    generate.mockResolvedValue({
      text: validBookText(10),
      model: 'gemini-test',
    });

    await runner.run('job-1');

    const persistCalls = persistWithUsage.mock.calls as unknown as Array<
      [PersistBookInput]
    >;
    expect(persistCalls[0][0].storyConfig).toMatchObject({
      storySize: 'medium',
      audience: 'child',
    });
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining('Exactamente 10 páginas'),
      }),
    );
  });

  it('lets explicit request values override profile defaults', async () => {
    const job = {
      ...JOB,
      request: {
        protagonist: 'Un dragón',
        scenery: 'Un bosque',
        mission: 'Encontrar la estrella',
        style: 'Acuarela',
        storySize: 'small',
        audience: 'adult',
        profileId: 'student-1',
      },
    };
    const { runner, persistWithUsage, getBookDefaults, generate } =
      buildRunner(job);
    getBookDefaults.mockResolvedValue({ storySize: 'large', audience: 'child' });
    generate.mockResolvedValue({
      text: validBookText(5),
      model: 'gemini-test',
    });

    await runner.run('job-1');

    const persistCalls = persistWithUsage.mock.calls as unknown as Array<
      [PersistBookInput]
    >;
    expect(persistCalls[0][0].storyConfig).toMatchObject({
      storySize: 'small',
      audience: 'adult',
    });
  });

  it('passes imagesEnabled, customStructure and dedication through prompt and persistence', async () => {
    const job = {
      ...JOB,
      request: {
        ...REQUEST,
        customStructure: '  Comenzar en la luna  ',
        dedication: { to: 'Ana', reason: 'su cumpleaños', position: 'end' as const },
      },
    };
    const { runner, generate, persistWithUsage } = buildRunner(job, {
      imagesEnabled: true,
    });
    generate.mockResolvedValue({
      text: validBookText(),
      model: 'gemini-test',
    });

    await runner.run('job-1');

    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining('  Comenzar en la luna  '),
      }),
    );
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining('dedicada a "Ana"'),
      }),
    );
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining('estilo visual elegido'),
      }),
    );
    const persistCalls = persistWithUsage.mock.calls as unknown as Array<
      [PersistBookInput]
    >;
    expect(persistCalls[0][0].storyConfig.customStructure).toBe(
      '  Comenzar en la luna  ',
    );
    expect(persistCalls[0][0].dedication).toEqual({
      to: 'Ana',
      reason: 'su cumpleaños',
      position: 'end',
    });
  });

  it('omits blank customStructure from storyConfig', async () => {
    const job = {
      ...JOB,
      request: { ...REQUEST, customStructure: '   ' },
    };
    const { runner, generate, persistWithUsage } = buildRunner(job);
    generate.mockResolvedValue({
      text: validBookText(),
      model: 'gemini-test',
    });

    await runner.run('job-1');

    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.not.stringContaining('Estructura adicional'),
      }),
    );
    const persistCalls = persistWithUsage.mock.calls as unknown as Array<
      [PersistBookInput]
    >;
    expect(persistCalls[0][0].storyConfig.customStructure).toBeUndefined();
  });

  it('throws NOT_FOUND when the job does not exist', async () => {
    const { runner, complete, generate } = buildRunner(null);

    await expect(runner.run('missing')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(generate).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it('propagates provider failures without completing', async () => {
    const { runner, complete, generate } = buildRunner();
    generate.mockRejectedValue(new AiProviderError('RATE_LIMITED', 'quota'));

    await expect(runner.run('job-1')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    expect(complete).not.toHaveBeenCalled();
  });

  it('propagates invalid output without completing or persisting', async () => {
    const { runner, complete, generate, persistWithUsage } = buildRunner();
    generate.mockResolvedValue({ text: 'not json', model: 'gemini-test' });

    await expect(runner.run('job-1')).rejects.toMatchObject({
      code: 'INVALID_OUTPUT',
    });
    expect(persistWithUsage).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it('does not complete or record usage when persistence fails', async () => {
    const { runner, generate, persistWithUsage, complete, recordUsage } =
      buildRunner();
    generate.mockResolvedValue({
      text: validBookText(),
      model: 'gemini-test',
      usage: { inputTokens: 10, outputTokens: 20 },
    });
    persistWithUsage.mockRejectedValue(
      new AiProviderError('PROVIDER_UNAVAILABLE', 'db down'),
    );

    await expect(runner.run('job-1')).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
    });
    expect(recordUsage).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it('records generation metrics with token usage (SPEC-027)', async () => {
    const { runner, generate, metrics } = buildRunner();
    generate.mockResolvedValue({
      text: validBookText(),
      model: 'gemini-test',
      usage: { inputTokens: 10, outputTokens: 20 },
    });

    await runner.run('job-1', 'corr-1');

    expect(metrics.snapshot().generation).toMatchObject({
      jobs: 1,
      succeeded: 1,
      failed: 0,
      inputTokens: 10,
      outputTokens: 20,
    });
  });

  it('records failed generations in metrics (SPEC-027)', async () => {
    const { runner, generate, metrics } = buildRunner();
    generate.mockRejectedValue(new AiProviderError('RATE_LIMITED', 'quota'));

    await expect(runner.run('job-1', 'corr-1')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    expect(metrics.snapshot().generation).toMatchObject({
      jobs: 1,
      succeeded: 0,
      failed: 1,
    });
  });

  it('records cost and tokens on metrics, job and version audit when usage carries costUsd (SPEC-033/038)', async () => {
    const { runner, generate, metrics, recordUsage, persistWithUsage } =
      buildRunner();
    generate.mockResolvedValue({
      text: validBookText(),
      model: 'google/gemini-3.8-flash',
      usage: { inputTokens: 100, outputTokens: 200, costUsd: 0.0042 },
    });

    await runner.run('job-1', 'corr-1');

    expect(metrics.snapshot().generation).toMatchObject({
      jobs: 1,
      succeeded: 1,
    });
    expect(metrics.snapshot().generation.costUsd).toBeCloseTo(0.0042, 6);
    expect(recordUsage).toHaveBeenCalledWith('job-1', {
      inputTokens: 100,
      outputTokens: 200,
      costUsd: 0.0042,
    });
    const persistCalls = persistWithUsage.mock.calls as unknown as Array<
      [PersistBookInput]
    >;
    expect(persistCalls[0][0].usage).toMatchObject({ costUsd: 0.0042 });
  });

  it('records explicit null cost for providers that report no cost (SPEC-038 S11)', async () => {
    const { runner, generate, metrics, recordUsage } = buildRunner();
    generate.mockResolvedValue({
      text: validBookText(),
      model: 'gemini-test',
      usage: { inputTokens: 10, outputTokens: 20 },
    });

    await runner.run('job-1', 'corr-1');

    expect(metrics.snapshot().generation.costUsd).toBe(0);
    expect(recordUsage).toHaveBeenCalledWith('job-1', {
      inputTokens: 10,
      outputTokens: 20,
      costUsd: null,
    });
  });
});
