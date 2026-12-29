export const BOOK_CHARACTER_BIBLE_MAX_LENGTH = 500;

export const BOOK_RESPONSE_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    title: { type: 'string', maxLength: 120 },
    dedication: { type: 'string', maxLength: 200 },
    characterBible: {
      type: 'string',
      minLength: 1,
      maxLength: BOOK_CHARACTER_BIBLE_MAX_LENGTH,
    },
    pages: {
      type: 'array',
      minItems: 1,
      maxItems: 15,
      items: {
        type: 'object',
        properties: {
          pageNumber: { type: 'integer', minimum: 1 },
          content: { type: 'string', maxLength: 2000 },
          imagePrompt: { type: 'string', maxLength: 500 },
        },
        required: ['pageNumber', 'content', 'imagePrompt'],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'characterBible', 'pages'],
  additionalProperties: false,
};
