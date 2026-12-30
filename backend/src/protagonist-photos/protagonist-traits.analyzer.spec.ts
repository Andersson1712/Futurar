import type { TextGeneratorPort } from '../ai/domain/ports/text-generator.port';
import { AiProviderError } from '../ai/ai.errors';
import {
  PROTAGONIST_TRAITS_JSON_SCHEMA,
  ProtagonistTraitsAnalyzer,
} from './protagonist-traits.analyzer';

const PHOTO = Buffer.from('sanitized-photo-bytes');

function buildAnalyzer(
  generate: jest.Mock,
): ProtagonistTraitsAnalyzer {
  const port = { generate } as unknown as TextGeneratorPort;

  return new ProtagonistTraitsAnalyzer(port);
}

describe('ProtagonistTraitsAnalyzer (SPEC-040 S3)', () => {
  it('analyzes objective visible traits from the reference photo', async () => {
    const generate = jest.fn().mockResolvedValue({
      text: JSON.stringify({
        hairColor: 'marrón',
        hairStyle: 'corto',
        skinTone: 'trigueño',
        eyeColor: 'oscuro',
        glasses: 'anteojos redondos',
        freckles: 'pecas en las mejillas',
        assistiveDevices: ['wheelchair', 'eyeglasses'],
        clothingHints: 'remera azul',
        distinguishingFeatures: 'cicatriz en la ceja',
      }),
      model: 'gemini-vision',
      referenceApplied: true,
    });
    const analyzer = buildAnalyzer(generate);

    const traits = await analyzer.analyze({
      data: PHOTO,
      mimeType: 'image/jpeg',
      tenantId: 'user-1',
    });

    expect(traits).toEqual({
      hairColor: 'marrón',
      hairStyle: 'corto',
      skinTone: 'trigueño',
      eyeColor: 'oscuro',
      glasses: 'anteojos redondos',
      freckles: 'pecas en las mejillas',
      assistiveDevices: ['wheelchair', 'eyeglasses'],
      clothingHints: 'remera azul',
      distinguishingFeatures: 'cicatriz en la ceja',
    });
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'user-1',
        referenceImages: [{ data: PHOTO, mimeType: 'image/jpeg' }],
        responseJsonSchema: PROTAGONIST_TRAITS_JSON_SCHEMA,
      }),
    );
    expect(generate.mock.calls[0][0].systemInstruction).toMatch(
      /No inventes ni infieras nombres, edad, género, etnia/i,
    );
  });

  it('keeps the schema strict with only the allowed fields and lengths', () => {
    const schema = PROTAGONIST_TRAITS_JSON_SCHEMA as {
      properties: Record<string, { maxLength?: number; maxItems?: number; enum?: string[] }>;
      additionalProperties: boolean;
    };

    expect(schema.additionalProperties).toBe(false);
    expect(Object.keys(schema.properties).sort()).toEqual(
      [
        'assistiveDevices',
        'clothingHints',
        'distinguishingFeatures',
        'eyeColor',
        'freckles',
        'glasses',
        'hairColor',
        'hairStyle',
        'skinTone',
      ].sort(),
    );
    for (const field of [
      'hairColor',
      'hairStyle',
      'skinTone',
      'eyeColor',
      'glasses',
      'freckles',
      'clothingHints',
      'distinguishingFeatures',
    ]) {
      expect(schema.properties[field].maxLength).toBe(80);
    }
    expect(schema.properties.assistiveDevices.maxItems).toBe(6);
    expect(schema.properties.assistiveDevices.enum).toBeUndefined();
    expect(
      (
        schema.properties.assistiveDevices as unknown as {
          items: { enum: string[] };
        }
      ).items.enum,
    ).toEqual(['wheelchair', 'walker', 'eyeglasses', 'hearingAid', 'other']);
  });

  it.each([
    ['free-form prose', 'La nena tiene pelo marrón y parece de 7 años'],
    ['malformed JSON', '{"hairColor":'],
    ['empty object', '{}'],
    ['all blank values', '{"hairColor":"   ","clothingHints":""}'],
    ['more than 6 devices', JSON.stringify({ assistiveDevices: Array(7).fill('other') })],
    ['invalid device', JSON.stringify({ assistiveDevices: ['spaceship'] })],
    ['value over 80 chars', JSON.stringify({ hairColor: 'x'.repeat(81) })],
    ['array instead of object', JSON.stringify([{ hairColor: 'brown' }])],
  ])('rejects %s without inventing traits', async (_name, text) => {
    const generate = jest.fn().mockResolvedValue({
      text,
      model: 'gemini-vision',
    });
    const analyzer = buildAnalyzer(generate);

    await expect(
      analyzer.analyze({
        data: PHOTO,
        mimeType: 'image/png',
        tenantId: 'user-1',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_OUTPUT' });
  });

  it.each([
    ['name', { hairColor: 'brown', name: 'Ana' }],
    ['inferred age', { hairColor: 'brown', age: 7 }],
    ['inferred gender', { hairColor: 'brown', gender: 'girl' }],
    ['inferred ethnicity', { hairColor: 'brown', ethnicity: 'latina' }],
  ])('rejects unknown inference field %s', async (_name, value) => {
    const generate = jest.fn().mockResolvedValue({
      text: JSON.stringify(value),
      model: 'gemini-vision',
    });
    const analyzer = buildAnalyzer(generate);

    await expect(
      analyzer.analyze({
        data: PHOTO,
        mimeType: 'image/jpeg',
        tenantId: 'user-1',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_OUTPUT' });
  });

  it('accepts fenced JSON output from the provider', async () => {
    const generate = jest.fn().mockResolvedValue({
      text: '```json\n{"hairColor":"negro","freckles":"pocas"}\n```',
      model: 'gemini-vision',
    });
    const analyzer = buildAnalyzer(generate);

    await expect(
      analyzer.analyze({
        data: PHOTO,
        mimeType: 'image/jpeg',
        tenantId: 'user-1',
      }),
    ).resolves.toEqual({ hairColor: 'negro', freckles: 'pocas' });
  });

  it('fails with PROVIDER_UNAVAILABLE when the provider cannot use the reference', async () => {
    const generate = jest.fn().mockResolvedValue({
      text: '{"hairColor":"brown"}',
      model: 'text-only',
      referenceApplied: false,
    });
    const analyzer = buildAnalyzer(generate);

    await expect(
      analyzer.analyze({
        data: PHOTO,
        mimeType: 'image/jpeg',
        tenantId: 'user-1',
      }),
    ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
  });

  it('propagates provider errors instead of inventing traits', async () => {
    const generate = jest
      .fn()
      .mockRejectedValue(
        new AiProviderError('PROVIDER_UNAVAILABLE', 'down'),
      );
    const analyzer = buildAnalyzer(generate);

    await expect(
      analyzer.analyze({
        data: PHOTO,
        mimeType: 'image/jpeg',
        tenantId: 'user-1',
      }),
    ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
  });
});
