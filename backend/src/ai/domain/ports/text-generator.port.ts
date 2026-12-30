import type { GenerationVertical } from '../generation-vertical';
import type { ReferenceImage } from './reference-image';

export interface TextGenerationRequest {
  prompt: string;
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  responseJsonSchema?: Record<string, unknown>;
  tenantId?: string;
  // SPEC-033B: owning vertical; adapters default to 'book' when absent.
  vertical?: GenerationVertical;
  // SPEC-036 D7: model resolved per teacher; adapters fall back to env.
  model?: string;
  // SPEC-040: at most one reference image for vision analysis.
  referenceImages?: ReferenceImage[];
}

export interface TextGenerationUsage {
  inputTokens?: number;
  outputTokens?: number;
  // SPEC-033: per-response provider cost in USD (OpenRouter `usage.cost`).
  // Absent for providers that report no cost (Gemini default path).
  costUsd?: number;
}

export interface TextGenerationResult {
  text: string;
  model: string;
  usage?: TextGenerationUsage;
  // SPEC-040: true when the provider accepted the reference image.
  referenceApplied?: boolean;
}

export interface TextGeneratorPort {
  generate(request: TextGenerationRequest): Promise<TextGenerationResult>;
}
