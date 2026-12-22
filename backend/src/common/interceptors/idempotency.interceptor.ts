import {
  CallHandler,
  ExecutionContext,
  Inject,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Observable, lastValueFrom, of } from 'rxjs';
import type { Response } from 'express';
import type { AiErrorCode } from '../ai/ai-error-code';
import { AiErrorException } from '../errors/ai-error.exception';
import { toAiErrorDto } from '../errors/to-ai-error';
import type { AuthenticatedRequest } from '../guards/supabase-auth.guard';
import { IDEMPOTENCY_STORE } from '../idempotency/idempotency-store';
import type {
  IdempotencyStore,
  StoredIdempotentResponse,
} from '../idempotency/idempotency-store';

export const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const MIN_KEY_LENGTH = 8;
const MAX_KEY_LENGTH = 128;

interface InFlightRequest {
  requestHash: string;
  promise: Promise<StoredIdempotentResponse>;
}

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor<
  unknown,
  unknown
> {
  private readonly inFlight = new Map<string, InFlightRequest>();

  constructor(
    @Inject(IDEMPOTENCY_STORE) private readonly store: IdempotencyStore,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler<unknown>,
  ): Promise<Observable<unknown>> {
    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const response = http.getResponse<Response>();

    const key = this.readKey(request.headers[IDEMPOTENCY_KEY_HEADER]);
    const scope = `${request.user?.id ?? 'anonymous'}:${key}`;
    const requestHash = hashPayload(request.body);
    const stored = await this.store.get(scope);

    if (stored) {
      return this.replay(stored, requestHash, response);
    }

    // Concurrent retries of the same key must share one in-flight execution
    // (SPEC-038 S10): same payload replays the first response, a different
    // payload is a conflict, and only one job/book is created.
    const pending = this.inFlight.get(scope);

    if (pending) {
      if (pending.requestHash !== requestHash) {
        throw reusedKey();
      }

      const entry = await pending.promise;
      return this.replay(entry, requestHash, response);
    }

    const promise = this.executeAndStore(scope, requestHash, response, next);
    this.inFlight.set(scope, { requestHash, promise });

    try {
      const entry = await promise;
      return this.replay(entry, requestHash, response);
    } finally {
      if (this.inFlight.get(scope)?.promise === promise) {
        this.inFlight.delete(scope);
      }
    }
  }

  private async executeAndStore(
    scope: string,
    requestHash: string,
    response: Response,
    next: CallHandler<unknown>,
  ): Promise<StoredIdempotentResponse> {
    try {
      const body = await lastValueFrom(next.handle());
      const entry: StoredIdempotentResponse = {
        statusCode: response.statusCode,
        body,
        requestHash,
        expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
      };

      await this.store.set(scope, entry);
      return entry;
    } catch (error) {
      const dto = toAiErrorDto(error);
      const entry: StoredIdempotentResponse = {
        statusCode: dto.statusCode,
        body: dto,
        requestHash,
        expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
      };

      await this.store.set(scope, entry);
      return entry;
    }
  }

  private replay(
    stored: StoredIdempotentResponse,
    requestHash: string,
    response: Response,
  ): Observable<unknown> {
    if (stored.requestHash !== requestHash) {
      throw reusedKey();
    }

    if (stored.statusCode >= 400) {
      const body = stored.body as {
        code?: AiErrorCode;
        message?: string;
        details?: string[];
      };

      throw new AiErrorException(
        stored.statusCode,
        body.code ?? 'INTERNAL',
        body.message ?? 'Request failed',
        body.details,
      );
    }

    response.status(stored.statusCode);
    return of(stored.body);
  }

  private readKey(header: string | string[] | undefined): string {
    if (header === undefined) {
      throw new AiErrorException(
        400,
        'IDEMPOTENCY_KEY_REQUIRED',
        'Idempotency-Key header is required',
      );
    }

    const key = (Array.isArray(header) ? header[0] : header).trim();

    if (key.length < MIN_KEY_LENGTH || key.length > MAX_KEY_LENGTH) {
      throw new AiErrorException(
        400,
        'IDEMPOTENCY_KEY_REQUIRED',
        `Idempotency-Key must be between ${MIN_KEY_LENGTH} and ${MAX_KEY_LENGTH} characters`,
      );
    }

    return key;
  }
}

function reusedKey(): AiErrorException {
  return new AiErrorException(
    409,
    'IDEMPOTENCY_KEY_REUSED',
    'Idempotency-Key was already used with a different payload',
  );
}

function hashPayload(body: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(body ?? {}))
    .digest('hex');
}
