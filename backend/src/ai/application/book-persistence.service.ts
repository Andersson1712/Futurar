import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import type { GeneratedBookDto } from '../dto/generated-book.dto';
import type { TextGenerationUsage } from '../domain/ports/text-generator.port';
import type { ImageGeneratorPort } from '../domain/ports/image-generator.port';
import type { ReferenceImage } from '../domain/ports/reference-image';
import { IMAGE_GENERATOR } from '../tokens';
import { BOOK_REPOSITORY } from '../../books/book.repository';
import type {
  BookDedication,
  BookProtagonistStoryMetadata,
  BookRepository,
  BookStoryConfig,
  StoredPage,
} from '../../books/book.repository';
import { bookProtagonistName } from '../../books/book.repository';
import { BOOK_STORAGE } from '../../books/book-storage.port';
import type { BookStorage } from '../../books/book-storage.port';

export const DEFAULT_SIGNED_URL_TTL_SECONDS = 3_600;
export const BOOK_IMAGE_ASPECT_RATIO = '4:3';
export const BOOK_IMAGE_SIZE = '2K';

export interface PersistBookInput {
  userId: string;
  profileId?: string;
  book: GeneratedBookDto;
  storyConfig: BookStoryConfig;
  dedication?: BookDedication;
  model: string;
  promptVersion: string;
  usage?: TextGenerationUsage;
  generationJobId: string;
  // SPEC-040: server-side sheet bytes used only for provider calls; never
  // copied into the persisted story config, job request, logs or exports.
  protagonistReferenceImage?: ReferenceImage;
}

export interface PersistedBookUsage {
  inputTokens?: number;
  outputTokens?: number;
  costUsd: number | null;
}

export interface PersistedBookResult {
  book: GeneratedBookDto;
  usage: PersistedBookUsage;
}

export function formatDedicationText(dedication: BookDedication): string {
  const reason = dedication.reason?.trim() ? dedication.reason : undefined;

  return reason ? `Para ${dedication.to}: ${reason}` : `Para ${dedication.to}`;
}

@Injectable()
export class BookPersistenceService {
  constructor(
    @Inject(BOOK_REPOSITORY) private readonly books: BookRepository,
    @Inject(BOOK_STORAGE) private readonly storage: BookStorage,
    @Inject(IMAGE_GENERATOR)
    private readonly imageGenerator: ImageGeneratorPort,
    private readonly configService: ConfigService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(BookPersistenceService.name);
  }

  async persist(input: PersistBookInput): Promise<GeneratedBookDto> {
    return (await this.persistWithUsage(input)).book;
  }

