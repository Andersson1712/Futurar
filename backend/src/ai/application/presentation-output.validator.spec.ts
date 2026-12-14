import { AiProviderError } from '../ai.errors';
import { PresentationOutputParser } from './presentation-output.parser';
import { PresentationOutputValidator } from './presentation-output.validator';

const parser = new PresentationOutputParser();
const validator = new PresentationOutputValidator();

function slide(slideNumber: number, title = `Slide ${slideNumber}`) {
  return { slideNumber, title, bullets: ['Una idea clara'] };
}

function deck(slideCount: number, title = 'Volcanes') {
  return {
    title,
    slides: Array.from({ length: slideCount }, (_, index) => slide(index + 1)),
  };
}

function expectCode(action: () => unknown, code: string): void {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(AiProviderError);
    expect((error as AiProviderError).code).toBe(code);
    return;
  }

  throw new Error(`Expected ${code} to be thrown`);
}

describe('PresentationOutputParser', () => {
  it('parses plain JSON', () => {
    expect(parser.parse('{"title":"A","slides":[]}')).toEqual({
      title: 'A',
      slides: [],
    });
  });

  it('accepts a fenced json block', () => {
    const text = '```json\n{"title":"A","slides":[]}\n```';

    expect(parser.parse(text)).toEqual({ title: 'A', slides: [] });
  });

  it('rejects text without JSON', () => {
    expectCode(() => parser.parse('sin json'), 'INVALID_OUTPUT');
  });

  it('rejects malformed JSON', () => {
    expectCode(() => parser.parse('{"title":'), 'INVALID_OUTPUT');
  });
});

describe('PresentationOutputValidator', () => {
  it('accepts exactly slideCount consecutive slides', () => {
    const result = validator.validate(deck(5), 'child', 5);

    expect(result.slides).toHaveLength(5);
    expect(result.slides[0].slideNumber).toBe(1);
  });

  it('rejects fewer slides than requested', () => {
    expectCode(() => validator.validate(deck(4), 'child', 5), 'INVALID_OUTPUT');
  });

  it('rejects more slides than requested', () => {
    expectCode(() => validator.validate(deck(8), 'child', 5), 'INVALID_OUTPUT');
  });

  it('rejects non-consecutive slide numbers', () => {
    const payload = deck(3);
    payload.slides[1].slideNumber = 4;

    expectCode(() => validator.validate(payload, 'child', 3), 'INVALID_OUTPUT');
  });

  it('rejects more than five bullets on a slide', () => {
    const payload = deck(3);
    payload.slides[0].bullets = ['a', 'b', 'c', 'd', 'e', 'f'];

    expectCode(() => validator.validate(payload, 'child', 3), 'INVALID_OUTPUT');
  });

  it('rejects a slide without bullets', () => {
    const payload = deck(3);
    payload.slides[0].bullets = [];

    expectCode(() => validator.validate(payload, 'child', 3), 'INVALID_OUTPUT');
  });

  it('rejects an over-long slide title', () => {
    const payload = deck(3);
    payload.slides[0].title = 'x'.repeat(61);

    expectCode(() => validator.validate(payload, 'child', 3), 'INVALID_OUTPUT');
  });

  it('rejects extra properties on a slide', () => {
    const payload = { ...deck(3) };
    payload.slides = payload.slides.map((item) => ({
      ...item,
      imageUrl: 'https://example.test/x.png',
    }));

    expectCode(() => validator.validate(payload, 'child', 3), 'INVALID_OUTPUT');
  });

  it('blocks content for the selected audience', () => {
    const payload = deck(3, 'La muerte y los volcanes');

    expectCode(
      () => validator.validate(payload, 'child', 3),
      'CONTENT_BLOCKED',
    );
  });

  it('allows the same word for an adult audience', () => {
    const payload = deck(3, 'La muerte y los volcanes');

    expect(() => validator.validate(payload, 'adult', 3)).not.toThrow();
  });

  it('only blocks whole words', () => {
    const payload = deck(3, 'Armadura de caballero');

    expect(() => validator.validate(payload, 'child', 3)).not.toThrow();
  });

  it('blocks a blocked term in the input brief', () => {
    expectCode(
      () =>
        validator.assertInputAllowed(
          { topic: 'guerra', style: 'Simple' },
          'child',
        ),
      'CONTENT_BLOCKED',
    );
  });
});
