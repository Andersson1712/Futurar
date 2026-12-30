import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { AiErrorException } from '../../common/errors/ai-error.exception';
import { JOB_REPOSITORY } from '../../jobs/job.repository';
import type { JobRepository } from '../../jobs/job.repository';
import { MetricsService } from '../../observability/metrics.service';
import { PROFILE_SETTINGS_PROVIDER } from '../../profiles/profile-settings.provider';
import type { ProfileSettingsProvider } from '../../profiles/profile-settings.provider';
import { ProtagonistPhotosService } from '../../protagonist-photos/protagonist-photos.service';
import { PROTAGONIST_PHOTO_STORAGE } from '../../protagonist-photos/protagonist-photo-storage.port';
import type { ProtagonistPhotoStorage } from '../../protagonist-photos/protagonist-photo-storage.port';
import type { BookStoryConfig } from '../../books/book.repository';
import type { TextGeneratorPort } from '../domain/ports/text-generator.port';
import type { ReferenceImage } from '../domain/ports/reference-image';
import { TEXT_GENERATOR } from '../tokens';
import { BookOutputParser } from './book-output.parser';
import { BookOutputValidator } from './book-output.validator';
import { BookPersistenceService } from './book-persistence.service';
import { CircuitBreaker } from './circuit-breaker';
import {
  BOOK_MAX_OUTPUT_TOKENS,
  BOOK_TEMPERATURE,
  PromptBuilderService,
} from './prompt-builder.service';

@Injectable()
export class GenerationRunner {
  constructor(
    @Inject(JOB_REPOSITORY) private readonly jobs: JobRepository,
    private readonly promptBuilder: PromptBuilderService,
    private readonly parser: BookOutputParser,
    private readonly validator: BookOutputValidator,
    private readonly breaker: CircuitBreaker,
    private readonly persistence: BookPersistenceService,
    @Inject(PROFILE_SETTINGS_PROVIDER)
    private readonly profileSettings: ProfileSettingsProvider,
    @Inject(TEXT_GENERATOR) private readonly textGenerator: TextGeneratorPort,
    private readonly logger: PinoLogger,
    private readonly metrics: MetricsService,
    @Optional() private readonly configService?: ConfigService,
    @Optional()
    @Inject(ProtagonistPhotosService)
    private readonly protagonistPhotos?: ProtagonistPhotosService,
    @Optional()
    @Inject(PROTAGONIST_PHOTO_STORAGE)
    private readonly protagonistPhotoStorage?: ProtagonistPhotoStorage,
  ) {
    this.logger.setContext(GenerationRunner.name);
  }

  async run(jobId: string, correlationId?: string): Promise<void> {
    const startedAt = Date.now();
    const context = {
      jobId,
      ...(correlationId ? { correlationId } : {}),
    };
    this.logger.info(context, 'Running book generation');

    try {
      const usage = await this.execute(jobId);

      const latencyMs = Date.now() - startedAt;
      this.metrics.recordGeneration({
        success: true,
        latencyMs,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        costUsd: usage.costUsd,
      });
      this.logger.info({ ...context, latencyMs }, 'Book generation completed');
    } catch (error) {
      const latencyMs = Date.now() - startedAt;
      this.metrics.recordGeneration({ success: false, latencyMs });
      this.logger.error(
        { ...context, latencyMs, err: error },
        'Book generation failed',
      );
      throw error;
    }
  }

