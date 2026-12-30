import { Injectable } from '@nestjs/common';
import { plainToInstance, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
  validateSync,
} from 'class-validator';
import { AiProviderError } from '../ai.errors';
import type { Audience, StorySize } from '../domain/book-generation.types';
import { GeneratedBookDto } from '../dto/generated-book.dto';

export const BOOK_LIMITS = {
  minPages: 1,
  maxPages: 15,
  maxTitleChars: 120,
  maxDedicationChars: 200,
  maxPageChars: 2000,
  maxImagePromptChars: 500,
  maxCharacterBibleChars: 500,
  maxTotalChars: 20_000,
} as const;

export const BOOK_PAGE_COUNT: Record<StorySize, number> = {
  small: 5,
  medium: 10,
  large: 15,
};

const COMMON_BLOCKED_TERMS = [
  'pornografia',
  'pedofilia',
  'abuso sexual',
  'violacion',
];

const BLOCKED_TERMS: Record<Audience, readonly string[]> = {
  child: [
    ...COMMON_BLOCKED_TERMS,
    'muerte',
    'muerto',
    'matar',
    'sangre',
    'arma',
    'guerra',
    'violencia',
    'secuestro',
    'demonio',
    'infierno',
    'terror',
    'horror',
    'pesadilla',
    'sexo',
    'desnudo',
    'droga',
    'alcohol',
    'suicidio',
  ],
  teen: [
    ...COMMON_BLOCKED_TERMS,
    'sexo',
    'erotico',
    'porno',
    'desnudo',
    'droga',
    'suicidio',
  ],
  adult: [...COMMON_BLOCKED_TERMS],
};

class GeneratedPagePayloadDto {
  @IsInt()
  @Min(1)
  pageNumber!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(BOOK_LIMITS.maxPageChars)
  content!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(BOOK_LIMITS.maxImagePromptChars)
  imagePrompt!: string;
}

class GeneratedBookPayloadDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(BOOK_LIMITS.maxTitleChars)
  title!: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(BOOK_LIMITS.maxDedicationChars)
  dedication?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(BOOK_LIMITS.maxCharacterBibleChars)
  characterBible?: string;

  @IsArray()
  @ArrayMinSize(BOOK_LIMITS.minPages)
  @ArrayMaxSize(BOOK_LIMITS.maxPages)
  @ValidateNested({ each: true })
  @Type(() => GeneratedPagePayloadDto)
  pages!: GeneratedPagePayloadDto[];
}

export interface BookValidationContext {
  storySize: StorySize;
  audience: Audience;
  style: string;
  protagonist: string;
  scenery: string;
  mission: string;
  imagesEnabled: boolean;
  // SPEC-040: books generated with a photo protagonist use book/v3 and must
  // include the root `characterBible` field.
  characterBibleRequired?: boolean;
  promptVersion?: string;
  protagonistTraits?: unknown;
  protagonistPhotoId?: string;
}

export interface BookInputToModerate {
  protagonist: string;
  scenery: string;
  mission: string;
  style: string;
  customStructure?: string;
  dedication?: {
    to: string;
    reason?: string;
  };
}

