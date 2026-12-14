import { PRESENTATION_LIMITS } from '../../../domain/presentation-generation.types';

/**
 * SPEC-029B: the schema is a function of the requested slide count so the
 * provider is told the exact cardinality up front. A response with any other
 * number of slides is `INVALID_OUTPUT`, never truncated nor padded.
 */
export function buildPresentationResponseJsonSchema(
  slideCount: number,
): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      title: {
        type: 'string',
        maxLength: PRESENTATION_LIMITS.maxTitleChars,
      },
      slides: {
        type: 'array',
        minItems: slideCount,
        maxItems: slideCount,
        items: {
          type: 'object',
          properties: {
            slideNumber: { type: 'integer', minimum: 1, maximum: slideCount },
            title: {
              type: 'string',
              maxLength: PRESENTATION_LIMITS.maxSlideTitleChars,
            },
            bullets: {
              type: 'array',
              minItems: PRESENTATION_LIMITS.minBulletsPerSlide,
              maxItems: PRESENTATION_LIMITS.maxBulletsPerSlide,
              items: {
                type: 'string',
                maxLength: PRESENTATION_LIMITS.maxBulletChars,
              },
            },
          },
          required: ['slideNumber', 'title', 'bullets'],
          additionalProperties: false,
        },
      },
    },
    required: ['title', 'slides'],
    additionalProperties: false,
  };
}
