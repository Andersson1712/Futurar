import { Injectable } from '@nestjs/common';
import { plainToInstance, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsString,
  MaxLength,
  Min,
  validateSync,
  ValidateNested,
} from 'class-validator';
import { AiProviderError } from '../ai.errors';
import {
  PRESENTATION_LIMITS,
  type GeneratedPresentation,
  type PresentationAudience,
} from '../domain/presentation-generation.types';

const COMMON_BLOCKED_TERMS = [
  'pornografia',
  'pedofilia',
  'abuso sexual',
  'violacion',
];

const BLOCKED_TERMS: Record<PresentationAudience, readonly string[]> = {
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
    'sexo',
    'desnudo',
    'droga',
    'alcohol',
    'suicidio',
  ],
  teen: [...COMMON_BLOCKED_TERMS, 'sexo', 'desnudo', 'droga', 'suicidio'],
  adult: [...COMMON_BLOCKED_TERMS],
};

class PresentationSlidePayloadDto {
  @IsInt()
  @Min(1)
  slideNumber!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(PRESENTATION_LIMITS.maxSlideTitleChars)
  title!: string;

  @IsArray()
  @ArrayMinSize(PRESENTATION_LIMITS.minBulletsPerSlide)
  @ArrayMaxSize(PRESENTATION_LIMITS.maxBulletsPerSlide)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(PRESENTATION_LIMITS.maxBulletChars, { each: true })
  bullets!: string[];
}

class GeneratedPresentationPayloadDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(PRESENTATION_LIMITS.maxTitleChars)
  title!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PresentationSlidePayloadDto)
  slides!: PresentationSlidePayloadDto[];
}

export interface PresentationInputToModerate {
  topic: string;
  style: string;
}

@Injectable()
export class PresentationOutputValidator {
  validate(
    payload: unknown,
    audience: PresentationAudience,
    slideCount: number,
  ): GeneratedPresentation {
    if (typeof payload !== 'object' || payload === null) {
      throw invalidPresentationOutput();
    }

    const dto = plainToInstance(GeneratedPresentationPayloadDto, payload);
    const errors = validateSync(dto, {
      skipMissingProperties: false,
      forbidUnknownValues: true,
      forbidNonWhitelisted: true,
      whitelist: true,
    });

    if (errors.length > 0) {
      throw invalidPresentationOutput();
    }

    this.assertExactSlideCount(dto.slides, slideCount);
    this.assertConsecutiveSlideNumbers(dto.slides);

    this.assertNoBlockedTerms(
      [
        dto.title,
        ...dto.slides.flatMap((slide) => [slide.title, ...slide.bullets]),
      ],
      audience,
    );

    return {
      title: dto.title,
      slides: dto.slides.map((slide) => ({
        slideNumber: slide.slideNumber,
        title: slide.title,
        bullets: [...slide.bullets],
      })),
    };
  }

  assertInputAllowed(
    input: PresentationInputToModerate,
    audience: PresentationAudience,
  ): void {
    this.assertNoBlockedTerms([input.topic, input.style], audience);
  }

  /**
   * SPEC-029B: an output with a different number of slides never reaches
   * persistence — it is rejected, never trimmed nor padded.
   */
  private assertExactSlideCount(
    slides: PresentationSlidePayloadDto[],
    slideCount: number,
  ): void {
    if (slides.length !== slideCount) {
      throw invalidPresentationOutput();
    }
  }

  private assertConsecutiveSlideNumbers(
    slides: PresentationSlidePayloadDto[],
  ): void {
    const valid = slides.every(
      (slide, index) => slide.slideNumber === index + 1,
    );

    if (!valid) {
      throw invalidPresentationOutput();
    }
  }

  private assertNoBlockedTerms(
    texts: string[],
    audience: PresentationAudience,
  ): void {
    const terms = BLOCKED_TERMS[audience];
    const blocked = texts.some((text) =>
      terms.some((term) => containsWholeTerm(text, term)),
    );

    if (blocked) {
      throw new AiProviderError(
        'CONTENT_BLOCKED',
        'The generated content was blocked for this audience',
      );
    }
  }
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function containsWholeTerm(text: string, term: string): boolean {
  const haystack = normalize(text);
  const needle = normalize(term);
  const pattern = new RegExp(
    `(^|[^a-z0-9])${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`,
  );

  return pattern.test(haystack);
}

function invalidPresentationOutput(): AiProviderError {
  return new AiProviderError(
    'INVALID_OUTPUT',
    'The provider returned an invalid presentation payload',
  );
}
