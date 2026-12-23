import type { MessageKey } from './messages';

export type StorySize = 'small' | 'medium' | 'large';
export type Audience = 'child' | 'teen' | 'adult';
export type DedicationPosition = 'start' | 'end';

export interface StorySettings {
  storySize: StorySize;
  customStructure: string;
}

export interface BookPreferences {
  storySize: StorySize;
  audience: Audience;
  customStructure: string;
  dedicationTo: string;
  dedicationReason: string;
  dedicationPosition: DedicationPosition;
  storySizeFromProfile: boolean;
  audienceFromProfile: boolean;
  storySizeTouched: boolean;
  audienceTouched: boolean;
}

export interface BookRequestPreferences {
  storySize?: StorySize;
  audience?: Audience;
  customStructure?: string;
  dedication?: {
    to: string;
    reason?: string;
    position: DedicationPosition;
  };
}

export type ReadingSpeed = 'slow' | 'normal' | 'fast';

export const STORY_SIZES: readonly StorySize[] = ['small', 'medium', 'large'];
export const READING_SPEEDS: readonly ReadingSpeed[] = ['slow', 'normal', 'fast'];
export const READING_SPEED_RATE: Record<ReadingSpeed, number> = {
  slow: 0.75,
  normal: 1,
  fast: 1.3,
};
export const READING_SPEED_LABEL_KEYS: Record<ReadingSpeed, MessageKey> = {
  slow: 'editor.readingSpeedSlow',
  normal: 'editor.readingSpeedNormal',
  fast: 'editor.readingSpeedFast',
};
export const AUDIENCES: readonly Audience[] = ['child', 'teen', 'adult'];

export const STORY_SIZE_PAGES: Record<StorySize, number> = {
  small: 5,
  medium: 10,
  large: 15,
};

export const STORY_SIZE_LABEL_KEYS: Record<StorySize, MessageKey> = {
  small: 'wizard.storySizeSmall',
  medium: 'wizard.storySizeMedium',
  large: 'wizard.storySizeLarge',
};

export const AUDIENCE_LABEL_KEYS: Record<Audience, MessageKey> = {
  child: 'wizard.audienceChild',
  teen: 'wizard.audienceTeen',
  adult: 'wizard.audienceAdult',
};

export const STORY_SETTINGS_STORAGE_KEY = 'futurar_story_config';

export const DEFAULT_STORY_SETTINGS: StorySettings = {
  storySize: 'medium',
  customStructure: '',
};

export function normalizeStorySize(value: unknown): StorySize | undefined {
  return value === 'small' || value === 'medium' || value === 'large'
    ? value
    : undefined;
}

export function normalizeReadingSpeed(value: unknown): ReadingSpeed {
  return value === 'slow' || value === 'normal' || value === 'fast'
    ? value
    : 'normal';
}

export function normalizeAudience(value: unknown): Audience | undefined {
  return value === 'child' || value === 'teen' || value === 'adult'
    ? value
    : undefined;
}

export function initialBookPreferences(
  settings?: {
    book_story_size?: unknown;
    book_audience?: unknown;
  } | null,
): BookPreferences {
  const profileSize = normalizeStorySize(settings?.book_story_size);
  const profileAudience = normalizeAudience(settings?.book_audience);

  return {
    storySize: profileSize ?? 'medium',
    audience: profileAudience ?? 'child',
    customStructure: '',
    dedicationTo: '',
    dedicationReason: '',
    dedicationPosition: 'start',
    storySizeFromProfile: Boolean(profileSize),
    audienceFromProfile: Boolean(profileAudience),
    storySizeTouched: false,
    audienceTouched: false,
  };
}

export function resolveBookPreferences(
  preferences: BookPreferences,
): BookRequestPreferences {
  const request: BookRequestPreferences = {};

  if (preferences.storySizeTouched || preferences.storySizeFromProfile) {
    request.storySize = preferences.storySize;
  }

  if (preferences.audienceTouched || preferences.audienceFromProfile) {
    request.audience = preferences.audience;
  }

  if (preferences.customStructure.trim().length > 0) {
    request.customStructure = preferences.customStructure;
  }

  if (preferences.dedicationTo.trim().length > 0) {
    request.dedication = {
      to: preferences.dedicationTo,
      position: preferences.dedicationPosition,
    };

    if (preferences.dedicationReason.trim().length > 0) {
      request.dedication.reason = preferences.dedicationReason;
    }
  }

  return request;
}

export function loadStorySettings(): StorySettings {
  try {
    const stored = localStorage.getItem(STORY_SETTINGS_STORAGE_KEY);

    if (!stored) return DEFAULT_STORY_SETTINGS;

    const parsed = JSON.parse(stored) as Partial<StorySettings>;

    return {
      storySize: normalizeStorySize(parsed.storySize) ?? 'medium',
      customStructure: parsed.customStructure || '',
    };
  } catch {
    return DEFAULT_STORY_SETTINGS;
  }
}

export function saveStorySettings(settings: StorySettings): void {
  localStorage.setItem(STORY_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
}

export function clearStorySettings(): void {
  localStorage.removeItem(STORY_SETTINGS_STORAGE_KEY);
}
