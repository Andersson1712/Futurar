import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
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
import { ModelSelectionService } from './application/model-selection.service';
import type {
  ModelCatalog,
  ModelPreference,
} from './application/model-selection.service';
import {
  ModelCatalogDto,
  ModelPreferenceDto,
  ModelPreferenceResponseDto,
} from './dto/model-preference.dto';

/**
 * SPEC-033B / SPEC-036 — teacher-facing provider-aware catalog and preference.
 * Same teacher auth as `AiCredentialsController` (Supabase bearer token).
 */
@ApiTags('ai')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: AiErrorDto })
@Controller('ai')
export class ModelCatalogController {
  constructor(private readonly models: ModelSelectionService) {}

  @Get('models')
  @UseGuards(SupabaseAuthGuard)
  @ApiOperation({ summary: 'List the provider-aware AI model catalog' })
  @ApiOkResponse({ type: ModelCatalogDto })
  @ApiServiceUnavailableResponse({ type: AiErrorDto })
  catalog(@Req() request: AuthenticatedRequest): Promise<ModelCatalog> {
    return this.models.catalog(request.user?.id);
  }

  @Get('model-preferences')
  @UseGuards(SupabaseAuthGuard)
  @ApiOperation({ summary: 'Read the teacher AI preferences' })
  @ApiOkResponse({ type: ModelPreferenceResponseDto })
  getPreference(
    @Req() request: AuthenticatedRequest,
  ): Promise<ModelPreference> {
    return this.models.getPreference(request.user?.id ?? '');
  }

  @Put('model-preferences')
  @UseGuards(SupabaseAuthGuard)
  @ApiOperation({ summary: 'Save the teacher AI preferences (partial)' })
  @ApiBody({ type: ModelPreferenceDto })
  @ApiOkResponse({ type: ModelPreferenceResponseDto })
  @ApiUnprocessableEntityResponse({ type: AiErrorDto })
  savePreference(
    @Body() dto: ModelPreferenceDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<ModelPreference> {
    return this.models.savePreference(request.user?.id ?? '', dto);
  }
}
