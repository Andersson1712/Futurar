import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { AiErrorException } from '../../common/errors/ai-error.exception';
import type { GenerationVertical } from '../domain/generation-vertical';
import {
  GEMINI_DEFAULTS,
  GEMINI_TTS_LANGUAGES,
  GEMINI_TTS_VOICES,
  resolveGeminiConfigValue,
} from '../infrastructure/gemini/gemini.config';
import {
  OPENROUTER_KNOWN_IMAGE_MODELS,
  OPENROUTER_KNOWN_TEXT_MODELS,
  isKnownImageModel,
  isKnownTextModel,
  isOpenRouterEnabled,
  resolveOpenRouterConfig,
} from '../infrastructure/openrouter/openrouter.config';
import { SECRET_PROVIDER } from '../tokens';
import {
  GeminiModelCatalogService,
  type CachedGeminiModels,
  type SecretLookup,
} from './gemini-model-catalog.service';
import {
  TEACHER_AI_SETTINGS_REPOSITORY,
  type AiProviderId,
  type TeacherAiSettingsPreferences,
  type TeacherAiSettingsRepository,
} from './teacher-ai-settings.repository';

export const MODALITIES = ['text', 'image'] as const;
export type Modality = (typeof MODALITIES)[number];

export type ProviderAvailability =
  'ready' | 'missing_key' | 'unreadable_key' | 'flag_disabled' | 'list_failed';

export interface ResolvedModel {
  provider: AiProviderId;
  model: string;
}

export interface ModelCatalog {
  text: Record<AiProviderId, string[]>;
  image: Record<AiProviderId, string[]>;
  tts: {
    gemini: { models: string[]; voices: string[]; languages: string[] };
  };
  defaults: {
    text: ResolvedModel;
    image: ResolvedModel;
    tts: { model: string; voice: string; language: string };
  };
  providers: {
    gemini: { availability: ProviderAvailability };
    openrouter: { availability: ProviderAvailability };
  };
}

export interface ModelPreference {
  textProvider: AiProviderId;
  textModel: string;
  imageProvider: AiProviderId;
  imageModel: string;
  ttsModel: string;
  ttsVoice: string;
  ttsLanguage: string;
}

export interface ResolvedTts {
  model: string;
  voice: string;
  language: string;
}

interface GeminiState {
  availability: ProviderAvailability;
  models?: CachedGeminiModels;
}

/**
 * SPEC-033B / SPEC-036 — resolves the effective provider and model slug for a
 * generation, validates teacher preferences and builds the provider-aware
 * catalog (live Gemini discovery + curated OpenRouter allowlist).
 *
 * Precedence per modality: teacher provider+model → provider env default for
 * the vertical → hard default. A stale stored slug falls back with a warning.
 */
@Injectable()
export class ModelSelectionService {
  constructor(
    @Inject(TEACHER_AI_SETTINGS_REPOSITORY)
    private readonly repository: TeacherAiSettingsRepository,
    private readonly configService: ConfigService,
    private readonly logger: PinoLogger,
    @Inject(SECRET_PROVIDER) private readonly secrets: SecretLookup,
    private readonly geminiCatalog: GeminiModelCatalogService,
  ) {
    this.logger.setContext(ModelSelectionService.name);
  }

  async catalog(ownerId?: string): Promise<ModelCatalog> {
    const defaults = this.deploymentDefaults();
    const gemini = await this.geminiState(ownerId);
    const openrouter = await this.openRouterAvailability(ownerId);
    const ttsDefaults = this.resolveTtsDefaults();

    return {
      text: {
        gemini: gemini.models?.text ?? [],
        openrouter: [...OPENROUTER_KNOWN_TEXT_MODELS],
      },
      image: {
        gemini: gemini.models?.image ?? [],
        openrouter: [...OPENROUTER_KNOWN_IMAGE_MODELS],
      },
      tts: {
        gemini: {
          models: gemini.models?.tts ?? [],
          voices: [...GEMINI_TTS_VOICES],
          languages: [...GEMINI_TTS_LANGUAGES],
        },
      },
      defaults: {
        text: defaults.text,
        image: defaults.image,
        tts: ttsDefaults,
      },
      providers: {
        gemini: { availability: gemini.availability },
        openrouter: { availability: openrouter },
      },
    };
  }

