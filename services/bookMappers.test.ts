import { describe, expect, it } from 'vitest';
import { bookDetailToStory, bookToStory } from './bookMappers';
import type { BookDetailPayload, GeneratedBookPayload } from './bookTypes';

const PAGES = Array.from({ length: 5 }, (_, index) => ({
  pageNumber: index + 1,
  content: `Página ${index + 1}`,
  imagePrompt: 'Acuarela de un bosque',
}));

const GENERATED: GeneratedBookPayload = {
  id: 'book-1',
  version: 1,
  title: 'La aventura del dragón',
  protagonist: 'Un dragón',
  scenery: 'Un bosque',
  mission: 'Una estrella',
  style: 'Óleo',
  storySize: 'small',
  audience: 'teen',
  customStructure: 'Empieza con un misterio.',
  dedication: {
    to: 'Ana',
    reason: 'su cumpleaños',
    position: 'end',
  },
  totalPages: 5,
  pages: PAGES,
};

describe('bookMappers (SPEC-038)', () => {
  it('maps resolved options, pages and structured dedication from the generated book', () => {
    const story = bookToStory(GENERATED, {
      protagonist: 'Fallback',
      scenery: 'Fallback',
      mission: 'Fallback',
      style: 'Fallback',
      studentId: 'student-1',
    });

    expect(story.pages).toHaveLength(5);
    expect(story.pages?.map((page) => page.pageNumber)).toEqual([1, 2, 3, 4, 5]);
    expect(story.protagonist).toBe('Un dragón');
    expect(story.style).toBe('Óleo');
    expect(story.storySize).toBe('small');
    expect(story.audience).toBe('teen');
    expect(story.customStructure).toBe('Empieza con un misterio.');
    expect(story.dedication_to).toBe('Para Ana: su cumpleaños');
    expect(story.dedication_reason).toBe('su cumpleaños');
    expect(story.dedication_position).toBe('end');
  });

  it('keeps legacy string dedication and detail fields working', () => {
    const legacy = bookToStory(
      {
        title: 'Cuento',
        dedication: 'Para Beto',
        totalPages: 1,
        pages: [{ pageNumber: 1, content: 'Había una vez.' }],
      },
      {
        protagonist: 'Un dragón',
        scenery: 'Un bosque',
        mission: 'Una estrella',
        style: 'Acuarela',
        studentId: 'student-1',
      },
    );

    expect(legacy.dedication_to).toBe('Para Beto');
    expect(legacy.dedication_position).toBe('start');

    const detail: BookDetailPayload = {
      ...GENERATED,
      protagonist: 'Un dragón',
      scenery: 'Un bosque',
      mission: 'Una estrella',
      style: 'Óleo',
      dedication: undefined,
      dedicationTo: 'Ana',
      dedicationReason: 'su cumpleaños',
      dedicationPosition: 'end',
      version: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const mapped = bookDetailToStory(detail, 'student-1');

    expect(mapped.dedication_to).toBe('Para Ana: su cumpleaños');
    expect(mapped.dedication_position).toBe('end');
    expect(mapped.storySize).toBe('small');
    expect(mapped.audience).toBe('teen');
  });
});
