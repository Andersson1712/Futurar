import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  Audience,
  StorySize,
} from '../domain/book-generation.types';
import type { BookStoryConfig } from '../../books/book.repository';

export class GeneratedPageDto {
  @ApiProperty({ example: 1 })
  pageNumber!: number;

  @ApiProperty()
  content!: string;

  @ApiPropertyOptional()
  imagePrompt?: string;

  @ApiPropertyOptional({
    description: 'Short-lived signed URL (never persisted)',
  })
  imageUrl?: string;
}

export class GeneratedBookDto {
  @ApiPropertyOptional()
  id?: string;

  @ApiPropertyOptional()
  version?: number;

  @ApiProperty()
  title!: string;

  @ApiPropertyOptional({ maxLength: 200 })
  dedication?: string;

  @ApiPropertyOptional({ maxLength: 500, description: 'book/v3 character bible' })
  characterBible?: string;

  @ApiPropertyOptional({ maxLength: 80 })
  dedicationTo?: string;

  @ApiPropertyOptional({ maxLength: 200 })
  dedicationReason?: string;

  @ApiPropertyOptional({ enum: ['start', 'end'] })
  dedicationPosition?: 'start' | 'end';

  @ApiPropertyOptional()
  protagonist?: string;

  @ApiPropertyOptional()
  scenery?: string;

  @ApiPropertyOptional()
  mission?: string;

  @ApiPropertyOptional()
  style?: string;

  @ApiPropertyOptional({ enum: ['small', 'medium', 'large'] })
  storySize?: StorySize;

  @ApiPropertyOptional({ enum: ['child', 'teen', 'adult'] })
  audience?: Audience;

  @ApiPropertyOptional()
  customStructure?: string;

  @ApiPropertyOptional()
  storyConfig?: BookStoryConfig;

  @ApiProperty()
  totalPages!: number;

  @ApiProperty({ type: [GeneratedPageDto] })
  pages!: GeneratedPageDto[];
}