  async persistWithUsage(
    input: PersistBookInput,
  ): Promise<PersistedBookResult> {
    const imagesEnabled =
      this.configService.get<boolean>('BOOK_IMAGES_ENABLED') === true;
    const ttlSeconds =
      this.configService.get<number>('BOOK_IMAGE_SIGNED_URL_TTL_SECONDS') ??
      DEFAULT_SIGNED_URL_TTL_SECONDS;

    const pages: StoredPage[] = [];
    const uploadedPaths: string[] = [];
    let imageCount = 0;
    let imageCostTotal = 0;
    let hasImageCost = false;
    let protagonistReferenceApplied = false;
    const protagonistConfig = isProtagonistMetadata(
      input.storyConfig.protagonist,
    )
      ? input.storyConfig.protagonist
      : undefined;
    const referenceImage = input.protagonistReferenceImage;

    for (const page of input.book.pages) {
      let imagePath: string | undefined;

      if (imagesEnabled && page.imagePrompt) {
        imagePath = buildImagePath(
          input.userId,
          input.generationJobId,
          page.pageNumber,
        );

        try {
          const image = await this.imageGenerator.generate({
            prompt: page.imagePrompt,
            aspectRatio: BOOK_IMAGE_ASPECT_RATIO,
            imageSize: BOOK_IMAGE_SIZE,
            tenantId: input.userId,
            vertical: 'book',
            ...(referenceImage
              ? { referenceImages: [referenceImage] }
              : {}),
          });

          if (image.referenceApplied === true) {
            protagonistReferenceApplied = true;
          }

          if (image.usage?.costUsd !== undefined) {
            hasImageCost = true;
            imageCostTotal += image.usage.costUsd;
          }

          await this.storage.upload(imagePath, image.data, image.mimeType);
          uploadedPaths.push(imagePath);
          imageCount += 1;
        } catch (error) {
          imagePath = undefined;
          this.logger.warn(
            { pageNumber: page.pageNumber },
            `Image generation failed for page ${page.pageNumber}: ${describeError(error)}`,
          );
        }
      }

      pages.push({
        pageNumber: page.pageNumber,
        content: page.content,
        imagePrompt: page.imagePrompt,
        imagePath,
      });
    }

    const textCost = input.usage?.costUsd;
    const costUsd: number | null =
      textCost !== undefined || hasImageCost
        ? (textCost ?? 0) + (hasImageCost ? imageCostTotal : 0)
        : null;
    // SPEC-038 S6: the user-authored dedication is authoritative; never
    // replace it with (or invent) model-generated dedication text.
    const snapshotDedication = input.dedication
      ? formatDedicationText(input.dedication)
      : undefined;
    const persistedConfig = protagonistConfig
      ? buildPersistedProtagonistConfig(
          input.storyConfig,
          protagonistConfig,
          protagonistReferenceApplied,
        )
      : input.storyConfig;
    const responseConfig = protagonistConfig
      ? {
          ...input.storyConfig,
          protagonist: input.storyConfig.protagonistName ?? '',
        }
      : input.storyConfig;

    let stored;

    try {
      stored = await this.books.save({
        userId: input.userId,
        profileId: input.profileId,
        snapshot: {
          title: input.book.title,
          dedication: snapshotDedication,
          config: persistedConfig,
          pages,
        },
        audit: {
          promptVersion: input.promptVersion,
          model: input.model,
          inputTokens: input.usage?.inputTokens,
          outputTokens: input.usage?.outputTokens,
          costUsd,
          imageCount,
          generationJobId: input.generationJobId,
          createdBy: input.userId,
        },
        dedication: input.dedication,
      });
    } catch (error) {
      if (uploadedPaths.length > 0) {
        await this.storage.remove(uploadedPaths).catch((cleanupError) => {
          this.logger.warn(
            { imageCount: uploadedPaths.length },
            `Failed to clean up uploaded images: ${describeError(cleanupError)}`,
          );
        });
      }

      throw error;
    }

    const signedPages = await Promise.all(
      stored.version.pages.map(async (page) => ({
        pageNumber: page.pageNumber,
        content: page.content,
        imagePrompt: page.imagePrompt,
        imageUrl: page.imagePath
          ? await this.storage.signedUrl(page.imagePath, ttlSeconds)
          : undefined,
      })),
    );

    const storedDedication = stored.dedication ?? input.dedication;
    const config = input.storyConfig;

    return {
      book: {
        id: stored.id,
        version: stored.currentVersion,
        title: stored.title,
        dedication: stored.version.dedication,
        ...(input.book.characterBible !== undefined
          ? { characterBible: input.book.characterBible }
          : {}),
        dedicationTo: storedDedication?.to,
        dedicationReason: storedDedication?.reason,
        dedicationPosition: storedDedication?.position,
        protagonist: bookProtagonistName(responseConfig),
        scenery: config.scenery,
        mission: config.mission,
        style: config.style,
        storySize: config.storySize,
        audience: config.audience,
        customStructure: config.customStructure,
        storyConfig: responseConfig,
        totalPages: signedPages.length,
        pages: signedPages,
      },
      usage: {
        inputTokens: input.usage?.inputTokens,
        outputTokens: input.usage?.outputTokens,
        costUsd,
      },
    };
  }
}

export function buildImagePath(
  userId: string,
  generationJobId: string,
  pageNumber: number,
): string {
  return `users/${userId}/jobs/${generationJobId}/page-${pageNumber}.png`;
}

function isProtagonistMetadata(
  value: unknown,
): value is BookProtagonistStoryMetadata {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { photoId?: unknown }).photoId === 'string' &&
    typeof (value as { sheetPath?: unknown }).sheetPath === 'string'
  );
}

function buildPersistedProtagonistConfig(
  config: BookStoryConfig,
  protagonist: BookProtagonistStoryMetadata,
  referenceApplied: boolean,
): BookStoryConfig {
  return {
    ...config,
    protagonist: {
      photoId: protagonist.photoId,
      traits: sanitizeTraits(protagonist.traits),
      sheetPath: protagonist.sheetPath,
      characterBible: protagonist.characterBible,
      source: referenceApplied ? 'photo-sheet' : 'photo-traits',
    },
    ...(config.protagonistName
      ? { protagonistName: config.protagonistName }
      : {}),
  };
}

function sanitizeTraits(
  traits: Record<string, unknown>,
): Record<string, unknown> {
  const allowed = [
    'hairColor',
    'hairStyle',
    'skinTone',
    'eyeColor',
    'glasses',
    'freckles',
    'assistiveDevices',
    'clothingHints',
    'distinguishingFeatures',
  ];
  const clean: Record<string, unknown> = {};

  for (const key of allowed) {
    const value = traits?.[key];

    if (typeof value === 'string') {
      clean[key] = value;
    } else if (
      key === 'assistiveDevices' &&
      Array.isArray(value) &&
      value.every((entry) => typeof entry === 'string')
    ) {
      clean[key] = [...value];
    }
  }

  return clean;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown error';
}
