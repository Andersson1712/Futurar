import { describe, expect, it } from 'vitest';
import { normalizeStoryPages, parseStoryPages, storyCoverImage } from './bookPages';

describe('bookPages (SPEC-037)', () => {
  it('prefers structured backend pages and normalizes order/numbers', () => {
    const pages = parseStoryPages('texto ignorado', [
      { pageNumber: 2, content: 'Segunda', imageUrl: 'https://img/2.png' },
      { pageNumber: 1, content: 'Primera', imagePrompt: 'scene one' },
    ]);

    expect(pages).toEqual([
      {
        pageNumber: 1,
        content: 'Primera',
        imagePrompt: 'scene one',
        imageUrl: undefined,
      },
      {
        pageNumber: 2,
        content: 'Segunda',
        imagePrompt: undefined,
        imageUrl: 'https://img/2.png',
      },
    ]);
  });

  it('falls back to chapter markers and then paragraph chunks', () => {
    const chapters = parseStoryPages(
      'CAPÍTULO 1\nHabía una vez un dragón muy curioso que vivía lejos.\n\nCAPÍTULO 2\nY volvió feliz a su bosque querido.',
    );
    expect(chapters).toHaveLength(2);
    expect(chapters[1].content).toContain('volvió feliz');

    const paragraphs = parseStoryPages(
      `${'a'.repeat(500)}\n\n${'b'.repeat(500)}\n\n${'c'.repeat(100)}`,
    );
    expect(paragraphs.length).toBeGreaterThan(1);
    expect(paragraphs.map((page) => page.pageNumber)).toEqual(
      paragraphs.map((_, index) => index + 1),
    );
  });

  it('bounds the page count and drops empty pages', () => {
    const many = Array.from({ length: 25 }, (_, index) => ({
      pageNumber: index + 1,
      content: `Página ${index + 1}`,
    }));
    expect(normalizeStoryPages([...many, { pageNumber: 99, content: '  ' }])).toHaveLength(15);
  });

  it('picks the first page image for the cover', () => {
    expect(
      storyCoverImage(
        [
          { pageNumber: 1, content: 'a' },
          { pageNumber: 2, content: 'b', imageUrl: 'https://img/2.png' },
        ],
        'https://fallback.png',
      ),
    ).toBe('https://img/2.png');

    expect(storyCoverImage([], 'https://fallback.png')).toBe(
      'https://fallback.png',
    );
  });
});
