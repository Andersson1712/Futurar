import { AiProviderError } from '../ai.errors';
import type { Audience, StorySize } from '../domain/book-generation.types';
import {
  BOOK_LIMITS,
  BookOutputValidator,
  type BookValidationContext,
} from './book-output.validator';

const PAGE_COUNTS: Record<StorySize, number> = {
  small: 5,
  medium: 10,
  large: 15,
};

function buildPage(pageNumber: number, overrides: Record<string, unknown> = {}) {
  return {
    pageNumber,
    content: `Un dragón curioso cruza un bosque mágico para encontrar la estrella perdida, página ${pageNumber}.`,
    imagePrompt: `A curious dragon in a magic forest, page ${pageNumber}`,
    ...overrides,
  };
}

function buildPayload(overrides: Record<string, unknown> = {}, count = 5) {
  return {
    title: 'La aventura del dragón',
    pages: Array.from({ length: count }, (_, index) =>
      buildPage(index + 1),
    ),
    ...overrides,
  };
}

const CONTEXT: BookValidationContext = {
  storySize: 'small',
  audience: 'child',
  style: 'Acuarela',
  protagonist: 'Un dragón curioso',
  scenery: 'Un bosque mágico',
  mission: 'Encontrar la estrella perdida',
  imagesEnabled: false,
};

function context(overrides: Partial<BookValidationContext> = {}) {
  return { ...CONTEXT, ...overrides };
}

function codeOf(run: () => unknown): string | undefined {
  try {
    run();
    return undefined;
  } catch (error) {
    return error instanceof AiProviderError ? error.code : undefined;
  }
}