@Injectable()
export class BookOutputValidator {
  validate(
    payload: unknown,
    context: BookValidationContext,
  ): GeneratedBookDto {
    if (typeof payload !== 'object' || payload === null) {
      throw invalidOutput();
    }

    const dto = plainToInstance(GeneratedBookPayloadDto, payload);
    const errors = validateSync(dto, {
      skipMissingProperties: false,
      forbidUnknownValues: true,
      whitelist: true,
    });

    if (errors.length > 0) {
      throw invalidOutput();
    }

    if (dto.title.trim().length === 0) {
      throw invalidOutput();
    }

    if (dto.dedication !== undefined && dto.dedication.trim().length === 0) {
      throw invalidOutput();
    }

    const characterBibleRequired =
      context.characterBibleRequired === true ||
      context.promptVersion === 'book/v3' ||
      context.protagonistTraits !== undefined ||
      context.protagonistPhotoId !== undefined;

    if (
      characterBibleRequired &&
      (dto.characterBible === undefined ||
        dto.characterBible.trim().length === 0)
    ) {
      throw invalidOutput();
    }

    if (
      dto.characterBible !== undefined &&
      dto.characterBible.trim().length === 0
    ) {
      throw invalidOutput();
    }

    for (const page of dto.pages) {
      if (page.content.trim().length === 0) {
        throw invalidOutput();
      }

      if (page.imagePrompt.trim().length === 0) {
        throw invalidOutput();
      }
    }

    // Moderation runs before structural page-count checks so blocked content
    // is always reported as 422 CONTENT_BLOCKED (SPEC-038 S5/S9).
    this.assertNoBlockedTerms(
      [
        dto.title,
        dto.dedication ?? '',
        ...dto.pages.map((page) => `${page.content} ${page.imagePrompt ?? ''}`),
      ],
      context.audience,
      'CONTENT_BLOCKED',
    );

    const expectedPages = BOOK_PAGE_COUNT[context.storySize];

    if (dto.pages.length !== expectedPages) {
      throw invalidOutput();
    }

    this.assertSequentialPages(dto.pages);
    this.assertTotalChars(dto.pages);
    this.assertRequiredValuesPresent(dto.pages, context);
    this.assertStyleInImagePrompts(dto.pages, context);

    return {
      title: dto.title,
      dedication: dto.dedication,
      ...(characterBibleRequired
        ? { characterBible: dto.characterBible }
        : {}),
      totalPages: dto.pages.length,
      pages: dto.pages.map((page) => ({
        pageNumber: page.pageNumber,
        content: page.content,
        imagePrompt: page.imagePrompt,
      })),
    };
  }

  assertInputAllowed(
    input: BookInputToModerate,
    audience: Audience,
  ): void {
    this.assertNoBlockedTerms(
      [
        input.protagonist,
        input.scenery,
        input.mission,
        input.style,
        input.customStructure ?? '',
        input.dedication?.to ?? '',
        input.dedication?.reason ?? '',
      ],
      audience,
      'CONTENT_BLOCKED',
    );
  }

  private assertSequentialPages(pages: GeneratedPagePayloadDto[]): void {
    pages.forEach((page, index) => {
      if (page.pageNumber !== index + 1) {
        throw invalidOutput();
      }
    });
  }

  private assertTotalChars(pages: GeneratedPagePayloadDto[]): void {
    const total = pages.reduce((sum, page) => sum + page.content.length, 0);

    if (total > BOOK_LIMITS.maxTotalChars) {
      throw invalidOutput();
    }
  }

  private assertRequiredValuesPresent(
    pages: GeneratedPagePayloadDto[],
    context: BookValidationContext,
  ): void {
    const contents = normalize(pages.map((page) => page.content).join(' '));

    for (const required of [
      context.protagonist,
      context.scenery,
      context.mission,
    ]) {
      const needle = normalize(required);

      if (needle.length === 0 || !contents.includes(needle)) {
        throw invalidOutput();
      }
    }
  }

  private assertStyleInImagePrompts(
    pages: GeneratedPagePayloadDto[],
    context: BookValidationContext,
  ): void {
    if (!context.imagesEnabled) return;

    const style = normalize(context.style);

    for (const page of pages) {
      if (style.length === 0 || !normalize(page.imagePrompt).includes(style)) {
        throw invalidOutput();
      }
    }
  }

  private assertNoBlockedTerms(
    parts: string[],
    audience: Audience,
    code: 'CONTENT_BLOCKED',
  ): void {
    const text = normalize(parts.join(' '));
    const blocked = BLOCKED_TERMS[audience]
      .map(normalize)
      .find((term) => new RegExp(`\\b${escapeRegExp(term)}\\b`).test(text));

    if (blocked) {
      throw new AiProviderError(
        code,
        code === 'CONTENT_BLOCKED'
          ? 'The generated content violates the audience guidelines'
          : 'The request violates the content guidelines',
      );
    }
  }
}

function invalidOutput(): AiProviderError {
  return new AiProviderError(
    'INVALID_OUTPUT',
    'The provider returned a book that does not match the required schema',
  );
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
