import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';

export class NarrationRequestDto {
  @ApiProperty({ description: '1-based page number to narrate', minimum: 1 })
  @IsInt()
  @Min(1)
  page!: number;
}

export class NarrationResponseDto {
  @ApiProperty() page!: number;

  @ApiProperty() totalPages!: number;

  @ApiProperty({ description: 'Base64 audio payload' }) audioBase64!: string;

  @ApiProperty() mimeType!: string;

  @ApiProperty() model!: string;

  @ApiProperty() voice!: string;

  @ApiProperty() language!: string;
}
