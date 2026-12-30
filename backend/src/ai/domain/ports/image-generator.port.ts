import type { GenerationVertical } from '../generation-vertical';
import type { ReferenceImage } from './reference-image';

export type ImageSize = '1K' | '2K' | '4K';

export interface ImageGenerationRequest {
  prompt: string;
  aspectRatio?: string;
  imageSize?: ImageSize;
  tenantId?: string;
  // SPEC-033B: owning vertical; adapters default to 'book' when absent.
  vertical?: GenerationVertical;
  // SPEC-036 D7: model resolved per teacher; adapters fall back to env.
  model?: string;
  // SPEC-040: at most one reference image guiding the illustration.
  referenceImages?: ReferenceImage[];
}

export interface ImageGenerationUsage {
  // SPEC-033: per-response provider cost in USD. Absent for providers
  // that report no cost (Gemini default path).
  costUsd?: number;
}

export interface ImageGenerationResult {
  data: Buffer;
  mimeType: string;
  model: string;
  usage?: ImageGenerationUsage;
  // SPEC-040: true only when the provider actually applied the reference.
  referenceApplied?: boolean;
}

export interface ImageGeneratorPort {
  generate(request: ImageGenerationRequest): Promise<ImageGenerationResult>;
}
