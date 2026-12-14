export const PRESENTATION_PURPOSES = [
  'school',
  'birthday',
  'project',
  'other',
] as const;
export type PresentationPurpose = (typeof PRESENTATION_PURPOSES)[number];

export const PRESENTATION_AUDIENCES = ['child', 'teen', 'adult'] as const;
export type PresentationAudience = (typeof PRESENTATION_AUDIENCES)[number];

/**
 * SPEC-029B: the slide count is a closed set (3/5/8) so the scan flow and the
 * cognitive load stay predictable. A free slider was explicitly rejected.
 */
export const PRESENTATION_SLIDE_COUNTS = [3, 5, 8] as const;
export type PresentationSlideCount =
  (typeof PRESENTATION_SLIDE_COUNTS)[number];

export const PRESENTATION_DEFAULT_SLIDE_COUNT: PresentationSlideCount = 5;
export const PRESENTATION_DEFAULT_AUDIENCE: PresentationAudience = 'child';

export const PRESENTATION_TOPIC_MIN_LENGTH = 3;
export const PRESENTATION_TOPIC_MAX_LENGTH = 140;
export const PRESENTATION_STYLE_MIN_LENGTH = 1;
export const PRESENTATION_STYLE_MAX_LENGTH = 80;

export const PRESENTATION_LIMITS = {
  maxTitleChars: 80,
  maxSlideTitleChars: 60,
  maxBulletsPerSlide: 5,
  minBulletsPerSlide: 1,
  maxBulletChars: 120,
} as const;

export interface GeneratedPresentationSlide {
  slideNumber: number;
  title: string;
  bullets: string[];
}

export interface GeneratedPresentation {
  title: string;
  slides: GeneratedPresentationSlide[];
}

/**
 * Reads a boolean env flag tolerantly: validated boot config carries real
 * booleans, while test/app harnesses that assign `process.env` after the
 * ConfigModule import-time snapshot are seen as raw `'true'` strings
 * through the ConfigService `process.env` fallback.
 */
export function isPresentationFlagEnabled(value: unknown): boolean {
  return value === true || value === 'true' || value === '1';
}
