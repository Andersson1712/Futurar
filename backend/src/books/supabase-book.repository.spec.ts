import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AiErrorException } from '../common/errors/ai-error.exception';
import type { SupabaseService } from '../supabase/supabase.service';
import type { BookAudit, BookSnapshot } from './book.repository';
import {
  SAVE_BOOK_RPC,
  SupabaseBookRepository,
} from './supabase-book.repository';

interface MockQuery {
  [key: string]: jest.Mock;
}

interface QueryResults {
  single?: unknown;
  maybeSingle?: unknown;
  terminal?: unknown;
}

const EMPTY = { data: null, error: null };

function createQuery(results: QueryResults = {}): MockQuery {
  const query: MockQuery = {};
  const chain = () => query;

  query.select = jest.fn(chain);
  query.insert = jest.fn(chain);
  query.update = jest.fn(chain);
  query.eq = jest.fn(chain);
  query.is = jest.fn(chain);
  query.order = jest.fn(chain);
  query.limit = jest.fn(chain);
  query.single = jest.fn(() => Promise.resolve(results.single ?? EMPTY));
  query.maybeSingle = jest.fn(() =>
    Promise.resolve(results.maybeSingle ?? results.single ?? EMPTY),
  );
  query.then = jest.fn((resolve: (value: unknown) => unknown) =>
    Promise.resolve(results.terminal ?? EMPTY).then(resolve),
  );

  return query;
}

