import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { AiErrorDto } from '../common/dto/ai-error.dto';
import {
  SupabaseAuthGuard,
  type AuthenticatedRequest,
} from '../common/guards/supabase-auth.guard';
import {
  CharacterSheetResponseDto,
  ListProfileProtagonistPhotosQueryDto,
  ProtagonistPhotoDetailDto,
  ProtagonistPhotoUploadResponseDto,
  ProtagonistTraitsDto,
  UploadProtagonistPhotoDto,
} from './dto/protagonist-photo.dto';
import { ProtagonistUploadFilter } from './protagonist-upload.filter';
import { ProtagonistPhotosService } from './protagonist-photos.service';
import type { UploadedPhotoFile } from './uploaded-photo-file';

export type { UploadedPhotoFile } from './uploaded-photo-file';

@ApiTags('protagonist-photos')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: AiErrorDto })
@ApiServiceUnavailableResponse({ type: AiErrorDto })
@UseFilters(ProtagonistUploadFilter)
@Controller('protagonist-photos')
export class ProtagonistPhotosController {
  constructor(private readonly photosService: ProtagonistPhotosService) {}

  @Post()
  @UseGuards(SupabaseAuthGuard)
  @UseInterceptors(FileInterceptor('photo'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['photo', 'profileId', 'consentVersion', 'consentAccepted'],
      properties: {
        photo: { type: 'string', format: 'binary' },
        profileId: { type: 'string', format: 'uuid' },
        consentVersion: { type: 'string' },
        consentAccepted: { type: 'boolean' },
      },
    },
  })
  @ApiOperation({
    summary:
      'Upload a private protagonist photo (sanitized, consent-gated, auto-deleted)',
  })
  @ApiCreatedResponse({ type: ProtagonistPhotoUploadResponseDto })
  @ApiUnprocessableEntityResponse({ type: AiErrorDto })
  async upload(
    @UploadedFile() file: UploadedPhotoFile | undefined,
    @Body() dto: UploadProtagonistPhotoDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<ProtagonistPhotoUploadResponseDto> {
    return this.photosService.upload(
      request.user?.id ?? '',
      file,
      dto,
    );
  }

  @Get()
  @UseGuards(SupabaseAuthGuard)
  @ApiOperation({
    summary:
      'List owned protagonist photos for a profile (expired rows marked, deleted excluded)',
  })
  @ApiOkResponse({ type: [ProtagonistPhotoDetailDto] })
  async listByProfile(
    @Query() query: ListProfileProtagonistPhotosQueryDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<ProtagonistPhotoDetailDto[]> {
    return this.photosService.listProfilePhotos(
      request.user?.id ?? '',
      query.profileId,
    );
  }

  @Get(':id')
  @UseGuards(SupabaseAuthGuard)
  @ApiOperation({
    summary: 'Get owned photo metadata with ephemeral signed preview URLs',
  })
  @ApiOkResponse({ type: ProtagonistPhotoDetailDto })
  @ApiNotFoundResponse({ type: AiErrorDto })
  async get(
    @Param('id') photoId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<ProtagonistPhotoDetailDto> {
    return this.photosService.get(request.user?.id ?? '', photoId);
  }

  @Put(':id/traits')
  @UseGuards(SupabaseAuthGuard)
  @ApiOperation({ summary: 'Save validated protagonist traits' })
  @ApiOkResponse({ type: ProtagonistPhotoDetailDto })
  @ApiNotFoundResponse({ type: AiErrorDto })
  async updateTraits(
    @Param('id') photoId: string,
    @Body() dto: ProtagonistTraitsDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<ProtagonistPhotoDetailDto> {
    return this.photosService.updateTraits(
      request.user?.id ?? '',
      photoId,
      dto,
    );
  }

  @Post(':id/character-sheet')
  @UseGuards(SupabaseAuthGuard)
  @ApiOperation({
    summary:
      'Generate the canonical stylized character sheet and delete the original photo',
  })
  @ApiCreatedResponse({ type: CharacterSheetResponseDto })
  @ApiNotFoundResponse({ type: AiErrorDto })
  @ApiUnprocessableEntityResponse({ type: AiErrorDto })
  @ApiServiceUnavailableResponse({ type: AiErrorDto })
  async generateCharacterSheet(
    @Param('id') photoId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<CharacterSheetResponseDto> {
    return this.photosService.generateCharacterSheet(
      request.user?.id ?? '',
      photoId,
    );
  }

  @Delete(':id')
  @UseGuards(SupabaseAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete an owned protagonist photo idempotently' })
  @ApiNoContentResponse()
  async remove(
    @Param('id') photoId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    await this.photosService.remove(request.user?.id ?? '', photoId);
  }
}
