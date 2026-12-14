import { apiFetch } from './backendApi';
import { createIdempotencyKey } from './bookGeneration';
import type { Story } from '../types/database';

export const PRESENTATION_PURPOSES = [
  'school',
  'birthday',
  'project',
  'other',
] as const;

export type PresentationPurpose = (typeof PRESENTATION_PURPOSES)[number];
export type PresentationAudience = 'child' | 'teen' | 'adult';

export const PRESENTATION_SLIDE_COUNTS = [3, 5, 8] as const;
export type PresentationSlideCount = (typeof PRESENTATION_SLIDE_COUNTS)[number];

export const PRESENTATION_TOPIC_MIN_LENGTH = 3;
export const PRESENTATION_TOPIC_MAX_LENGTH = 140;
export const PRESENTATION_STYLE_MAX_LENGTH = 80;

export interface PresentationGenerationInput {
  purpose: PresentationPurpose;
  topic: string;
  style: string;
  audience?: PresentationAudience;
  slideCount?: PresentationSlideCount;
  profileId?: string;
}

export interface PresentationSlidePayload {
  slideNumber: number;
  title: string;
  bullets: string[];
}

export interface PresentationSummaryPayload {
  id: string;
  title: string;
  purpose: string;
  slideCount: number;
  isFavorite: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PresentationDetailPayload {
  id: string;
  title: string;
  purpose: string;
  topic: string;
  audience?: string;
  slideCount: number;
  style: string;
  isFavorite: boolean;
  content: {
    title: string;
    slides: PresentationSlidePayload[];
  };
  version: number;
  createdAt: string;
  updatedAt: string;
}

export async function listStudentPresentations(
  profileId: string,
  init: RequestInit = {},
): Promise<PresentationSummaryPayload[]> {
  return apiFetch<PresentationSummaryPayload[]>(
    `/api/v1/presentations?profileId=${encodeURIComponent(profileId)}`,
    init,
  );
}

export async function getStudentPresentation(
  presentationId: string,
  init: RequestInit = {},
): Promise<PresentationDetailPayload> {
  return apiFetch<PresentationDetailPayload>(
    `/api/v1/presentations/${encodeURIComponent(presentationId)}`,
    init,
  );
}

export async function requestPresentationGeneration(
  input: PresentationGenerationInput,
  init: RequestInit = {},
): Promise<{ jobId: string; status: string }> {
  return apiFetch('/api/v1/ai/presentations/generate', {
    ...init,
    method: 'POST',
    headers: {
      'Idempotency-Key': createIdempotencyKey(),
      ...(init.headers ?? {}),
    },
    body: JSON.stringify(input),
  });
}

/**
 * SPEC-029B: the deck is read slide by slide by the reader, so the library
 * entry only needs a flattened text preview of its content.
 */
export function presentationSlidesToText(
  slides: PresentationSlidePayload[],
): string {
  return slides
    .map((slide) => [slide.title, ...slide.bullets].join('\n'))
    .join('\n\n');
}

export function presentationSummaryToStory(
  summary: PresentationSummaryPayload,
  studentId: string,
): Story {
  return {
    id: summary.id,
    title: summary.title,
    content: '',
    protagonist: summary.purpose,
    scenery: '',
    mission: '',
    style: '',
    image_url: null,
    student_id: studentId,
    type: 'presentation',
    created_at: summary.createdAt,
    is_favorite: summary.isFavorite,
    dedication_to: null,
    dedication_reason: null,
    dedication_position: null,
  };
}

export function presentationDetailToStory(
  presentation: PresentationDetailPayload,
  studentId: string,
): Story {
  return {
    ...presentationSummaryToStory(
      {
        id: presentation.id,
        title: presentation.title,
        purpose: presentation.purpose,
        slideCount: presentation.slideCount,
        isFavorite: presentation.isFavorite,
        version: presentation.version,
        createdAt: presentation.createdAt,
        updatedAt: presentation.updatedAt,
      },
      studentId,
    ),
    content: presentationSlidesToText(presentation.content.slides),
    style: presentation.style,
  };
}
