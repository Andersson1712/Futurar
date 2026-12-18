import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

const MODEL_SLUG_MAX_LENGTH = 120;
const PROVIDERS = ['gemini', 'openrouter'] as const;

export class ModelPreferenceDto {
  // Provider is validated by ModelSelectionService (422 INVALID_PROVIDER);
  // the DTO only checks the shape so the spec error code is reachable.
  @ApiPropertyOptional({ enum: PROVIDERS })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  textProvider?: 'gemini' | 'openrouter';

  @ApiPropertyOptional({ enum: PROVIDERS })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  imageProvider?: 'gemini' | 'openrouter';

  @ApiPropertyOptional({ description: 'Teacher-selected text model slug' })
  @IsOptional()
  @IsString()
  @MaxLength(MODEL_SLUG_MAX_LENGTH)
  textModel?: string;

  @ApiPropertyOptional({ description: 'Teacher-selected image model slug' })
  @IsOptional()
  @IsString()
  @MaxLength(MODEL_SLUG_MAX_LENGTH)
  imageModel?: string;

  @ApiPropertyOptional({ description: 'Gemini TTS model slug' })
  @IsOptional()
  @IsString()
  @MaxLength(MODEL_SLUG_MAX_LENGTH)
  ttsModel?: string;

  @ApiPropertyOptional({ description: 'Gemini TTS voice name' })
  @IsOptional()
  @IsString()
  @MaxLength(MODEL_SLUG_MAX_LENGTH)
  ttsVoice?: string;

  @ApiPropertyOptional({ description: 'Gemini TTS language code' })
  @IsOptional()
  @IsString()
  @MaxLength(MODEL_SLUG_MAX_LENGTH)
  ttsLanguage?: string;
}

export class ModelPreferenceResponseDto {
  @ApiProperty() textProvider!: 'gemini' | 'openrouter';

  @ApiProperty() textModel!: string;

  @ApiProperty() imageProvider!: 'gemini' | 'openrouter';

  @ApiProperty() imageModel!: string;

  @ApiProperty() ttsModel!: string;

  @ApiProperty() ttsVoice!: string;

  @ApiProperty() ttsLanguage!: string;
}

export class ProviderDefaultDto {
  @ApiProperty({ enum: PROVIDERS }) provider!: 'gemini' | 'openrouter';

  @ApiProperty() model!: string;
}

export class TtsDefaultsDto {
  @ApiProperty() model!: string;

  @ApiProperty() voice!: string;

  @ApiProperty() language!: string;
}

export class ModelDefaultsDto {
  @ApiProperty({ type: ProviderDefaultDto }) text!: ProviderDefaultDto;

  @ApiProperty({ type: ProviderDefaultDto }) image!: ProviderDefaultDto;

  @ApiProperty({ type: TtsDefaultsDto }) tts!: TtsDefaultsDto;
}

export class TtsCatalogDto {
  @ApiProperty({ type: [String] }) models!: string[];

  @ApiProperty({ type: [String] }) voices!: string[];

  @ApiProperty({ type: [String] }) languages!: string[];
}

export class ProviderAvailabilityDto {
  @ApiProperty({
    enum: [
      'ready',
      'missing_key',
      'unreadable_key',
      'flag_disabled',
      'list_failed',
    ],
  })
  availability!:
    | 'ready'
    | 'missing_key'
    | 'unreadable_key'
    | 'flag_disabled'
    | 'list_failed';
}

export class ModelCatalogDto {
  @ApiProperty({
    example: {
      gemini: ['gemini-3.8-flash'],
      openrouter: ['google/gemini-3.8-flash'],
    },
  })
  text!: { gemini: string[]; openrouter: string[] };

  @ApiProperty({
    example: {
      gemini: ['gemini-3.1-flash-image'],
      openrouter: ['google/gemini-3.1-flash-image'],
    },
  })
  image!: { gemini: string[]; openrouter: string[] };

  @ApiProperty({
    example: {
      gemini: {
        models: ['gemini-3.8-flash-tts'],
        voices: ['Kore'],
        languages: ['es-419'],
      },
    },
  })
  tts!: { gemini: TtsCatalogDto };

  @ApiProperty({ type: ModelDefaultsDto }) defaults!: ModelDefaultsDto;

  @ApiProperty({
    example: {
      gemini: { availability: 'ready' },
      openrouter: { availability: 'flag_disabled' },
    },
  })
  providers!: {
    gemini: ProviderAvailabilityDto;
    openrouter: ProviderAvailabilityDto;
  };
}
