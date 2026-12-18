import { Injectable } from '@nestjs/common';
import type {
  TextGenerationRequest,
  TextGenerationResult,
  TextGeneratorPort,
} from '../domain/ports/text-generator.port';
import { GeminiTextAdapter } from '../infrastructure/gemini/gemini-text.adapter';
import { OpenRouterTextAdapter } from '../infrastructure/openrouter/openrouter-text.adapter';
import { ModelSelectionService } from './model-selection.service';

/**
 * SPEC-036 D7 — dispatches each text generation to the provider resolved for
 * the teacher (teacher preference → env default → hard default) and passes
 * the resolved model slug to the adapter.
 */
@Injectable()
export class RoutingTextGenerator implements TextGeneratorPort {
  constructor(
    private readonly modelSelection: ModelSelectionService,
    private readonly gemini: GeminiTextAdapter,
    private readonly openRouter: OpenRouterTextAdapter,
  ) {}

  async generate(
    request: TextGenerationRequest,
  ): Promise<TextGenerationResult> {
    const vertical = request.vertical ?? 'book';
    const { provider, model } = await this.modelSelection.resolveModel(
      request.tenantId,
      vertical,
      'text',
    );
    const routed: TextGenerationRequest = { ...request, vertical, model };

    return provider === 'openrouter'
      ? this.openRouter.generate(routed)
      : this.gemini.generate(routed);
  }
}
