/**
 * SPEC-040: server-side image bytes passed to a provider as a visual
 * reference. Never persisted in jobs, books, logs or exports.
 */
export interface ReferenceImage {
  data: Buffer;
  mimeType: string;
}
