import type { Audience, StorySize } from '../ai/domain/book-generation.types';

export const BOOK_REPOSITORY = Symbol('BOOK_REPOSITORY');

export const DEDICATION_POSITIONS = ['start', 'end'] as const;
export type DedicationPosition = (typeof DEDICATION_POSITIONS)[number];

export interface BookDedication {
  to: string;
  reason?: string;
  position: DedicationPosition;
}

export interface StoredPage {
  pageNumber: number;
  content: string;
  imagePrompt?: string;
  imagePath?: string;
}

export interface BookProtagonistStoryMetadata {
  photoId: string;
  traits: Record<string, unknown>;
  sheetPath: string;
  characterBible: string;
  source: 'photo-sheet' | 'photo-traits';
}

export interface BookStoryConfig {
  // SPEC-040: string for the text-only flow, metadata object for a
  // personalized book; `protagonistName` keeps the human label in that case.
  protagonist: string | BookProtagonistStoryMetadata;
  protagonistName?: string;
  scenery: string;
  mission: string;
  style: string;
  storySize?: StorySize;
  audience?: Audience;
  customStructure?: string;
}

export function bookProtagonistName(
  config: BookStoryConfig | undefined,
): string {
  if (!config) return '';

  if (typeof config.protagonist === 'string') return config.protagonist;

  return config.protagonistName ?? '';
}

export interface BookSnapshot {
  title: string;
  dedication?: string;
  config?: BookStoryConfig;
  pages: StoredPage[];
}

export interface BookAudit {
  promptVersion: string;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  // SPEC-033/038: per-response provider cost in USD (text + images).
  // Explicit null for providers that report no cost (Gemini default path).
  costUsd?: number | null;
  imageCount: number;
  generationJobId?: string;
  createdBy: string;
}

export interface StoredBookVersion extends BookSnapshot {
  version: number;
  audit: BookAudit;
  createdAt: Date;
}

export interface StoredBookSummary {
  id: string;
  userId: string;
  profileId?: string;
  title: string;
  pageCount: number;
  currentVersion: number;
  isFavorite: boolean;
  deletedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredBook extends StoredBookSummary {
  version: StoredBookVersion;
  dedication?: BookDedication;
}

export interface SaveBookInput {
  userId: string;
  profileId?: string;
  snapshot: BookSnapshot;
  audit: BookAudit;
  dedication?: BookDedication;
}

export interface BookRepository {
  save(input: SaveBookInput): Promise<StoredBook>;
  findById(bookId: string, userId: string): Promise<StoredBook | undefined>;
  listByUser(userId: string, profileId?: string): Promise<StoredBookSummary[]>;
  softDelete(bookId: string, userId: string): Promise<boolean>;
  saveDedication(
    bookId: string,
    userId: string,
    dedication: BookDedication | null,
  ): Promise<StoredBook | undefined>;
  setFavorite(
    bookId: string,
    userId: string,
    isFavorite: boolean,
  ): Promise<StoredBookSummary | undefined>;
}
