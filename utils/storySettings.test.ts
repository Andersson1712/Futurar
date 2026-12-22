import { describe, expect, it } from 'vitest';
import {
  initialBookPreferences,
  normalizeAudience,
  normalizeStorySize,
  resolveBookPreferences,
} from './storySettings';

describe('storySettings book preferences (SPEC-038)', () => {
  it('normalizes only known sizes and audiences', () => {
    expect(normalizeStorySize('small')).toBe('small');
    expect(normalizeStorySize('large')).toBe('large');
    expect(normalizeStorySize('huge')).toBeUndefined();
    expect(normalizeAudience('teen')).toBe('teen');
    expect(normalizeAudience('adult')).toBe('adult');
    expect(normalizeAudience('kids')).toBeUndefined();
  });

  it('initializes medium/child when the profile has no valid settings', () => {
    const prefs = initialBookPreferences(null);

    expect(prefs).toMatchObject({
      storySize: 'medium',
      audience: 'child',
      storySizeFromProfile: false,
      audienceFromProfile: false,
      storySizeTouched: false,
      audienceTouched: false,
    });
    expect(resolveBookPreferences(prefs)).toEqual({});
  });

  it('uses profile defaults and sends them when they came from the profile', () => {
    const prefs = initialBookPreferences({
      book_story_size: 'small',
      book_audience: 'adult',
    });

    expect(prefs).toMatchObject({
      storySize: 'small',
      audience: 'adult',
      storySizeFromProfile: true,
      audienceFromProfile: true,
    });
    expect(resolveBookPreferences(prefs)).toEqual({
      storySize: 'small',
      audience: 'adult',
    });
  });

  it('sends explicit choices and omits blank optional fields', () => {
    const prefs = {
      ...initialBookPreferences(null),
      storySize: 'large' as const,
      audience: 'teen' as const,
      storySizeTouched: true,
      audienceTouched: true,
      customStructure: '   ',
      dedicationTo: '   ',
      dedicationReason: 'motivo',
    };

    expect(resolveBookPreferences(prefs)).toEqual({
      storySize: 'large',
      audience: 'teen',
    });
  });

  it('includes customStructure verbatim and dedication only when present', () => {
    const structure = '  Empieza con un misterio.\nTermina con una fiesta.  ';
    const prefs = {
      ...initialBookPreferences(null),
      customStructure: structure,
      dedicationTo: 'Ana',
      dedicationReason: 'su cumpleaños',
      dedicationPosition: 'end' as const,
    };

    expect(resolveBookPreferences(prefs)).toEqual({
      customStructure: structure,
      dedication: {
        to: 'Ana',
        reason: 'su cumpleaños',
        position: 'end',
      },
    });
  });

  it('omits the dedication reason when it is blank', () => {
    const prefs = {
      ...initialBookPreferences(null),
      dedicationTo: 'Ana',
      dedicationReason: '   ',
      dedicationPosition: 'start' as const,
    };

    expect(resolveBookPreferences(prefs)).toEqual({
      dedication: { to: 'Ana', position: 'start' },
    });
  });
});
