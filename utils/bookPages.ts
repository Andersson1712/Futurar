import type { StoryPage } from '../types';

export const MAX_STORY_PAGES = 15;
const TARGET_PAGE_CHARS = 700;

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** Bounded, deterministic normalization of backend/legacy story pages. */
export function normalizeStoryPages(
  pages: readonly StoryPage[] | undefined | null,
): StoryPage[] {
  if (!Array.isArray(pages)) return [];

  return pages
    .filter((page): page is StoryPage => Boolean(page && typeof page === 'object'))
    .map((page, index) => ({
      pageNumber:
        Number.isInteger(page.pageNumber) && page.pageNumber > 0
          ? page.pageNumber
          : index + 1,
      content: typeof page.content === 'string' ? page.content.trim() : '',
      imagePrompt: asNonEmptyString(page.imagePrompt),
      imageUrl: asNonEmptyString(page.imageUrl),
    }))
    .filter((page) => page.content.length > 0)
    .sort((a, b) => a.pageNumber - b.pageNumber)
    .slice(0, MAX_STORY_PAGES)
    .map((page, index) => ({ ...page, pageNumber: index + 1 }));
}

function stripMarkdown(text: string): string {
  return text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/#{1,6}\s?(.*?)\n/g, '$1\n')
    .replace(/\[(.*?)\]\(.*?\)/g, '$1')
    .replace(/`/g, '')
    .trim();
}

const CHAPTER_MARKER_SOURCE =
  'CAP[IÍ]TULO[ \\t]+\\d+[ \\t]*[:.-]?[ \\t]*[^\\n]*';

function splitByChapterMarkers(content: string): string[] {
  const marker = new RegExp(CHAPTER_MARKER_SOURCE, 'i');
  if (!marker.test(content)) return [];

  return content
    .split(new RegExp(CHAPTER_MARKER_SOURCE, 'gi'))
    .map((section) => section.trim())
    .filter((section) => section.length > 20);
}

function splitByParagraphs(content: string): string[] {
  const paragraphs = content
    .split(/\n\s*\n+/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);

  if (paragraphs.length <= 1) return paragraphs;

  const chunks: string[] = [];
  let current = '';

  for (const paragraph of paragraphs) {
    const next = current ? `${current}\n\n${paragraph}` : paragraph;
    if (current && next.length > TARGET_PAGE_CHARS) {
      chunks.push(current);
      current = paragraph;
    } else {
      current = next;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

/**
 * SPEC-037: prefer structured backend pages; fall back deterministically for
 * legacy content (chapter markers first, then paragraph chunks).
 */
export function parseStoryPages(
  content: string,
  pages?: readonly StoryPage[] | null,
): StoryPage[] {
  const structured = normalizeStoryPages(pages);
  if (structured.length > 0) return structured;

  const clean = stripMarkdown(content ?? '');
  if (!clean) return [];

  const chapters = splitByChapterMarkers(clean);
  const chunks = chapters.length > 0 ? chapters : splitByParagraphs(clean);

  return chunks.slice(0, MAX_STORY_PAGES).map((chunk, index) => ({
    pageNumber: index + 1,
    content: chunk,
  }));
}

/** First available illustration for the cover, if any. */
export function storyCoverImage(
  pages: readonly StoryPage[] | undefined,
  fallbackUrl?: string | null,
): string | null {
  const pageImage = normalizeStoryPages(pages).find((page) => page.imageUrl);
  return pageImage?.imageUrl ?? fallbackUrl ?? null;
}
