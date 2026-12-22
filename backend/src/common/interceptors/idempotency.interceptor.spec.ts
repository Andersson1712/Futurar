import { CallHandler, ExecutionContext } from '@nestjs/common';
import type { Response } from 'express';
import { from, lastValueFrom, of, throwError } from 'rxjs';
import { AiErrorException } from '../errors/ai-error.exception';
import type { AuthenticatedRequest } from '../guards/supabase-auth.guard';
import { InMemoryIdempotencyStore } from '../idempotency/in-memory-idempotency.store';
import { IdempotencyInterceptor } from './idempotency.interceptor';

interface MockResponse {
  statusCode: number;
  status: jest.Mock;
}

function buildContext(body: unknown, key?: string, userId = 'user-1') {
  const headers: Record<string, string> = {};

  if (key !== undefined) {
    headers['idempotency-key'] = key;
  }

  const request = {
    headers,
    body,
    user: { id: userId },
  } as unknown as AuthenticatedRequest;

  const response: MockResponse = {
    statusCode: 202,
    status: jest.fn(),
  };
  response.status.mockImplementation((code: number) => {
    response.statusCode = code;
    return response;
  });

  const context = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response as unknown as Response,
    }),
  } as unknown as ExecutionContext;

  return { context, response };
}

const buildHandler = (body: unknown): CallHandler<unknown> => ({
  handle: () => of(body),
});

describe('IdempotencyInterceptor', () => {
  const store = new InMemoryIdempotencyStore();
  const interceptor = new IdempotencyInterceptor(store);

  it('rejects requests without the header', async () => {
    const { context } = buildContext({ a: 1 });

    await expect(
      interceptor.intercept(context, buildHandler({ jobId: '1' })),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REQUIRED' });
  });

  it('rejects keys outside the allowed length', async () => {
    const { context } = buildContext({ a: 1 }, 'short');

    await expect(
      interceptor.intercept(context, buildHandler({ jobId: '1' })),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REQUIRED' });
  });

  it('passes through and replays the stored response', async () => {
    const { context, response } = buildContext({ a: 1 }, 'key-12345678');

    const first = await interceptor.intercept(
      context,
      buildHandler({ jobId: 'job-1' }),
    );
    await expect(lastValueFrom(first)).resolves.toEqual({ jobId: 'job-1' });

    const replay = await interceptor.intercept(
      context,
      buildHandler({ jobId: 'job-2' }),
    );

    await expect(lastValueFrom(replay)).resolves.toEqual({ jobId: 'job-1' });
    expect(response.status).toHaveBeenCalledWith(202);
  });

  it('rejects key reuse with a different payload', async () => {
    const key = 'key-12345678';
    const { context } = buildContext({ a: 1 }, key);

    const first = await interceptor.intercept(
      context,
      buildHandler({ jobId: 'job-1' }),
    );
    await lastValueFrom(first);

    const { context: otherContext } = buildContext({ a: 2 }, key);

    await expect(
      interceptor.intercept(otherContext, buildHandler({ jobId: 'job-2' })),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('scopes keys per user', async () => {
    const key = 'key-12345678';
    const { context: firstContext } = buildContext({ a: 1 }, key, 'user-1');

    const first = await interceptor.intercept(
      firstContext,
      buildHandler({ jobId: 'job-1' }),
    );
    await lastValueFrom(first);

    const { context: otherUserContext } = buildContext({ a: 2 }, key, 'user-2');
    const otherUser = await interceptor.intercept(
      otherUserContext,
      buildHandler({ jobId: 'job-2' }),
    );

    await expect(lastValueFrom(otherUser)).resolves.toEqual({ jobId: 'job-2' });
  });

  it('coalesces concurrent retries with the same key and payload into one execution', async () => {
    const localInterceptor = new IdempotencyInterceptor(
      new InMemoryIdempotencyStore(),
    );
    const key = 'concurrent-key-1';
    let release!: (value: unknown) => void;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    let startedResolve!: () => void;
    const started = new Promise<void>((resolve) => {
      startedResolve = resolve;
    });
    const handle = jest.fn(() => {
      startedResolve();
      return from(gate.then(() => ({ jobId: 'job-1' })));
    });
    const handler: CallHandler<unknown> = { handle };

    const { context: firstContext } = buildContext({ a: 1 }, key);
    const { context: secondContext } = buildContext({ a: 1 }, key);
    const first = localInterceptor.intercept(firstContext, handler);
    await started;
    const second = localInterceptor.intercept(secondContext, handler);
    release({ jobId: 'job-1' });

    const [firstObservable, secondObservable] = await Promise.all([
      first,
      second,
    ]);
    await expect(lastValueFrom(firstObservable)).resolves.toEqual({
      jobId: 'job-1',
    });
    await expect(lastValueFrom(secondObservable)).resolves.toEqual({
      jobId: 'job-1',
    });
    expect(handle).toHaveBeenCalledTimes(1);
  });

  it('rejects a concurrent retry with the same key and a different payload', async () => {
    const localInterceptor = new IdempotencyInterceptor(
      new InMemoryIdempotencyStore(),
    );
    const key = 'concurrent-key-2';
    let release!: (value: unknown) => void;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    let startedResolve!: () => void;
    const started = new Promise<void>((resolve) => {
      startedResolve = resolve;
    });
    const handle = jest.fn(() => {
      startedResolve();
      return from(gate.then(() => ({ jobId: 'job-1' })));
    });
    const handler: CallHandler<unknown> = { handle };

    const { context: firstContext } = buildContext({ a: 1 }, key);
    const { context: secondContext } = buildContext({ a: 2 }, key);
    const first = localInterceptor.intercept(firstContext, handler);
    await started;

    await expect(
      localInterceptor.intercept(secondContext, handler),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });

    release({ jobId: 'job-1' });
    const firstObservable = await first;
    await expect(lastValueFrom(firstObservable)).resolves.toEqual({
      jobId: 'job-1',
    });
    expect(handle).toHaveBeenCalledTimes(1);
  });

  it('replays a stored error response for the same key and payload', async () => {
    const localInterceptor = new IdempotencyInterceptor(
      new InMemoryIdempotencyStore(),
    );
    const key = 'failed-key-1';
    const handle = jest.fn(() =>
      throwError(
        () =>
          new AiErrorException(
            502,
            'INVALID_OUTPUT',
            'The provider returned an invalid book',
          ),
      ),
    );
    const handler: CallHandler<unknown> = { handle };
    const { context: firstContext } = buildContext({ a: 1 }, key);

    await expect(
      localInterceptor.intercept(firstContext, handler),
    ).rejects.toMatchObject({ code: 'INVALID_OUTPUT' });

    const { context: replayContext } = buildContext({ a: 1 }, key);
    await expect(
      localInterceptor.intercept(replayContext, handler),
    ).rejects.toMatchObject({ code: 'INVALID_OUTPUT' });
    expect(handle).toHaveBeenCalledTimes(1);
  });
});
