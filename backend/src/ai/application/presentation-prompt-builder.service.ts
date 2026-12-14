import { Injectable } from '@nestjs/common';
import {
  PRESENTATION_PROMPT_VERSION,
  buildPresentationPrompt,
  buildPresentationResponseJsonSchema,
  buildPresentationSystemInstruction,
} from '../prompts/presentation/v1';
import type { PresentationPromptParams } from '../prompts/presentation/v1';
import {
  PRESENTATION_DEFAULT_AUDIENCE,
  PRESENTATION_DEFAULT_SLIDE_COUNT,
} from '../domain/presentation-generation.types';
import type { PresentationGenerationCommand } from './presentation-generation.use-case';

export const PRESENTATION_LANGUAGE = 'es-AR';
export const PRESENTATION_TEMPERATURE = 0.7;
export const PRESENTATION_MAX_OUTPUT_TOKENS = 4096;

export interface PresentationPrompt {
  version: string;
  systemInstruction: string;
  prompt: string;
  responseJsonSchema: Record<string, unknown>;
}

@Injectable()
export class PresentationPromptBuilderService {
  build(command: PresentationGenerationCommand): PresentationPrompt {
    const params: PresentationPromptParams = {
      purpose: command.purpose,
      topic: command.topic,
      audience: command.audience ?? PRESENTATION_DEFAULT_AUDIENCE,
      slideCount: command.slideCount ?? PRESENTATION_DEFAULT_SLIDE_COUNT,
      style: command.style,
      language: PRESENTATION_LANGUAGE,
    };

    return {
      version: PRESENTATION_PROMPT_VERSION,
      systemInstruction: buildPresentationSystemInstruction(params),
      prompt: buildPresentationPrompt(params),
      responseJsonSchema: buildPresentationResponseJsonSchema(
        params.slideCount,
      ),
    };
  }
}
