import { Injectable } from '@nestjs/common';
import type {
  ImageGenerationRequest,
  ImageGenerationResult,
  ImageGeneratorPort,
} from '../domain/ports/image-generator.port';
import { GeminiImageAdapter } from '../infrastructure/gemini/gemini-image.adapter';
import { OpenRouterImageAdapter } from '../infrastructure/openrouter/openrouter-image.adapter';
import { ModelSelectionService } from './model-selection.service';

/**
 * SPEC-036 D7 — dispatches each image generation to the provider resolved for
 * the teacher and passes the resolved model slug to the adapter.
 */
@Injectable()
export class RoutingImageGenerator implements ImageGeneratorPort {
  constructor(
    private readonly modelSelection: ModelSelectionService,
    private readonly gemini: GeminiImageAdapter,
    private readonly openRouter: OpenRouterImageAdapter,
  ) {}

  async generate(
    request: ImageGenerationRequest,
  ): Promise<ImageGenerationResult> {
    const vertical = request.vertical ?? 'book';
    const { provider, model } = await this.modelSelection.resolveModel(
      request.tenantId,
      vertical,
      'image',
    );
    const routed: ImageGenerationRequest = { ...request, vertical, model };

    return provider === 'openrouter'
      ? this.openRouter.generate(routed)
      : this.gemini.generate(routed);
  }
}