  async getPreference(ownerId: string): Promise<ModelPreference> {
    const stored = await this.repository.get(ownerId);
    const defaults = this.deploymentDefaults();
    const ttsDefaults = this.resolveTtsDefaults();

    return {
      textProvider: stored?.textProvider ?? defaults.text.provider,
      textModel: stored?.textModel ?? defaults.text.model,
      imageProvider: stored?.imageProvider ?? defaults.image.provider,
      imageModel: stored?.imageModel ?? defaults.image.model,
      ttsModel: stored?.ttsModel ?? ttsDefaults.model,
      ttsVoice: stored?.ttsVoice ?? ttsDefaults.voice,
      ttsLanguage: stored?.ttsLanguage ?? ttsDefaults.language,
    };
  }

  async savePreference(
    ownerId: string,
    preferences: TeacherAiSettingsPreferences,
  ): Promise<ModelPreference> {
    await this.validatePreference(ownerId, preferences);
    await this.repository.upsert(ownerId, preferences);

    return this.getPreference(ownerId);
  }

  resolveText(
    ownerId: string | undefined,
    vertical: GenerationVertical,
  ): Promise<string> {
    return this.resolveModel(ownerId, vertical, 'text').then(
      (resolved) => resolved.model,
    );
  }

  resolveImage(
    ownerId: string | undefined,
    vertical: GenerationVertical,
  ): Promise<string> {
    return this.resolveModel(ownerId, vertical, 'image').then(
      (resolved) => resolved.model,
    );
  }

  async resolveModel(
    ownerId: string | undefined,
    vertical: GenerationVertical,
    modality: Modality,
  ): Promise<ResolvedModel> {
    const stored = ownerId ? await this.repository.get(ownerId) : undefined;
    const flagOn = isOpenRouterEnabled(this.configService);
    const storedProvider =
      modality === 'text' ? stored?.textProvider : stored?.imageProvider;
    const storedModel =
      modality === 'text' ? stored?.textModel : stored?.imageModel;

    let provider: AiProviderId;
    let forceGeminiDefault = false;

    if (storedProvider !== undefined) {
      if (storedProvider === 'openrouter' && !flagOn) {
        this.logger.warn(
          { ownerId, vertical, modality },
          'Stored OpenRouter preference while OpenRouter is disabled; falling back to Gemini',
        );
        provider = 'gemini';
        forceGeminiDefault = true;
      } else {
        provider = storedProvider;
      }
    } else {
      provider = this.deploymentDefaults()[modality].provider;
    }

    if (forceGeminiDefault) {
      return { provider, model: this.geminiEnvModel(modality) };
    }

    if (provider === 'openrouter') {
      if (
        storedModel !== undefined &&
        this.isKnownForOpenRouter(modality, storedModel)
      ) {
        return { provider, model: storedModel };
      }

      if (storedModel !== undefined) {
        this.logger.warn(
          { ownerId, vertical, modality, model: storedModel },
          'Stored model is not in the OpenRouter allowlist; using env default',
        );
      }

      return { provider, model: this.openRouterEnvModel(vertical, modality) };
    }

    const candidate = storedModel;

    if (candidate === undefined) {
      return { provider, model: this.geminiEnvModel(modality) };
    }

    let usable = true;

    if (storedProvider === undefined && candidate.includes('/')) {
      // Legacy SPEC-033B row: an OpenRouter slug cannot run on Gemini.
      usable = false;
    } else {
      const cached = ownerId
        ? await this.geminiCatalog.getCachedModels(ownerId)
        : undefined;

      if (cached && !cached[modality].includes(candidate)) {
        usable = false;
      }
    }

    if (usable) {
      return { provider, model: candidate };
    }

    this.logger.warn(
      { ownerId, vertical, modality, model: candidate },
      'Stored Gemini model is not usable; using env default',
    );

    return { provider, model: this.geminiEnvModel(modality) };
  }

