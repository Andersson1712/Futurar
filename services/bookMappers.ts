import type { Story } from '../types/database';
import type { StoryPage } from '../types';
import { normalizeStoryPages, storyCoverImage } from '../utils/bookPages';
import type {
  Audience,
  BookDetailPayload,
  BookDedicationPayload,
  BookStoryConfigPayload,
  BookSummaryPayload,
  DedicationPosition,
  GeneratedBookPayload,
  StorySize,
} from './bookTypes';

export interface StoryBookMeta {
  protagonist: string;
  scenery: string;
  mission: string;
  style: string;
  studentId: string;
  storySize?: StorySize;
  audience?: Audience;
  customStructure?: string;
  createdAt?: string;
}

interface ResolvedDedication {
  text: string;
  to?: string;
  reason?: string;
  position: DedicationPosition;
}

function formatDedicationText(to: string, reason?: string): string {
  return reason ? `Para ${to}: ${reason}` : `Para ${to}`;
}

function isDedicationObject(
  value: unknown,
): value is BookDedicationPayload {
  return (
    typeof value === 'object' &&
    value !== null &&
    'to' in value &&
    typeof (value as { to?: unknown }).to === 'string'
  );
}

function resolveDedication(book: GeneratedBookPayload): ResolvedDedication | null {
  if (isDedicationObject(book.dedication) && book.dedication.to.trim()) {
    return {
      text: formatDedicationText(book.dedication.to, book.dedication.reason),
      to: book.dedication.to,
      reason: book.dedication.reason,
      position: book.dedication.position === 'end' ? 'end' : 'start',
    };
  }

  if (book.dedicationTo?.trim()) {
    return {
      text: formatDedicationText(book.dedicationTo, book.dedicationReason),
      to: book.dedicationTo,
      reason: book.dedicationReason,
      position: book.dedicationPosition === 'end' ? 'end' : 'start',
    };
  }

  if (typeof book.dedication === 'string' && book.dedication.trim()) {
    return {
      text: book.dedication,
      position: book.dedicationPosition === 'end' ? 'end' : 'start',
    };
  }

  return null;
}

function resolveStoryConfig(
  book: GeneratedBookPayload,
  meta: StoryBookMeta,
): BookStoryConfigPayload & {
  protagonist: string;
  scenery: string;
  mission: string;
  style: string;
  storySize: StorySize;
  audience: Audience;
} {
  const config: BookStoryConfigPayload = {
    ...(book.config ?? {}),
    ...(book.storyConfig ?? {}),
  };

  return {
    protagonist: config.protagonist ?? book.protagonist ?? meta.protagonist,
    scenery: config.scenery ?? book.scenery ?? meta.scenery,
    mission: config.mission ?? book.mission ?? meta.mission,
    style: config.style ?? book.style ?? meta.style,
    storySize:
      config.storySize ??
      book.storySize ??
      meta.storySize ??
      'medium',
    audience: config.audience ?? book.audience ?? meta.audience ?? 'child',
    customStructure:
      config.customStructure ?? book.customStructure ?? meta.customStructure,
  };
}

export function bookToStory(
  book: GeneratedBookPayload,
  meta: StoryBookMeta,
): Story {
  const pages: StoryPage[] = normalizeStoryPages(book.pages);
  const resolved = resolveStoryConfig(book, meta);
  const dedication = resolveDedication(book);

  return {
    id: book.id ?? 'generated',
    title: book.title,
    content: pages.map((page) => page.content).join('\n\n'),
    protagonist: resolved.protagonist,
    scenery: resolved.scenery,
    mission: resolved.mission,
    style: resolved.style,
    image_url: storyCoverImage(pages),
    student_id: meta.studentId,
    type: 'story',
    created_at: meta.createdAt ?? new Date().toISOString(),
    is_favorite: false,
    dedication_to: dedication?.text ?? null,
    dedication_reason: dedication?.reason ?? null,
    dedication_position: dedication?.position ?? null,
    storySize: resolved.storySize,
    audience: resolved.audience,
    customStructure: resolved.customStructure,
    pages,
  };
}

export function formatDedication(book: BookDetailPayload): string | null {
  const dedication = resolveDedication(book);
  return dedication?.text ?? null;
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
