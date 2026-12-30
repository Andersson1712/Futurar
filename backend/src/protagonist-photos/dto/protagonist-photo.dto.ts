import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import {
  ASSISTIVE_DEVICES,
  type AssistiveDevice,
  type ProtagonistTraits,
} from '../protagonist-traits';

const toConsentBoolean = ({ value }: { value: unknown }): unknown => {
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;

  return value;
};

export class UploadProtagonistPhotoDto {
  @ApiProperty({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  profileId?: string;

  @ApiProperty({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  consentVersion?: string;

  @ApiProperty()
  @IsOptional()
  @Transform(toConsentBoolean)
  @IsBoolean()
  consentAccepted?: boolean;
}

export class ProtagonistTraitsDto implements ProtagonistTraits {
  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  hairColor?: string;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  hairStyle?: string;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  skinTone?: string;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  eyeColor?: string;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  glasses?: string;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  freckles?: string;

  @ApiPropertyOptional({ enum: ASSISTIVE_DEVICES, maxItems: 6 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @IsIn([...ASSISTIVE_DEVICES], { each: true })
  assistiveDevices?: AssistiveDevice[];

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  clothingHints?: string;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  distinguishingFeatures?: string;
}

export class ListProfileProtagonistPhotosQueryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  profileId!: string;
}

export class ProtagonistPhotoUploadResponseDto {
  @ApiProperty()
  photoId!: string;

  @ApiProperty()
  expiresAt!: string;

  @ApiProperty()
  mimeType!: string;

  @ApiProperty()
  sizeBytes!: number;
}

export class CharacterSheetResponseDto {
  @ApiProperty()
  sheetPath!: string;

  @ApiProperty({ type: ProtagonistTraitsDto })
  traits!: ProtagonistTraitsDto;

  @ApiProperty({ enum: ['photo-reference', 'photo-traits'] })
  source!: 'photo-reference' | 'photo-traits';
}

export class ProtagonistPhotoDetailDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  photoId!: string;

  @ApiProperty()
  profileId!: string;

  @ApiProperty()
  mimeType!: string;

  @ApiProperty()
  sizeBytes!: number;

  @ApiProperty()
  consentVersion!: string;

  @ApiProperty()
  consentAcceptedAt!: string;

  @ApiPropertyOptional({ type: ProtagonistTraitsDto, nullable: true })
  traits?: ProtagonistTraitsDto | null;

  @ApiPropertyOptional({ nullable: true })
  sheetPath?: string | null;

  @ApiProperty({ enum: ['active', 'expired', 'deleted', 'sheet_ready'] })
  status!: 'active' | 'expired' | 'deleted' | 'sheet_ready';

  @ApiProperty()
  expiresAt!: string;

  @ApiPropertyOptional({ nullable: true })
  deletedAt?: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Ephemeral short-TTL signed preview URL while active, never persisted',
  })
  photoPreviewUrl?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Ephemeral short-TTL signed sheet preview URL when sheetPath is set, never persisted',
  })
  sheetPreviewUrl?: string | null;
}
