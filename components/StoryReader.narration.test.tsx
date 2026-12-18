import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StoryReader from './StoryReader';
import { t } from '../utils/messages';

const speak = vi.fn();
const stopSpeaking = vi.fn();

vi.mock('../utils/speech', () => ({
  speak: (...args: unknown[]) => speak(...args),
  speakOption: vi.fn(),
  stopSpeaking: (...args: unknown[]) => stopSpeaking(...args),
  announceBreak: vi.fn(),
  announceResume: vi.fn(),
  configureSpeechVoice: vi.fn(),
  pickSpanishVoice: vi.fn(),
}));

vi.mock('../utils/audio', () => ({
  playSelectionSound: vi.fn(),
}));

const saveBookDedication = vi.fn();
const clearBookDedication = vi.fn();
const setBookFavorite = vi.fn();
const requestBookNarration = vi.fn();

vi.mock('../services/backendBooks', () => ({
  saveBookDedication: (...args: unknown[]) => saveBookDedication(...args),
  clearBookDedication: (...args: unknown[]) => clearBookDedication(...args),
  setBookFavorite: (...args: unknown[]) => setBookFavorite(...args),
  requestBookNarration: (...args: unknown[]) => requestBookNarration(...args),
}));

vi.mock('../services/backendContacts', () => ({
  listProfileContacts: vi.fn(async () => []),
}));

type FakeAudioInstance = {
  src: string;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  pause: ReturnType<typeof vi.fn>;
  play: ReturnType<typeof vi.fn>;
};

let audioInstances: FakeAudioInstance[] = [];
let createdUrls = 0;
const createObjectURL = vi.fn(() => `blob:test-${++createdUrls}`);
const revokeObjectURL = vi.fn();

class FakeAudio {
  src: string;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  pause = vi.fn();
  play = vi.fn().mockResolvedValue(undefined);

  constructor(src: string) {
    this.src = src;
    audioInstances.push(this as unknown as FakeAudioInstance);
  }
}

const CONTENT =
  'CAPÍTULO 1\nHabía una vez un dragón curioso que buscaba una estrella.';

function audioPayload(page: number, totalPages: number) {
  return {
    page,
    totalPages,
    audioBase64: btoa(`audio-${page}`),
    mimeType: 'audio/wav',
    model: 'gemini-3.8-flash-tts',
    voice: 'Kore',
    language: 'es-419',
  };
}

function renderReader(overrides: Record<string, unknown> = {}) {
  const onRead = vi.fn();
  const onClose = vi.fn();

  const view = render(
    <StoryReader
      title="La aventura del dragón"
      content={CONTENT}
      protagonist="Un dragón"
      scenery="Un bosque"
      mission="Una estrella"
      style="Acuarela"
      onClose={onClose}
      onRead={onRead}
      studentId="student-1"
      bookId="book-1"
      persisted
      voiceEnabled={false}
      {...overrides}
    />,
  );

  return { onRead, onClose, ...view };
}

function clickAction(label: string) {
  fireEvent.click(screen.getByText(label));
}

describe('StoryReader backend narration (SPEC-036 D9)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    audioInstances = [];
    createdUrls = 0;
    vi.stubGlobal('Audio', FakeAudio);
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('plays backend narration page by page in order', async () => {
    requestBookNarration.mockImplementation(async (_bookId: string, page: number) =>
      audioPayload(page, 2),
    );

    const { onRead } = renderReader();

    clickAction(t('reader.read'));

    await waitFor(() => {
      expect(requestBookNarration).toHaveBeenCalledWith('book-1', 1);
    });
    expect(stopSpeaking).toHaveBeenCalled();

    await waitFor(() => {
      expect(audioInstances).toHaveLength(1);
    });
    expect(audioInstances[0].src).toContain('blob:test-');

    audioInstances[0].onended?.();

    await waitFor(() => {
      expect(requestBookNarration).toHaveBeenCalledWith('book-1', 2);
    });
    await waitFor(() => {
      expect(audioInstances).toHaveLength(2);
    });

    audioInstances[1].onended?.();

    await waitFor(() => {
      expect(revokeObjectURL).toHaveBeenCalled();
    });
    expect(
      requestBookNarration.mock.calls.map((call) => call[1]),
    ).toEqual([1, 2]);
    expect(onRead).not.toHaveBeenCalled();
  });

  it('stops playback on any other selection and on close', async () => {
    requestBookNarration.mockImplementation(async (_bookId: string, page: number) =>
      audioPayload(page, 2),
    );

    const { onClose, unmount } = renderReader();

    clickAction(t('reader.read'));
    await waitFor(() => {
      expect(audioInstances).toHaveLength(1);
    });

    // StoryReader debounces selections for 1s after the previous action.
    await new Promise((resolve) => setTimeout(resolve, 1050));
    clickAction(t('reader.save'));

    expect(audioInstances[0].pause).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalled();
    expect(requestBookNarration).toHaveBeenCalledTimes(1);

    // A stale page-2 request must never fire after stopping.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requestBookNarration).toHaveBeenCalledTimes(1);

    unmount();
    expect(stopSpeaking).toHaveBeenCalled();

    const second = renderReader({ onClose });
    clickAction(t('reader.read'));
    await waitFor(() => {
      expect(audioInstances.length).toBeGreaterThanOrEqual(2);
    });
    await new Promise((resolve) => setTimeout(resolve, 1050));
    clickAction('Salir');
    expect(onClose).toHaveBeenCalled();
    expect(audioInstances[audioInstances.length - 1].pause).toHaveBeenCalled();
    second.unmount();
  });

  it('falls back to browser speech and announces status on narration failure', async () => {
    requestBookNarration.mockRejectedValue(new Error('network error'));

    const { onRead } = renderReader();

    clickAction(t('reader.read'));

    await waitFor(() => {
      expect(onRead).toHaveBeenCalledWith(CONTENT);
    });
    const status = await screen.findByText(t('reader.narrationError'));
    expect(status.getAttribute('role')).toBe('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(stopSpeaking).toHaveBeenCalled();
  });

  it('falls back to browser speech when a later page fails', async () => {
    requestBookNarration.mockImplementation(async (_bookId: string, page: number) => {
      if (page === 2) throw new Error('provider error');

      return audioPayload(page, 2);
    });

    const { onRead } = renderReader();

    clickAction(t('reader.read'));
    await waitFor(() => {
      expect(audioInstances).toHaveLength(1);
    });
    audioInstances[0].onended?.();

    await waitFor(() => {
      expect(onRead).toHaveBeenCalledWith(CONTENT);
    });
    expect(
      await screen.findByText(t('reader.narrationError')),
    ).toBeInTheDocument();
  });

  it('keeps browser speech for legacy stories without bookId', async () => {
    const { onRead } = renderReader({ bookId: undefined });

    clickAction(t('reader.read'));

    expect(onRead).toHaveBeenCalledWith(CONTENT);
    expect(requestBookNarration).not.toHaveBeenCalled();
    expect(audioInstances).toHaveLength(0);
  });
});
