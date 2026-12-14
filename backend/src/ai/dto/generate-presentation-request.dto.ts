import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  PRESENTATION_AUDIENCES,
  PRESENTATION_DEFAULT_SLIDE_COUNT,
  PRESENTATION_PURPOSES,
  PRESENTATION_SLIDE_COUNTS,
  PRESENTATION_STYLE_MAX_LENGTH,
  PRESENTATION_TOPIC_MAX_LENGTH,
  PRESENTATION_TOPIC_MIN_LENGTH,
} from '../domain/presentation-generation.types';
import type {
  PresentationAudience,
  PresentationPurpose,
  PresentationSlideCount,
} from '../domain/presentation-generation.types';

export class GeneratePresentationRequestDto {
  @ApiProperty({ enum: PRESENTATION_PURPOSES, example: 'school' })
  @IsIn([...PRESENTATION_PURPOSES])
  purpose!: PresentationPurpose;

  @ApiProperty({
    minLength: PRESENTATION_TOPIC_MIN_LENGTH,
    maxLength: PRESENTATION_TOPIC_MAX_LENGTH,
    example: 'Los volcanes y como cambian el paisaje',
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(PRESENTATION_TOPIC_MIN_LENGTH)
  @MaxLength(PRESENTATION_TOPIC_MAX_LENGTH)
  topic!: string;

  @ApiPropertyOptional({ enum: PRESENTATION_AUDIENCES, default: 'child' })
  @IsOptional()
  @IsIn([...PRESENTATION_AUDIENCES])
  audience?: PresentationAudience;

  @ApiPropertyOptional({
    enum: PRESENTATION_SLIDE_COUNTS,
    default: PRESENTATION_DEFAULT_SLIDE_COUNT,
  })
  @IsOptional()
  @IsIn([...PRESENTATION_SLIDE_COUNTS])
  slideCount?: PresentationSlideCount;

  @ApiProperty({ maxLength: PRESENTATION_STYLE_MAX_LENGTH, example: 'Simple' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(PRESENTATION_STYLE_MAX_LENGTH)
  style!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Student/profile the presentation belongs to',
  })
  @IsOptional()
  @IsUUID()
  profileId?: string;
}