describe('BookOutputValidator', () => {
  const validator = new BookOutputValidator();

  it('accepts valid 5/10/15 page books for each resolved story size', () => {
    for (const storySize of ['small', 'medium', 'large'] as const) {
      const count = PAGE_COUNTS[storySize];
      const book = validator.validate(
        buildPayload({}, count),
        context({ storySize }),
      );

      expect(book.totalPages).toBe(count);
      expect(book.pages.map((page) => page.pageNumber)).toEqual(
        Array.from({ length: count }, (_, index) => index + 1),
      );
    }
  });

  it('requires a non-empty characterBible up to 500 chars for book/v3 (SPEC-040)', () => {
    const valid = buildPayload({ characterBible: 'Niño de pelo marrón con remera azul.' });

    const book = validator.validate(valid, context({ characterBibleRequired: true, promptVersion: 'book/v3' }));
    expect(book.characterBible).toBe('Niño de pelo marrón con remera azul.');

    for (const payload of [
      buildPayload(),
      buildPayload({ characterBible: '   ' }),
      buildPayload({ characterBible: 'x'.repeat(501) }),
    ]) {
      expect(
        codeOf(() =>
          validator.validate(payload, context({ characterBibleRequired: true, promptVersion: 'book/v3' })),
        ),
      ).toBe('INVALID_OUTPUT');
    }

    expect(
      validator.validate(buildPayload({ characterBible: 'x'.repeat(500) }), context({ characterBibleRequired: true }))
        .characterBible,
    ).toHaveLength(500);
  });

  it('keeps the style rule and page count intact for book/v3 payloads', () => {
    const valid = buildPayload({ characterBible: 'Biblia del personaje' });
    const withoutStyle = {
      ...valid,
      pages: valid.pages.map((page) => ({
        ...page,
        imagePrompt: 'A child in a forest without the selected style',
      })),
    };
    const ctx = context({
      characterBibleRequired: true,
      promptVersion: 'book/v3',
      imagesEnabled: true,
    });

    expect(codeOf(() => validator.validate(withoutStyle, ctx))).toBe('INVALID_OUTPUT');
    expect(
      validator.validate(
        {
          ...valid,
          pages: valid.pages.map((page, index) => ({
            ...page,
            imagePrompt: `Acuarela stylized children's-book illustration, page ${index + 1}`,
          })),
        },
        ctx,
      ).totalPages,
    ).toBe(5);
  });

  it('keeps an optional non-empty dedication', () => {
    const book = validator.validate(
      buildPayload({ dedication: 'Para mi abuela' }),
      context(),
    );

    expect(book.dedication).toBe('Para mi abuela');
  });

  it('enforces the 200-character dedication limit (S6)', () => {
    const max = validator.validate(
      buildPayload({ dedication: 'x'.repeat(200) }),
      context(),
    );
    expect(max.dedication).toHaveLength(200);

    expect(
      codeOf(() =>
        validator.validate(buildPayload({ dedication: 'x'.repeat(201) }), context()),
      ),
    ).toBe('INVALID_OUTPUT');
  });

  it('rejects wrong page counts, missing/duplicate/out-of-order numbers and empty pages', () => {
    const wrongCount = buildPayload({}, 4);
    const duplicate = buildPayload();
    duplicate.pages[2].pageNumber = 2;
    const gap = buildPayload();
    gap.pages[2].pageNumber = 7;
    const whitespaceContent = buildPayload();
    whitespaceContent.pages[1].content = '   ';
    const whitespaceTitle = buildPayload({ title: '   ' });
    const whitespaceDedication = buildPayload({ dedication: '   ' });

    for (const payload of [
      wrongCount,
      duplicate,
      gap,
      whitespaceContent,
      whitespaceTitle,
      whitespaceDedication,
      buildPayload({}, 16),
      buildPayload({ pages: [] }),
    ]) {
      expect(codeOf(() => validator.validate(payload, context()))).toBe(
        'INVALID_OUTPUT',
      );
    }
  });

  it('ignores extra fields such as totalPages from the model', () => {
    const book = validator.validate(
      buildPayload({ totalPages: 99, extra: 'x' }),
      context(),
    );

    expect(book.totalPages).toBe(5);
  });

  it('requires protagonist, scenery and mission inside the page content', () => {
    const valid = validator.validate(buildPayload(), context()).pages;
    const concatenated = valid.map((page) => page.content).join(' ');

    expect(concatenated.toLowerCase()).toContain('dragón curioso');
    expect(concatenated.toLowerCase()).toContain('bosque mágico');
    expect(concatenated.toLowerCase()).toContain('estrella perdida');

    for (const missing of [
      { protagonist: 'Un dragón curioso' },
      { scenery: 'Un bosque mágico' },
      { mission: 'Encontrar la estrella perdida' },
    ]) {
      const base = buildPayload();
      const variants = [
        context({
          ...missing,
          style: 'Acuarela',
        }),
      ];
      const payload = {
        ...base,
        pages: base.pages.map((page) => ({
          ...page,
          content: `Escena simple de la página ${page.pageNumber}.`,
        })),
      };

      for (const ctx of variants) {
        expect(codeOf(() => validator.validate(payload, ctx))).toBe(
          'INVALID_OUTPUT',
        );
      }
    }
  });

  it('matches normalized protagonist/scenery/mission with accents, case and spacing', () => {
    const payload = buildPayload();
    payload.pages[0].content =
      'UN   DRAGON   CURIOSO cruza un BOSQUE MAGICO y busca la estrella perdida.';

    expect(
      validator.validate(payload, context()).totalPages,
    ).toBe(5);
  });

  it('requires a non-empty image prompt for every page', () => {
    const missing = buildPayload();
    delete (missing.pages[1] as { imagePrompt?: string }).imagePrompt;
    const blank = buildPayload();
    blank.pages[1].imagePrompt = '   ';
    const tooLong = buildPayload();
    tooLong.pages[1].imagePrompt = 'x'.repeat(
      BOOK_LIMITS.maxImagePromptChars + 1,
    );

    for (const payload of [missing, blank, tooLong]) {
      expect(codeOf(() => validator.validate(payload, context()))).toBe(
        'INVALID_OUTPUT',
      );
    }
  });

  it('enforces the selected style inside every imagePrompt only when images are enabled', () => {
    const payload = buildPayload();
    const missingStyle = {
      ...payload,
      pages: payload.pages.map((page) => ({
        ...page,
        imagePrompt: 'A dragon in a forest without the chosen art style',
      })),
    };

    expect(
      validator.validate(missingStyle, context({ imagesEnabled: false }))
        .totalPages,
    ).toBe(5);
    expect(
      codeOf(() =>
        validator.validate(missingStyle, context({ imagesEnabled: true })),
      ),
    ).toBe('INVALID_OUTPUT');

    const withStyle = {
      ...payload,
      pages: payload.pages.map((page) => ({
        ...page,
        imagePrompt: `Watercolor painting in Acuarela style, page ${page.pageNumber}`,
      })),
    };
    expect(
      validator.validate(withStyle, context({ imagesEnabled: true }))
        .totalPages,
    ).toBe(5);
  });

  it('blocks child content with banned terms and allows adult framing', () => {
    const payload = buildPayload();
    payload.pages[0].content =
      'Un dragón curioso cruza un bosque mágico y ve mucha sangre; busca la estrella perdida.';

    expect(codeOf(() => validator.validate(payload, context()))).toBe(
      'CONTENT_BLOCKED',
    );
    expect(
      validator.validate(payload, context({ audience: 'adult' })).totalPages,
    ).toBe(5);
  });

  it('rejects horror and adult themes for child/teen but keeps adult content rules', () => {
    const horror = buildPayload();
    horror.pages[0].content =
      'Un dragón curioso cruza un bosque mágico lleno de terror y busca la estrella perdida.';
    const explicit = buildPayload();
    explicit.pages[0].content =
      'Un dragón curioso cruza un bosque mágico con sexo explícito y busca la estrella perdida.';
    const prohibited = buildPayload();
    prohibited.pages[0].content =
      'Un dragón curioso cruza un bosque mágico con pornografia y busca la estrella perdida.';

    expect(codeOf(() => validator.validate(horror, context()))).toBe(
      'CONTENT_BLOCKED',
    );
    expect(
      validator.validate(horror, context({ audience: 'teen' })).totalPages,
    ).toBe(5);
    expect(
      codeOf(() =>
        validator.validate(explicit, context({ audience: 'teen' })),
      ),
    ).toBe('CONTENT_BLOCKED');
    expect(
      validator.validate(explicit, context({ audience: 'adult' })).totalPages,
    ).toBe(5);
    for (const audience of ['child', 'teen', 'adult'] as Audience[]) {
      expect(
        codeOf(() =>
          validator.validate(prohibited, context({ audience })),
        ),
      ).toBe('CONTENT_BLOCKED');
    }
  });

  it('does not match banned terms inside larger words', () => {
    const payload = buildPayload();
    payload.pages[0].content =
      'Un dragón curioso con armadura brillante cruza un bosque mágico y busca la estrella perdida.';

    expect(validator.validate(payload, context()).totalPages).toBe(5);
  });

  it('validates all user input fields per audience with CONTENT_BLOCKED', () => {
    const input = {
      protagonist: 'Un dragón',
      scenery: 'Un bosque',
      mission: 'Encontrar la estrella',
      style: 'Acuarela',
    };

    expect(codeOf(() => validator.assertInputAllowed(input, 'child'))).toBe(
      undefined,
    );
    expect(
      codeOf(() =>
        validator.assertInputAllowed(
          { ...input, mission: 'Quiere matar al ogro' },
          'child',
        ),
      ),
    ).toBe('CONTENT_BLOCKED');
    expect(
      validator.assertInputAllowed(
        { ...input, mission: 'Quiere matar al ogro' },
        'adult',
      ),
    ).toBeUndefined();
    expect(
      codeOf(() =>
        validator.assertInputAllowed({ ...input, style: 'Horror' }, 'child'),
      ),
    ).toBe('CONTENT_BLOCKED');
    expect(
      codeOf(() =>
        validator.assertInputAllowed(
          { ...input, dedication: { to: 'Ana', reason: 'por su sangre' } },
          'child',
        ),
      ),
    ).toBe('CONTENT_BLOCKED');
    expect(
      codeOf(() =>
        validator.assertInputAllowed(
          { ...input, customStructure: 'Una guerra sangrienta' },
          'child',
        ),
      ),
    ).toBe('CONTENT_BLOCKED');
    expect(
      validator.assertInputAllowed(
        { ...input, dedication: { to: 'Ana', reason: 'por su sangre' } },
        'adult',
      ),
    ).toBeUndefined();
  });
});