  async resolveTts(tenantId?: string): Promise<ResolvedTts> {
    const stored = tenantId ? await this.repository.get(tenantId) : undefined;
    const defaults = this.resolveTtsDefaults();

    return {
      model: stored?.ttsModel ?? defaults.model,
      voice: stored?.ttsVoice ?? defaults.voice,
      language: stored?.ttsLanguage ?? defaults.language,
    };
  }

  private async validatePreference(
    ownerId: string,
    preferences: TeacherAiSettingsPreferences,
  ): Promise<void> {
    this.assertProvider(preferences.textProvider);
    this.assertProvider(preferences.imageProvider);

    const openRouterOn = isOpenRouterEnabled(this.configService);

    if (
      !openRouterOn &&
      (preferences.textProvider === 'openrouter' ||
        preferences.imageProvider === 'openrouter')
    ) {
      throw providerDisabled();
    }

    const stored = await this.repository.get(ownerId);
    const defaults = this.deploymentDefaults();
    const textProvider =
      preferences.textProvider ??
      stored?.textProvider ??
      defaults.text.provider;
    const imageProvider =
      preferences.imageProvider ??
      stored?.imageProvider ??
      defaults.image.provider;

    if (preferences.textModel !== undefined) {
      await this.assertModel(
        ownerId,
        textProvider,
        'text',
        preferences.textModel,
      );
    }

    if (preferences.imageModel !== undefined) {
      await this.assertModel(
        ownerId,
        imageProvider,
        'image',
        preferences.imageModel,
      );
    }

    if (preferences.ttsModel !== undefined) {
      const gemini = await this.geminiState(ownerId);

      if (gemini.availability !== 'ready' || !gemini.models) {
        throw catalogUnavailable();
      }

      if (!gemini.models.tts.includes(preferences.ttsModel)) {
        throw invalidModel('tts', preferences.ttsModel);
      }
    }

    if (
      preferences.ttsVoice !== undefined &&
      !(GEMINI_TTS_VOICES as readonly string[]).includes(preferences.ttsVoice)
    ) {
      throw invalidModel('tts voice', preferences.ttsVoice);
    }

    if (
      preferences.ttsLanguage !== undefined &&
      !(GEMINI_TTS_LANGUAGES as readonly string[]).includes(
        preferences.ttsLanguage,
      )
    ) {
      throw invalidModel('tts language', preferences.ttsLanguage);
    }
  }

  private assertProvider(provider: AiProviderId | undefined): void {
    if (
      provider !== undefined &&
      provider !== 'gemini' &&
      provider !== 'openrouter'
    ) {
      throw new AiErrorException(
        422,
        'INVALID_PROVIDER',
        `Unknown AI provider "${String(provider)}"`,
      );
    }
  }

  private async assertModel(
    ownerId: string,
    provider: AiProviderId,
    modality: Modality,
    slug: string,
  ): Promise<void> {
    if (provider === 'openrouter') {
      if (!isOpenRouterEnabled(this.configService)) {
        throw providerDisabled();
      }

      if (!this.isKnownForOpenRouter(modality, slug)) {
        throw invalidModel(modality, slug);
      }

      return;
    }

    const gemini = await this.geminiState(ownerId);

    if (gemini.availability !== 'ready' || !gemini.models) {
      throw catalogUnavailable();
    }

    if (!gemini.models[modality].includes(slug)) {
      throw invalidModel(modality, slug);
    }
  }

