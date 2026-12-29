import { Inject, Injectable } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AiProviderError } from '../ai/ai.errors';
import type { TextGeneratorPort } from '../ai/domain/ports/text-generator.port';
import { TEXT_GENERATOR } from '../ai/tokens';
import { ProtagonistTraitsDto } from './dto/protagonist-photo.dto';
import {
  ASSISTIVE_DEVICES,
  type ProtagonistTraits,
} from './protagonist-traits';

export const PROTAGONIST_TRAITS_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    hairColor: { type: 'string', maxLength: 80 },
    hairStyle: { type: 'string', maxLength: 80 },
    skinTone: { type: 'string', maxLength: 80 },
    eyeColor: { type: 'string', maxLength: 80 },
    glasses: { type: 'string', maxLength: 80 },
    freckles: { type: 'string', maxLength: 80 },
    assistiveDevices: {
      type: 'array',
      maxItems: 6,
      items: { type: 'string', enum: [...ASSISTIVE_DEVICES] },
    },
    clothingHints: { type: 'string', maxLength: 80 },
    distinguishingFeatures: { type: 'string', maxLength: 80 },
  },
  additionalProperties: false,
};

export const PROTAGONIST_TRAITS_SYSTEM_INSTRUCTION = [
  'Sos un analista visual que describe únicamente rasgos físicos objetivos y visibles de una foto.',
  'No inventes ni infieras nombres, edad, género, etnia, nacionalidad, religión, salud, personalidad ni identidad.',
  'Si un rasgo no es claramente visible, omitilo.',
  'Usá únicamente los campos permitidos del esquema JSON; nada de texto libre ni campos extra.',
  'Respondé únicamente con JSON válido que cumpla el esquema.',
].join(' ');

export const PROTAGONIST_TRAITS_PROMPT = [
  'Analizá la imagen de referencia y devolvé los rasgos visuales objetivos del niño o niña.',
  'Describí solo lo visible: color y estilo de pelo, tono de piel, color de ojos, anteojos, pecas, dispositivos de apoyo visibles, pistas de ropa y rasgos distintivos.',
  'Cada texto debe ser breve (máximo 80 caracteres), en español, sin nombres ni suposiciones.',
  'Devolvé exactamente un objeto JSON con los campos del esquema solicitado.',
].join(' ');

export interface AnalyzeTraitsInput {
  data: Buffer;
  mimeType: string;
  tenantId: string;
}

@Injectable()
export class ProtagonistTraitsAnalyzer {
  constructor(
    @Inject(TEXT_GENERATOR) private readonly textGenerator: TextGeneratorPort,
  ) {}

  async analyze(input: AnalyzeTraitsInput): Promise<ProtagonistTraits> {
    const result = await this.textGenerator.generate({
      prompt: PROTAGONIST_TRAITS_PROMPT,
      systemInstruction: PROTAGONIST_TRAITS_SYSTEM_INSTRUCTION,
      temperature: 0.1,
      maxOutputTokens: 1024,
      responseJsonSchema: PROTAGONIST_TRAITS_JSON_SCHEMA,
      tenantId: input.tenantId,
      vertical: 'book',
      referenceImages: [{ data: input.data, mimeType: input.mimeType }],
    });

    if (result.referenceApplied === false) {
      throw new AiProviderError(
        'PROVIDER_UNAVAILABLE',
        'The text provider cannot accept the reference image for traits analysis',
      );
    }

    return parseAndValidateTraits(result.text);
  }
}

export function parseAndValidateTraits(text: string): ProtagonistTraits {
  const parsed = parseJsonObject(text);

  if (!parsed) {
    throw invalidTraits();
  }

  const dto = plainToInstance(ProtagonistTraitsDto, parsed);
  const errors = validateSync(dto, {
    skipMissingProperties: false,
    forbidUnknownValues: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });

  if (errors.length > 0) {
    throw invalidTraits();
  }

  const traits = normalizeValidatedTraits(dto);
  const hasValue =
    Object.values(traits).some(
      (value) =>
        typeof value === 'string'
          ? value.trim().length > 0
          : Array.isArray(value) && value.length > 0,
    ) || false;

  if (!hasValue) {
    throw invalidTraits();
  }

  return traits;
}

function normalizeValidatedTraits(dto: ProtagonistTraitsDto): ProtagonistTraits {
  const traits: ProtagonistTraits = {};
  const fields = [
    'hairColor',
    'hairStyle',
    'skinTone',
    'eyeColor',
    'glasses',
    'freckles',
    'clothingHints',
    'distinguishingFeatures',
  ] as const;

  for (const field of fields) {
    const value = dto[field];

    if (typeof value === 'string' && value.trim().length > 0) {
      traits[field] = value;
    }
  }

  if (dto.assistiveDevices !== undefined) {
    traits.assistiveDevices = [...dto.assistiveDevices];
  }

  return traits;
}

function parseJsonObject(text: string): Record<string, unknown> | undefined {
  const trimmed = text.trim();

  if (!trimmed) return undefined;

  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const body = (fenced?.[1] ?? trimmed).trim();

  if (body.startsWith('[')) return undefined;

  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');

  if (start === -1 || end <= start) return undefined;

  try {
    const value: unknown = JSON.parse(body.slice(start, end + 1));

    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value)
    ) {
      return undefined;
    }

    return value as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function invalidTraits(): AiProviderError {
  return new AiProviderError(
    'INVALID_OUTPUT',
    'The provider returned invalid protagonist traits',
  );
}
