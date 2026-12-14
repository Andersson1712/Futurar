import { Inject, Injectable } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import type { GeneratedPresentationSlide } from '../ai/domain/presentation-generation.types';
import { AiErrorException } from '../common/errors/ai-error.exception';
import { PRESENTATION_REPOSITORY } from './presentation.repository';
import type {
  PresentationRepository,
  StoredPresentation,
  StoredPresentationSummary,
} from './presentation.repository';

export class PresentationSummaryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  purpose!: string;

  @ApiProperty()
  slideCount!: number;

  @ApiProperty()
  isFavorite!: boolean;

  @ApiProperty()
  version!: number;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}

export class PresentationContentDto {
  @ApiProperty()
  title!: string;

  @ApiProperty({
    type: 'array',
    items: {
      type: 'object',
      properties: {
        slideNumber: { type: 'number' },
        title: { type: 'string' },
        bullets: { type: 'array', items: { type: 'string' } },
      },
    },
  })
  slides!: GeneratedPresentationSlide[];
}

export class PresentationDetailDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  purpose!: string;

  @ApiProperty()
  topic!: string;

  @ApiPropertyOptional()
  audience?: string;

  @ApiProperty()
  slideCount!: number;

  @ApiProperty()
  style!: string;

  @ApiProperty()
  isFavorite!: boolean;

  @ApiProperty({ type: PresentationContentDto })
  content!: PresentationContentDto;

  @ApiProperty()
  version!: number;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}

export class ListPresentationsQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  profileId?: string;
}

@Injectable()
export class PresentationsService {
  constructor(
    @Inject(PRESENTATION_REPOSITORY)
    private readonly presentations: PresentationRepository,
  ) {}

  async list(
    userId: string,
    profileId?: string,
  ): Promise<PresentationSummaryDto[]> {
    const presentations = await this.presentations.listByUser(
      userId,
      profileId,
    );

    return presentations.map(toSummaryDto);
  }

  async get(
    presentationId: string,
    userId: string,
  ): Promise<PresentationDetailDto> {
    const presentation = await this.presentations.findById(
      presentationId,
      userId,
    );

    if (!presentation) {
      throw new AiErrorException(
        404,
        'NOT_FOUND',
        'Presentation not found',
      );
    }

    return toDetailDto(presentation);
  }

  async remove(presentationId: string, userId: string): Promise<void> {
    const deleted = await this.presentations.softDelete(presentationId, userId);

    if (!deleted) {
      throw new AiErrorException(
        404,
        'NOT_FOUND',
        'Presentation not found',
      );
    }
  }
}

function toSummaryDto(
  summary: StoredPresentationSummary,
): PresentationSummaryDto {
  return {
    id: summary.id,
    title: summary.title,
    purpose: summary.purpose,
    slideCount: summary.slideCount,
    isFavorite: summary.isFavorite,
    version: summary.currentVersion,
    createdAt: summary.createdAt.toISOString(),
    updatedAt: summary.updatedAt.toISOString(),
  };
}

function toDetailDto(presentation: StoredPresentation): PresentationDetailDto {
  return {
    id: presentation.id,
    title: presentation.title,
    purpose: presentation.version.purpose,
    topic: presentation.version.topic,
    audience: presentation.version.audience,
    slideCount: presentation.version.slideCount,
    style: presentation.version.style,
    isFavorite: presentation.isFavorite,
    content: {
      title: presentation.version.title,
      slides: presentation.version.slides,
    },
    version: presentation.currentVersion,
    createdAt: presentation.createdAt.toISOString(),
    updatedAt: presentation.updatedAt.toISOString(),
  };
}