  private async geminiState(ownerId?: string): Promise<GeminiState> {
    let apiKey: string | undefined;

    try {
      apiKey = await this.secrets.get('GEMINI_API_KEY', ownerId);
    } catch {
      return { availability: 'unreadable_key' };
    }

    if (!apiKey) return { availability: 'missing_key' };

    const snapshot = await this.geminiCatalog.discover(ownerId);

    if (snapshot.failed) return { availability: 'list_failed' };

    return {
      availability: 'ready',
      models: {
        text: snapshot.text,
        image: snapshot.image,
        tts: snapshot.tts,
      },
    };
  }

  private async openRouterAvailability(
    ownerId?: string,
  ): Promise<ProviderAvailability> {
    if (!isOpenRouterEnabled(this.configService)) return 'flag_disabled';

    try {
      const apiKey = await this.secrets.get('OPENROUTER_API_KEY', ownerId);

      return apiKey ? 'ready' : 'missing_key';
    } catch {
      return 'unreadable_key';
    }
  }

  private deploymentDefaults(): {
    text: ResolvedModel;
    image: ResolvedModel;
  } {
    if (isOpenRouterEnabled(this.configService)) {
      const openRouter = resolveOpenRouterConfig(this.configService);

      return {
        text: { provider: 'openrouter', model: openRouter.book.textModel },
        image: { provider: 'openrouter', model: openRouter.book.imageModel },
      };
    }

    return {
      text: {
        provider: 'gemini',
        model: resolveGeminiConfigValue(
          this.configService,
          'AI_MODEL_TEXT',
          GEMINI_DEFAULTS.textModel,
        ),
      },
      image: {
        provider: 'gemini',
        model: resolveGeminiConfigValue(
          this.configService,
          'AI_MODEL_IMAGE',
          GEMINI_DEFAULTS.imageModel,
        ),
      },
    };
  }

  private geminiEnvModel(modality: Modality): string {
    if (modality === 'text') {
      return resolveGeminiConfigValue(
        this.configService,
        'AI_MODEL_TEXT',
        GEMINI_DEFAULTS.textModel,
      );
    }

    return resolveGeminiConfigValue(
      this.configService,
      'AI_MODEL_IMAGE',
      GEMINI_DEFAULTS.imageModel,
    );
  }

  private openRouterEnvModel(
    vertical: GenerationVertical,
    modality: Modality,
  ): string {
    const openRouter = resolveOpenRouterConfig(this.configService);

    return modality === 'text'
      ? openRouter[vertical].textModel
      : openRouter[vertical].imageModel;
  }

  private isKnownForOpenRouter(modality: Modality, slug: string): boolean {
    return modality === 'text'
      ? isKnownTextModel(slug)
      : isKnownImageModel(slug);
  }

  private resolveTtsDefaults(): ResolvedTts {
    return {
      model: resolveGeminiConfigValue(
        this.configService,
        'AI_MODEL_TTS',
        GEMINI_DEFAULTS.ttsModel,
      ),
      voice: resolveGeminiConfigValue(
        this.configService,
        'AI_TTS_VOICE',
        GEMINI_DEFAULTS.ttsVoice,
      ),
      language: resolveGeminiConfigValue(
        this.configService,
        'AI_TTS_LANGUAGE',
        GEMINI_DEFAULTS.ttsLanguage,
      ),
    };
  }
}

function invalidModel(kind: string, slug: string): AiErrorException {
  return new AiErrorException(
    422,
    'INVALID_MODEL',
    `Unknown ${kind} model "${slug}"`,
  );
}

function providerDisabled(): AiErrorException {
  return new AiErrorException(
    422,
    'PROVIDER_DISABLED',
    'OpenRouter is disabled on this deployment',
  );
}

function catalogUnavailable(): AiErrorException {
  return new AiErrorException(
    503,
    'CATALOG_UNAVAILABLE',
    'The Gemini model catalog is unavailable right now',
  );
}
