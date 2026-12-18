import { Inject, Injectable } from '@nestjs/common';
import type { TtsPort } from '../ai/domain/ports/tts.port';
import { toProviderError } from '../ai/ai.errors';
import { ModelSelectionService } from '../ai/application/model-selection.service';
import { TTS_GENERATOR } from '../ai/tokens';
import { AiErrorException } from '../common/errors/ai-error.exception';
import { BooksService } from './books.service';

export interface BookNarrationResult {
  page: number;
  totalPages: number;
  audioBase64: string;
  mimeType: string;
  model: string;
  voice: string;
  language: string;
}

export interface WrappedAudio {
  audio: Buffer;
  mimeType: string;
}

/**
 * SPEC-036 D9 — read-aloud narration of stored books with the resolved TTS
 * preference. Each request synthesizes one 1-based page; no audio is stored
 * and no book row is modified.
 */
@Injectable()
export class BooksNarrationService {
  constructor(
    private readonly books: BooksService,
    @Inject(TTS_GENERATOR) private readonly tts: TtsPort,
    private readonly modelSelection: ModelSelectionService,
  ) {}

  async narrate(
    bookId: string,
    ownerId: string,
    page: number,
  ): Promise<BookNarrationResult> {
    const book = await this.loadOwnedBook(bookId, ownerId);
    const totalPages = book.pages.length;

    if (!Number.isInteger(page) || page < 1 || page > totalPages) {
      throw new AiErrorException(
        422,
        'INVALID_PAGE',
        `Page ${page} is out of range (1..${totalPages})`,
      );
    }

    const pageData = book.pages.find((item) => item.pageNumber === page);

    if (!pageData) {
      throw new AiErrorException(
        422,
        'INVALID_PAGE',
        `Page ${page} is out of range (1..${totalPages})`,
      );
    }

    const preference = await this.modelSelection.resolveTts(ownerId);

    let synthesized;

    try {
      synthesized = await this.tts.synthesize({
        text: pageData.content,
        tenantId: ownerId,
      });
    } catch (error) {
      throw toProviderError(error);
    }

    const wrapped = wrapPlayableAudio(synthesized.audio, synthesized.mimeType);

    return {
      page,
      totalPages,
      audioBase64: wrapped.audio.toString('base64'),
      mimeType: wrapped.mimeType,
      model: synthesized.model,
      voice: preference.voice,
      language: preference.language,
    };
  }

  private async loadOwnedBook(bookId: string, ownerId: string) {
    try {
      return await this.books.get(bookId, ownerId);
    } catch (error) {
      if (error instanceof AiErrorException && error.getStatus() === 404) {
        throw new AiErrorException(404, 'BOOK_NOT_FOUND', 'Book not found');
      }

      throw error;
    }
  }
}

function wrapPlayableAudio(audio: Buffer, mimeType: string): WrappedAudio {
  if (/^audio\/l16\b/i.test(mimeType)) {
    return wrapPcmAsWav(audio, mimeType);
  }

  return { audio, mimeType };
}

/**
 * Wraps raw 16-bit L16 PCM in a RIFF/WAVE container so browsers can play it.
 * Parses `rate` (default 24000) and `channels` (default 1) from the provider
 * mime type parameters.
 */
export function wrapPcmAsWav(pcm: Buffer, mimeType: string): WrappedAudio {
  const rate = parseParam(mimeType, 'rate', 24000);
  const channels = parseParam(mimeType, 'channels', 1);
  const bitsPerSample = 16;
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = rate * blockAlign;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);

  return { audio: Buffer.concat([header, pcm]), mimeType: 'audio/wav' };
}

function parseParam(mimeType: string, name: string, fallback: number): number {
  const match = new RegExp(`${name}\\s*=\\s*(\\d+)`, 'i').exec(mimeType);

  if (!match) return fallback;

  const value = Number(match[1]);

  return Number.isFinite(value) && value > 0 ? value : fallback;
}
