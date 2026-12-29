import { BOOK_PROMPT_VERSION } from '../prompts/book/v2';
import { BOOK_PROMPT_VERSION as BOOK_V3_PROMPT_VERSION } from '../prompts/book/v3';
import type { BookGenerationCommand } from './book-generation.use-case';
import { PromptBuilderService } from './prompt-builder.service';

const BASE_COMMAND: BookGenerationCommand = {
  protagonist: 'Un dragón curioso',
  scenery: 'Un bosque mágico',
  mission: 'Encontrar la estrella perdida',
  style: 'Acuarela',
  storySize: 'small',
  userId: 'user-1',
};

describe('PromptBuilderService', () => {
  const builder = new PromptBuilderService();

  it('builds a versioned prompt with the synopsis and page guidance', () => {
    const result = builder.build(BASE_COMMAND);

    expect(result.version).toBe(BOOK_PROMPT_VERSION);
    expect(result.prompt).toContain('Un dragón curioso');
    expect(result.prompt).toContain('Un bosque mágico');
    expect(result.prompt).toContain('Encontrar la estrella perdida');
    expect(result.prompt).toContain('Acuarela');
    expect(result.prompt).toContain('Exactamente 5 páginas');
    expect(result.responseJsonSchema).toBeDefined();
  });

  it('uses size-specific page counts', () => {
    const medium = builder.build({ ...BASE_COMMAND, storySize: 'medium' });
    const large = builder.build({ ...BASE_COMMAND, storySize: 'large' });

    expect(medium.prompt).toContain('Exactamente 10 páginas');
    expect(large.prompt).toContain('Exactamente 15 páginas');
  });

  it('applies the child audience by default and other audiences when set', () => {
    const child = builder.build(BASE_COMMAND);
    const teen = builder.build({ ...BASE_COMMAND, audience: 'teen' });
    const adult = builder.build({ ...BASE_COMMAND, audience: 'adult' });

    expect(child.systemInstruction).toContain('niñas y niños de 5 a 8 años');
    expect(teen.systemInstruction).toContain('adolescentes de 9 a 14 años');
    expect(adult.systemInstruction).toContain('personas adultas');
  });

  it('injects protagonist, scenery and mission verbatim and requires them in page content', () => {
    const result = builder.build(BASE_COMMAND);

    expect(result.prompt).toContain('Un dragón curioso');
    expect(result.prompt).toContain('Un bosque mágico');
    expect(result.prompt).toContain('Encontrar la estrella perdida');
    expect(result.prompt).toContain('contenido de las páginas');
  });

  it('requires the selected style in every imagePrompt only when images are enabled', () => {
    const withoutImages = builder.build(BASE_COMMAND, {
      imagesEnabled: false,
    });
    const withImages = builder.build(BASE_COMMAND, { imagesEnabled: true });

    expect(withoutImages.prompt).toContain('Acuarela');
    expect(withoutImages.prompt).not.toContain('cada imagePrompt');
    expect(withImages.prompt).toContain('Acuarela');
    expect(withImages.prompt).toContain('imagePrompt');
    expect(withImages.prompt).toContain('estilo visual elegido');
  });

  it('includes a non-blank custom structure verbatim and omits blank ones', () => {
    const withStructure = builder.build({
      ...BASE_COMMAND,
      customStructure: '  Comenzar en la luna  ',
    });
    const blankStructure = builder.build({
      ...BASE_COMMAND,
      customStructure: '   ',
    });

    expect(withStructure.prompt).toContain('  Comenzar en la luna  ');
    expect(blankStructure.prompt).not.toContain('Estructura adicional');
    expect(blankStructure.prompt).toContain('arco completo');
  });

  it('includes the dedication with optional reason and position', () => {
    const withReason = builder.build({
      ...BASE_COMMAND,
      dedication: { to: 'Abuela', reason: 'su cumpleaños', position: 'start' },
    });
    const withoutReason = builder.build({
      ...BASE_COMMAND,
      dedication: { to: 'Abuela', reason: '', position: 'end' },
    });

    expect(withReason.prompt).toContain('dedicada a "Abuela"');
    expect(withReason.prompt).toContain('su cumpleaños');
    expect(withReason.prompt).toContain('al comienzo');
    expect(withoutReason.prompt).toContain('dedicada a "Abuela"');
    expect(withoutReason.prompt).not.toContain('porque ""');
    expect(withoutReason.prompt).toContain('al final');
  });

  it('asks for JSON-only output', () => {
    const result = builder.build(BASE_COMMAND);

    expect(result.systemInstruction).toContain('JSON válido');
    expect(result.prompt).toContain('Formato de respuesta (JSON');
  });

  it('uses book/v3 only when a photo protagonist is requested and injects traits (SPEC-040)', () => {
    const traits = {
      hairColor: 'marrón',
      hairStyle: 'corto',
      assistiveDevices: ['wheelchair'],
      distinguishingFeatures: 'cicatriz en la ceja',
    };
    const result = builder.build(
      { ...BASE_COMMAND, protagonistPhotoId: '223e4567-e89b-42d3-a456-426614174000' },
      { imagesEnabled: true, protagonistTraits: traits },
    );

    expect(result.version).toBe(BOOK_V3_PROMPT_VERSION);
    expect(result.version).toBe('book/v3');
    expect(result.prompt).toContain('marrón');
    expect(result.prompt).toContain('corto');
    expect(result.prompt).toContain('wheelchair');
    expect(result.prompt).toContain('cicatriz en la ceja');
    expect(result.prompt).toContain('characterBible');
    expect(result.prompt).toContain('500');
    expect(result.prompt).toContain('MUST');
    expect(result.prompt).toMatch(/nunca fotorrealista|never photorealistic/i);
    expect(result.prompt).toContain('estilo visual elegido');
    expect(result.systemInstruction).toMatch(/nunca fotorrealista|never photorealistic/i);
    expect(result.prompt).toContain('Exactamente 5 páginas');

    const schema = result.responseJsonSchema as {
      properties?: Record<string, { maxLength?: number; minLength?: number }>;
      required?: string[];
    };
    expect(schema.properties?.characterBible).toMatchObject({
      type: 'string',
      maxLength: 500,
      minLength: 1,
    });
    expect(schema.required).toContain('characterBible');
  });

  it('selects book/v3 from protagonistPhotoId alone and keeps v2 otherwise', () => {
    const withPhoto = builder.build({
      ...BASE_COMMAND,
      protagonistPhotoId: '223e4567-e89b-42d3-a456-426614174000',
    });
    const textOnly = builder.build(BASE_COMMAND);

    expect(withPhoto.version).toBe('book/v3');
    expect(withPhoto.prompt).toContain('characterBible');
    expect(textOnly.version).toBe('book/v2');
    expect(textOnly.prompt).not.toContain('characterBible');
  });

  it('uses the book/v2 craft guidance and mandatory consistent image prompts', () => {
    const result = builder.build(BASE_COMMAND);

    expect(result.version).toBe('book/v2');
    expect(result.prompt).toContain('arco completo');
    expect(result.prompt).toContain('biblia de personaje');
    expect(result.prompt).toContain('imagePrompt" OBLIGATORIO');
    expect(result.prompt).toContain('dirección de arte');
    expect(result.systemInstruction).toContain('director de arte');
    expect(
      (
        result.responseJsonSchema as {
          properties?: {
            pages?: { items?: { required?: string[] } };
          };
        }
      ).properties?.pages?.items?.required,
    ).toContain('imagePrompt');
  });
});
