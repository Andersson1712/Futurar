import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Model } from '@google/genai';
import { PinoLogger } from 'nestjs-pino';
import { GeminiClientProvider } from '../infrastructure/gemini/gemini-client.provider';
import { SECRET_PROVIDER } from '../tokens';

export const GEMINI_CATALOG_TTL_MS = 10 * 60 * 1000;

export interface CachedGeminiModels {
  text: string[];
  image: string[];
  tts: string[];
}

export interface GeminiCatalogSnapshot extends CachedGeminiModels {
  failed: boolean;
}

/** Minimal secret lookup (SECRET_PROVIDER token); never exposes key bytes. */
export interface SecretLookup {
  get(name: string, tenantId?: string): Promise<string | undefined>;
}

interface CacheEntry {
  models: CachedGeminiModels;
  fetchedAt: number;
}

/**
 * SPEC-036 D5 — live Gemini model discovery.
 *
 * Lists the models the teacher's Gemini key can actually use (never a
 * hardcoded catalog), classifies the slugs per modality and caches the result
 * per key hash for a bounded TTL. The cache stores slugs only, never keys.
 */
@Injectable()
export class GeminiModelCatalogService {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    private readonly clientProvider: GeminiClientProvider,
    @Inject(SECRET_PROVIDER) private readonly secrets: SecretLookup,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(GeminiModelCatalogService.name);
  }

  async discover(tenantId?: string): Promise<GeminiCatalogSnapshot> {
    let apiKey: string | undefined;

    try {
      apiKey = await this.secrets.get('GEMINI_API_KEY', tenantId);
    } catch (error) {
      this.logger.warn(
        { tenantId, error: errorMessage(error) },
        'Gemini API key is unreadable; model discovery unavailable',
      );
      return failedSnapshot();
    }

    if (!apiKey) {
      this.logger.warn({ tenantId }, 'No Gemini API key for model discovery');
      return failedSnapshot();
    }

    const cacheKey = keyHash(apiKey);
    const cached = this.cache.get(cacheKey);

    if (cached && Date.now() - cached.fetchedAt <= GEMINI_CATALOG_TTL_MS) {
      return { ...copyModels(cached.models), failed: false };
    }

    try {
      const client = await this.clientProvider.getClient(tenantId);
      const pager = await client.models.list();
      const models: CachedGeminiModels = { text: [], image: [], tts: [] };

      for await (const model of pager) {
        classify(model, models);
      }

      this.cache.set(cacheKey, { models, fetchedAt: Date.now() });

      return { ...copyModels(models), failed: false };
    } catch (error) {
      this.logger.warn(
        { tenantId, error: errorMessage(error) },
        'Gemini model discovery failed',
      );

      if (cached) {
        return { ...copyModels(cached.models), failed: false };
      }

      return failedSnapshot();
    }
  }

  async getCachedModels(
    tenantId?: string,
  ): Promise<CachedGeminiModels | undefined> {
    try {
      const apiKey = await this.secrets.get('GEMINI_API_KEY', tenantId);

      if (!apiKey) return undefined;

      const cached = this.cache.get(keyHash(apiKey));

      return cached ? copyModels(cached.models) : undefined;
    } catch {
      return undefined;
    }
  }

  invalidateCache(): void {
    this.cache.clear();
  }
}

function classify(model: Model, target: CachedGeminiModels): void {
  const name = model.name;

  if (!name || !name.startsWith('models/')) return;

  const actions = model.supportedActions ?? [];

  if (!actions.includes('generateContent')) return;

  const slug = name.slice('models/'.length);

  if (slug.includes('image')) {
    target.image.push(slug);
    return;
  }

  if (slug.includes('tts')) {
    target.tts.push(slug);
    return;
  }

  target.text.push(slug);
}

function failedSnapshot(): GeminiCatalogSnapshot {
  return { text: [], image: [], tts: [], failed: true };
}

function copyModels(models: CachedGeminiModels): CachedGeminiModels {
  return {
    text: [...models.text],
    image: [...models.image],
    tts: [...models.tts],
  };
}

function keyHash(apiKey: string): string {
  return createHash('sha256').update(apiKey).digest('hex');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
