import { Injectable } from '@nestjs/common';
import {
  BOOK_PROMPT_VERSION,
  BOOK_RESPONSE_JSON_SCHEMA,
  buildBookPrompt,
  buildBookSystemInstruction,
} from '../prompts/book/v2';
import type { BookPromptParams } from '../prompts/book/v2';
import type { BookGenerationCommand } from './book-generation.use-case';

export const BOOK_LANGUAGE = 'es-AR';
export const BOOK_TEMPERATURE = 0.8;
export const BOOK_MAX_OUTPUT_TOKENS = 16_384;

export interface BookPrompt {
  version: string;
  systemInstruction: string;
  prompt: string;
  responseJsonSchema: Record<string, unknown>;
}

export interface BookPromptOptions {
  imagesEnabled?: boolean;
}

@Injectable()
export class PromptBuilderService {
  build(
    command: BookGenerationCommand,
    options: BookPromptOptions = {},
  ): BookPrompt {
    const params: BookPromptParams = {
      protagonist: command.protagonist,
      scenery: command.scenery,
      mission: command.mission,
      style: command.style,
      storySize: command.storySize ?? 'medium',
      customStructure: command.customStructure,
      dedication: command.dedication,
      audience: command.audience ?? 'child',
      language: BOOK_LANGUAGE,
      imagesEnabled: options.imagesEnabled === true,
    };

    return {
      version: BOOK_PROMPT_VERSION,
      systemInstruction: buildBookSystemInstruction(params),
      prompt: buildBookPrompt(params),
      responseJsonSchema: BOOK_RESPONSE_JSON_SCHEMA,
    };
  }
}
