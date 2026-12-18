import { Body, Controller, Param, Post, Req, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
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
import { BooksNarrationService } from './books-narration.service';
import { NarrationRequestDto, NarrationResponseDto } from './dto/narration.dto';

/**
 * SPEC-036 D9 — read-aloud narration of an owned book page.
 * Same bearer auth as the rest of the books API.
 */
@ApiTags('books')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: AiErrorDto })
@ApiServiceUnavailableResponse({ type: AiErrorDto })
@Controller('books')
export class BooksNarrationController {
  constructor(private readonly narration: BooksNarrationService) {}

  @Post(':id/narration')
  @UseGuards(SupabaseAuthGuard)
  @ApiOperation({ summary: 'Narrate one page of an owned book with TTS' })
  @ApiBody({ type: NarrationRequestDto })
  @ApiOkResponse({ type: NarrationResponseDto })
  @ApiNotFoundResponse({ type: AiErrorDto })
  @ApiUnprocessableEntityResponse({ type: AiErrorDto })
  synthesize(
    @Param('id') bookId: string,
    @Body() dto: NarrationRequestDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<NarrationResponseDto> {
    return this.narration.narrate(bookId, request.user?.id ?? '', dto.page);
  }
}