const BOOK_ROW = {
  id: 'book-1',
  user_id: 'user-1',
  profile_id: 'student-1',
  title: 'La aventura del dragón',
  page_count: 1,
  current_version: 1,
  dedication_to: 'Ana',
  dedication_reason: 'su cumpleaños',
  dedication_position: 'start',
  is_favorite: false,
  deleted_at: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const VERSION_ROW = {
  book_id: 'book-1',
  version: 1,
  title: 'La aventura del dragón',
  dedication: 'Para Ana: su cumpleaños',
  story_config: {
    protagonist: 'Un dragón curioso',
    scenery: 'Un bosque mágico',
    mission: 'Encontrar la estrella perdida',
    style: 'Acuarela',
    storySize: 'small',
    audience: 'child',
    customStructure: 'Comenzar en la luna',
  },
  pages: [
    {
      pageNumber: 1,
      content: 'Había una vez',
      imagePath: 'users/user-1/jobs/job-1/page-1.png',
    },
  ],
  prompt_version: 'book/v2',
  model: 'gemini-test',
  input_tokens: 10,
  output_tokens: 20,
  cost_usd: 0.0042,
  image_count: 1,
  generation_job_id: 'job-1',
  created_by: 'user-1',
  created_at: '2026-01-01T00:00:00.000Z',
};

const SNAPSHOT: BookSnapshot = {
  title: 'La aventura del dragón',
  dedication: 'Para Ana: su cumpleaños',
  config: VERSION_ROW.story_config,
  pages: [{ pageNumber: 1, content: 'Había una vez' }],
};

const AUDIT: BookAudit = {
  promptVersion: 'book/v2',
  model: 'gemini-test',
  inputTokens: 10,
  outputTokens: 20,
  costUsd: 0.0042,
  imageCount: 0,
  generationJobId: 'job-1',
  createdBy: 'user-1',
};

const DEDICATION = {
  to: 'Ana',
  reason: 'su cumpleaños',
  position: 'start' as const,
};

function buildRepository(
  options: {
    booksResults?: QueryResults;
    versionsResults?: QueryResults;
    rpcResult?: unknown;
    hasClient?: boolean;
  } = {},
) {
  const books = createQuery(options.booksResults);
  const versions = createQuery(options.versionsResults);
  const from = jest.fn((table: string) =>
    table === 'books' ? books : versions,
  );
  const rpc = jest.fn().mockResolvedValue(
    options.rpcResult ?? {
      data: { book: BOOK_ROW, version: VERSION_ROW },
      error: null,
    },
  );
  const client = { from, rpc } as unknown as SupabaseClient;
  const supabaseService = {
    getClient: () => (options.hasClient === false ? null : client),
  } as unknown as SupabaseService;

  return {
    repository: new SupabaseBookRepository(supabaseService),
    books,
    versions,
    from,
    rpc,
  };
}

describe('SupabaseBookRepository', () => {
  it('saves the book and its first version atomically through the RPC with audit fields', async () => {
    const { repository, books, versions, from, rpc } = buildRepository();

    const book = await repository.save({
      userId: 'user-1',
      profileId: 'student-1',
      snapshot: SNAPSHOT,
      audit: AUDIT,
      dedication: DEDICATION,
    });

    expect(from).not.toHaveBeenCalled();
    expect(books.insert).not.toHaveBeenCalled();
    expect(versions.insert).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith(
      SAVE_BOOK_RPC,
      expect.objectContaining({
        p_user_id: 'user-1',
        p_profile_id: 'student-1',
        p_title: 'La aventura del dragón',
        p_page_count: 1,
        p_dedication_to: 'Ana',
        p_dedication_reason: 'su cumpleaños',
        p_dedication_position: 'start',
        p_version_title: 'La aventura del dragón',
        p_version_dedication: 'Para Ana: su cumpleaños',
        p_story_config: VERSION_ROW.story_config,
        p_pages: SNAPSHOT.pages,
        p_prompt_version: 'book/v2',
        p_model: 'gemini-test',
        p_input_tokens: 10,
        p_output_tokens: 20,
        p_cost_usd: 0.0042,
        p_image_count: 0,
        p_generation_job_id: 'job-1',
        p_created_by: 'user-1',
      }),
    );
    expect(book).toMatchObject({
      id: 'book-1',
      currentVersion: 1,
      title: 'La aventura del dragón',
      profileId: 'student-1',
    });
    expect(book.dedication).toEqual(DEDICATION);
    expect(book.version.config).toEqual(VERSION_ROW.story_config);
    expect(book.version.audit).toMatchObject({
      generationJobId: 'job-1',
      inputTokens: 10,
      outputTokens: 20,
      costUsd: 0.0042,
    });
  });

  it('is idempotent by generation job id through the atomic RPC replay', async () => {
    const { repository, rpc, from } = buildRepository();

    const first = await repository.save({
      userId: 'user-1',
      snapshot: SNAPSHOT,
      audit: AUDIT,
      dedication: DEDICATION,
    });
    const second = await repository.save({
      userId: 'user-1',
      snapshot: { ...SNAPSHOT, title: 'Otro título' },
      audit: AUDIT,
      dedication: DEDICATION,
    });

    expect(second.id).toBe(first.id);
    expect(second.title).toBe(first.title);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenLastCalledWith(
      SAVE_BOOK_RPC,
      expect.objectContaining({ p_generation_job_id: 'job-1' }),
    );
    expect(from).not.toHaveBeenCalled();
  });

  it('fails atomically with 503 when the RPC fails and never inserts partial rows', async () => {
    const { repository, books, versions, from } = buildRepository({
      rpcResult: { data: null, error: { message: 'rpc failed' } },
    });

    const error = await repository
      .save({
        userId: 'user-1',
        snapshot: SNAPSHOT,
        audit: AUDIT,
        dedication: DEDICATION,
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AiErrorException);
    expect((error as AiErrorException).getStatus()).toBe(503);
    expect(from).not.toHaveBeenCalled();
    expect(books.insert).not.toHaveBeenCalled();
    expect(versions.insert).not.toHaveBeenCalled();
  });

  it('fails with 503 when the RPC returns an incomplete payload', async () => {
    const { repository } = buildRepository({
      rpcResult: { data: { book: BOOK_ROW }, error: null },
    });

    await expect(
      repository.save({
        userId: 'user-1',
        snapshot: SNAPSHOT,
        audit: AUDIT,
      }),
    ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
  });

  it('loads a book with its current version', async () => {
    const { repository } = buildRepository({
      booksResults: { maybeSingle: { data: BOOK_ROW, error: null } },
      versionsResults: { maybeSingle: { data: VERSION_ROW, error: null } },
    });

    const book = await repository.findById('book-1', 'user-1');

    expect(book?.version.pages).toHaveLength(1);
    expect(book?.version.dedication).toBe('Para Ana: su cumpleaños');
    expect(book?.version.config?.customStructure).toBe(
      'Comenzar en la luna',
    );
    expect(book?.version.audit.costUsd).toBe(0.0042);
  });

  it('returns undefined for missing or deleted books', async () => {
    const { repository } = buildRepository({
      booksResults: { maybeSingle: EMPTY },
    });

    await expect(
      repository.findById('missing', 'user-1'),
    ).resolves.toBeUndefined();
  });

  it('lists book summaries', async () => {
    const { repository } = buildRepository({
      booksResults: { terminal: { data: [BOOK_ROW], error: null } },
    });

    const books = await repository.listByUser('user-1');

    expect(books).toHaveLength(1);
    expect(books[0]).toMatchObject({
      id: 'book-1',
      pageCount: 1,
      currentVersion: 1,
    });
  });

  it('soft-deletes by updating deleted_at', async () => {
    const { repository, books } = buildRepository({
      booksResults: { terminal: { data: [BOOK_ROW], error: null } },
    });

    await expect(repository.softDelete('book-1', 'user-1')).resolves.toBe(true);

    const calls = books.update.mock.calls as unknown as Array<
      [Record<string, unknown>]
    >;
    expect(typeof calls[0][0].deleted_at).toBe('string');
  });

  it('returns false when nothing was soft-deleted', async () => {
    const { repository } = buildRepository({
      booksResults: { terminal: { data: [], error: null } },
    });

    await expect(repository.softDelete('book-1', 'user-1')).resolves.toBe(
      false,
    );
  });

  it('fails with 503 when Supabase is not configured', async () => {
    const { repository } = buildRepository({ hasClient: false });

    const error = await repository
      .save({ userId: 'user-1', snapshot: SNAPSHOT, audit: AUDIT })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AiErrorException);
    expect((error as AiErrorException).getStatus()).toBe(503);
  });

  it('ships migration 0017 with token columns and the atomic idempotent RPC', () => {
    const sql = readFileSync(
      join(
        __dirname,
        '..',
        '..',
        'supabase',
        'migrations',
        '0017_book_contract_tokens_atomic.sql',
      ),
      'utf8',
    );

    expect(sql).toContain('ADD COLUMN IF NOT EXISTS input_tokens integer');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS output_tokens integer');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.save_book_with_version');
    expect(sql).toContain('generation_job_id = p_generation_job_id');
    expect(sql).toContain('WHEN unique_violation');
    expect(sql).toContain('INSERT INTO public.books');
    expect(sql).toContain('INSERT INTO public.book_versions');
  });
});
