import { Injectable } from '@nestjs/common';
import {
  BOOK_PROMPT_VERSION,
  BOOK_RESPONSE_JSON_SCHEMA,
  buildBookPrompt,
  buildBookSystemInstruction,
} from '../prompts/book/v2';
import type { BookPromptParams } from '../prompts/book/v2';
import {
  BOOK_PROMPT_VERSION as BOOK_V3_PROMPT_VERSION,
  BOOK_RESPONSE_JSON_SCHEMA as BOOK_V3_RESPONSE_JSON_SCHEMA,
  buildBookPrompt as buildBookV3Prompt,
  buildBookSystemInstruction as buildBookV3SystemInstruction,
} from '../prompts/book/v3';
import type {
  BookPromptParams as BookV3PromptParams,
  BookProtagonistTraits,
} from '../prompts/book/v3';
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
  // SPEC-040: present only for photo-protagonist books, which select book/v3.
  protagonistTraits?: BookProtagonistTraits;
}

@Injectable()
export class PromptBuilderService {
  build(
    command: BookGenerationCommand,
    options: BookPromptOptions = {},
  ): BookPrompt {
    const baseParams = {
      protagonist: command.protagonist,
      scenery: command.scenery,
      mission: command.mission,
      style: command.style,
      storySize: command.storySize ?? 'medium' as const,
      customStructure: command.customStructure,
      dedication: command.dedication,
      audience: command.audience ?? ('child' as const),
      language: BOOK_LANGUAGE,
      imagesEnabled: options.imagesEnabled === true,
    };
    const useV3 =
      Boolean(command.protagonistPhotoId) ||
      options.protagonistTraits !== undefined;

    if (useV3) {
      const params: BookV3PromptParams = {
        ...baseParams,
        protagonistTraits: options.protagonistTraits,
      };

      return {
        version: BOOK_V3_PROMPT_VERSION,
        systemInstruction: buildBookV3SystemInstruction(params),
        prompt: buildBookV3Prompt(params),
        responseJsonSchema: BOOK_V3_RESPONSE_JSON_SCHEMA,
      };
    }

    const params: BookPromptParams = baseParams;

    return {
      version: BOOK_PROMPT_VERSION,
      systemInstruction: buildBookSystemInstruction(params),
      prompt: buildBookPrompt(params),
      responseJsonSchema: BOOK_RESPONSE_JSON_SCHEMA,
    };
  }
}