  private async execute(jobId: string): Promise<{
    inputTokens?: number;
    outputTokens?: number;
    costUsd?: number;
  }> {
    const job = await this.jobs.findById(jobId);

    if (!job) {
      throw new AiErrorException(404, 'NOT_FOUND', 'Job not found');
    }

    await this.jobs.markProcessing(jobId);

    const defaults = job.request.profileId
      ? await this.profileSettings.getBookDefaults(job.request.profileId)
      : {};
    const audience = job.request.audience ?? defaults.audience ?? 'child';
    const storySize = job.request.storySize ?? defaults.storySize ?? 'medium';
    const imagesEnabled =
      this.configService?.get<boolean>('BOOK_IMAGES_ENABLED') === true;
    const customStructure = job.request.customStructure?.trim()
      ? job.request.customStructure
      : undefined;
    let protagonistSheetPath: string | undefined;
    let protagonistTraits: Record<string, unknown> | undefined;
    let protagonistReferenceImage: ReferenceImage | undefined;

    if (job.request.protagonistPhotoId) {
      if (!this.protagonistPhotos || !this.protagonistPhotoStorage) {
        throw new AiErrorException(
          503,
          'PROVIDER_UNAVAILABLE',
          'Protagonist photos are unavailable',
        );
      }

      const photo = await this.protagonistPhotos.resolveActivePhoto(
        job.userId,
        job.request.protagonistPhotoId,
      );
      const sheetPath = photo.sheetPath?.trim();

      if (!sheetPath) {
        throw new AiErrorException(
          422,
          'VALIDATION_ERROR',
          'Protagonist photo has no character sheet; generate the character sheet first',
        );
      }

      // Downloaded once and reused for every page call; never persisted.
      const sheetBytes =
        await this.protagonistPhotoStorage.downloadSheet(sheetPath);
      protagonistSheetPath = sheetPath;
      protagonistTraits = (photo.traits ?? {}) as Record<string, unknown>;
      protagonistReferenceImage = {
        data: sheetBytes,
        mimeType: 'image/png',
      };
    }

    const bookPrompt = this.promptBuilder.build(
      {
        ...job.request,
        storySize,
        audience,
        userId: job.userId,
      },
      {
        imagesEnabled,
        ...(protagonistTraits !== undefined
          ? { protagonistTraits }
          : {}),
      },
    );
    const result = await this.breaker.execute(() =>
      this.textGenerator.generate({
        prompt: bookPrompt.prompt,
        systemInstruction: bookPrompt.systemInstruction,
        temperature: BOOK_TEMPERATURE,
        maxOutputTokens: BOOK_MAX_OUTPUT_TOKENS,
        responseJsonSchema: bookPrompt.responseJsonSchema,
        tenantId: job.userId,
        vertical: 'book',
      }),
    );
    const payload = this.parser.parse(result.text);
    const hasPhotoProtagonist = protagonistSheetPath !== undefined;
    const book = this.validator.validate(payload, {
      storySize,
      audience,
      style: job.request.style,
      protagonist: job.request.protagonist,
      scenery: job.request.scenery,
      mission: job.request.mission,
      imagesEnabled,
      ...(hasPhotoProtagonist
        ? {
            characterBibleRequired: true,
            promptVersion: bookPrompt.version,
            protagonistTraits,
            protagonistPhotoId: job.request.protagonistPhotoId,
          }
        : {}),
    });
    const characterBible = book.characterBible ?? '';
    const storyConfig: BookStoryConfig = hasPhotoProtagonist
      ? {
          protagonist: {
            photoId: job.request.protagonistPhotoId as string,
            traits: protagonistTraits ?? {},
            sheetPath: protagonistSheetPath as string,
            characterBible,
            source: 'photo-traits',
          },
          protagonistName: job.request.protagonist,
          scenery: job.request.scenery,
          mission: job.request.mission,
          style: job.request.style,
          storySize,
          audience,
          ...(customStructure !== undefined ? { customStructure } : {}),
        }
      : {
          protagonist: job.request.protagonist,
          scenery: job.request.scenery,
          mission: job.request.mission,
          style: job.request.style,
          storySize,
          audience,
          ...(customStructure !== undefined ? { customStructure } : {}),
        };
    const persisted = await this.persistence.persistWithUsage({
      userId: job.userId,
      profileId: job.request.profileId,
      book,
      storyConfig,
      model: result.model,
      promptVersion: bookPrompt.version,
      usage: result.usage,
      generationJobId: jobId,
      dedication: job.request.dedication,
      ...(protagonistReferenceImage
        ? { protagonistReferenceImage }
        : {}),
    });

    // SPEC-038 S11: tokens and aggregated cost are recorded on both the
    // version audit (persistence) and the job; null cost is explicit when
    // no provider reported a monetary amount.
    await this.jobs.recordUsage(jobId, persisted.usage);
    await this.jobs.complete(jobId, persisted.book);

    return {
      inputTokens: persisted.usage.inputTokens,
      outputTokens: persisted.usage.outputTokens,
      costUsd: persisted.usage.costUsd ?? undefined,
    };
  }
}
