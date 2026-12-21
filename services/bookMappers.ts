import type { Story } from '../types/database';
import type { StoryPage } from '../types';
import { normalizeStoryPages, storyCoverImage } from '../utils/bookPages';
import type {
  BookDetailPayload,
  BookSummaryPayload,
  GeneratedBookPayload,
} from './bookTypes';

export interface StoryBookMeta {
  protagonist: string;
  scenery: string;
  mission: string;
  style: string;
  studentId: string;
  createdAt?: string;
}

export function bookToStory(
  book: GeneratedBookPayload,
  meta: StoryBookMeta,
): Story {
  const pages: StoryPage[] = normalizeStoryPages(book.pages);

  return {
    id: book.id ?? 'generated',
    title: book.title,
    content: pages.map((page) => page.content).join('\n\n'),
    protagonist: meta.protagonist,
    scenery: meta.scenery,
    mission: meta.mission,
    style: meta.style,
    image_url: storyCoverImage(pages),
    student_id: meta.studentId,
    type: 'story',
    created_at: meta.createdAt ?? new Date().toISOString(),
    is_favorite: false,
    dedication_to: book.dedication ?? null,
    dedication_reason: null,
    dedication_position: null,
    pages,
  };
}

export function formatDedication(book: BookDetailPayload): string | null {
  if (book.dedicationTo) {
    return book.dedicationReason
      ? `Para ${book.dedicationTo}: ${book.dedicationReason}`
      : `Para ${book.dedicationTo}`;
  }

  return book.dedication ?? null;
}

export function bookDetailToStory(
  book: BookDetailPayload,
  studentId: string,
): Story {
  const story = bookToStory(book, {
    protagonist: book.protagonist,
    scenery: book.scenery,
    mission: book.mission,
    style: book.style,
    studentId,
    createdAt: book.createdAt,
  });

  return {
    ...story,
    is_favorite: book.isFavorite ?? false,
    dedication_to: formatDedication(book),
    dedication_reason: book.dedicationReason ?? null,
    dedication_position: book.dedicationPosition ?? null,
  };
}

export function bookSummaryToStory(
  summary: BookSummaryPayload,
  studentId: string,
): Story {
  return {
    id: summary.id,
    title: summary.title,
    content: '',
    protagonist: '',
    scenery: '',
    mission: '',
    style: '',
    image_url: null,
    student_id: studentId,
    type: 'story',
    created_at: summary.createdAt,
    is_favorite: summary.isFavorite ?? false,
    dedication_to: null,
    dedication_reason: null,
    dedication_position: null,
    pages: [],
  };
}
