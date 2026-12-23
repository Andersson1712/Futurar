import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StoryReader from './StoryReader';
import { ScanSettingsProvider, useScanSettings } from '../contexts/ScanSettingsContext';
import { t } from '../utils/messages';

const speak = vi.fn();
const speakOption = vi.fn();
const stopSpeaking = vi.fn();

vi.mock('../utils/speech', () => ({
  speak: (...args: unknown[]) => speak(...args),
  speakOption: (...args: unknown[]) => speakOption(...args),
  stopSpeaking: (...args: unknown[]) => stopSpeaking(...args),
  pauseSpeaking: vi.fn(),
  resumeSpeaking: vi.fn(),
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
  duration: number;
  currentTime: number;
  playbackRate: number;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  ontimeupdate: (() => void) | null;
  pause: ReturnType<typeof vi.fn>;
  play: ReturnType<typeof vi.fn>;
};

let audioInstances: FakeAudioInstance[] = [];
let createdUrls = 0;
const createObjectURL = vi.fn(() => `blob:test-${++createdUrls}`);
const revokeObjectURL = vi.fn();

class FakeAudio {
  src: string;
  duration = 10;
  currentTime = 0;
  playbackRate = 1;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeupdate: (() => void) | null = null;
  pause = vi.fn();
  play = vi.fn().mockResolvedValue(undefined);

  constructor(src: string) {
    this.src = src;
    audioInstances.push(this as unknown as FakeAudioInstance);
  }
}

const CONTENT =
  'CAPÍTULO 1\nHabía una vez un dragón curioso que buscaba una estrella.';
const PAGE_TEXT = 'Había una vez un dragón curioso que buscaba una estrella.';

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

const AssistantVoiceProbe: React.FC<{
  onRead: (text: string) => void;
  onClose: () => void;
  bookId?: string;
}> = ({ onRead, onClose, bookId }) => {
  const { voiceEnabled } = useScanSettings();

  return (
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
      bookId={bookId}
      persisted
      voiceEnabled={voiceEnabled}
      scanInterval={50_000}
    />
  );
};

function renderReaderWithAssistant(bookId: string | null = 'book-1') {
  const onRead = vi.fn();
  const onClose = vi.fn();

  const view = render(
    <ScanSettingsProvider initialSettings={{ voiceEnabled: true, scanInterval: 50_000 }}>
      <AssistantVoiceProbe onRead={onRead} onClose={onClose} bookId={bookId ?? undefined} />
    </ScanSettingsProvider>,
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

  it('stops playback when Salir is selected or on unmount', async () => {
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
    clickAction(t('reader.exit'));

    expect(audioInstances[0].pause).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalled();
    expect(requestBookNarration).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalled();

    // A stale page-2 request must never fire after stopping.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requestBookNarration).toHaveBeenCalledTimes(1);

    unmount();
    expect(stopSpeaking).toHaveBeenCalled();

    const second = renderReader();
    clickAction(t('reader.read'));
    await waitFor(() => {
      expect(audioInstances.length).toBeGreaterThanOrEqual(2);
    });
    second.unmount();
  });

  it('switches to Pausar lectura while reading and resumes on Reanudar lectura', async () => {
    requestBookNarration.mockImplementation(async (_bookId: string, page: number) =>
      audioPayload(page, 2),
    );

    renderReader();
    clickAction(t('reader.read'));

    await waitFor(() => {
      expect(audioInstances).toHaveLength(1);
    });

    expect(screen.queryByText(t('reader.openBook'))).not.toBeInTheDocument();
    expect(screen.queryByText(t('reader.read'))).not.toBeInTheDocument();
    const pause = await screen.findByText(t('reader.pauseReading'));
    await new Promise((resolve) => setTimeout(resolve, 1050));
    fireEvent.pointerDown(pause.closest('button') as HTMLElement);

    expect(audioInstances[0].pause).toHaveBeenCalled();
    await screen.findByText(t('reader.resumeReading'));

    await new Promise((resolve) => setTimeout(resolve, 1050));
    fireEvent.pointerDown(
      screen.getByText(t('reader.resumeReading')).closest('button') as HTMLElement,
    );
    expect(audioInstances[0].play).toHaveBeenCalledTimes(2);
    await screen.findByText(t('reader.pauseReading'));
  });

  it('labels the spoken word as the backend audio advances', async () => {
    requestBookNarration.mockImplementation(async (_bookId: string, page: number) =>
      audioPayload(page, 1),
    );

    renderReader();
    clickAction(t('reader.read'));

    await waitFor(() => {
      expect(audioInstances).toHaveLength(1);
    });
    await waitFor(() => {
      expect(document.querySelectorAll('.storybook-word').length).toBeGreaterThan(1);
    });

    const totalWords = document.querySelectorAll('.storybook-word').length;
    const audio = audioInstances[0];
    audio.duration = 10;
    audio.currentTime = 2.5;
    act(() => {
      audio.ontimeupdate?.();
    });

    const expected = Math.min(totalWords - 1, Math.floor(0.25 * totalWords));
    const current = document.querySelector('.storybook-word.is-current');
    expect(current).not.toBeNull();
    expect(current?.getAttribute('data-word-index')).toBe(String(expected));
  });

  it('plays narration at the student reading speed', async () => {
    requestBookNarration.mockImplementation(async (_bookId: string, page: number) =>
      audioPayload(page, 1),
    );

    renderReader({ readingSpeed: 'fast' });
    clickAction(t('reader.read'));

    await waitFor(() => {
      expect(audioInstances).toHaveLength(1);
    });
    expect(audioInstances[0].playbackRate).toBeCloseTo(1.3);
  });

  it('falls back to browser speech and announces status on narration failure', async () => {
    requestBookNarration.mockRejectedValue(new Error('network error'));

    const { onRead } = renderReader();

    clickAction(t('reader.read'));

    await waitFor(() => {
      expect(onRead).toHaveBeenCalledWith(PAGE_TEXT, expect.any(Object));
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
      expect(onRead).toHaveBeenCalledWith(PAGE_TEXT, expect.any(Object));
    });
    expect(
      await screen.findByText(t('reader.narrationError')),
    ).toBeInTheDocument();
  });

  it('mutes the assistant voice while reading aloud and restores it afterwards', async () => {
    requestBookNarration.mockImplementation(async (_bookId: string, page: number) =>
      audioPayload(page, 2),
    );

    renderReaderWithAssistant();

    await waitFor(() => {
      expect(speakOption).toHaveBeenCalled();
    });
    speak.mockClear();
    speakOption.mockClear();

    clickAction(t('reader.read'));

    await waitFor(() => {
      expect(audioInstances).toHaveLength(1);
    });
    audioInstances[0].onended?.();

    await waitFor(() => {
      expect(audioInstances).toHaveLength(2);
    });
    expect(speak).not.toHaveBeenCalled();
    expect(speakOption).not.toHaveBeenCalled();

    audioInstances[1].onended?.();

    await waitFor(() => {
      expect(revokeObjectURL).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(speakOption).toHaveBeenCalled();
    });
  });

  it('keeps the assistant muted while a legacy fallback reads the story', async () => {
    const { onRead } = renderReaderWithAssistant(null);

    await waitFor(() => {
      expect(speakOption).toHaveBeenCalled();
    });
    speakOption.mockClear();
    speak.mockClear();

    clickAction(t('reader.read'));

    await waitFor(() => {
      expect(onRead).toHaveBeenCalledWith(PAGE_TEXT, expect.any(Object));
    });
    expect(speakOption).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();

    const options = onRead.mock.calls[0][1] as { onEnd?: () => void };
    act(() => {
      options.onEnd?.();
    });

    await waitFor(() => {
      expect(speakOption).toHaveBeenCalled();
    });
  });

  it('highlights the word that starts at the speech boundary charIndex', async () => {
    const { onRead } = renderReader({ bookId: undefined });
    clickAction(t('reader.read'));
    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
    const [, options] = onRead.mock.calls[0] as [
      string,
      { onBoundary?: (index: number) => void },
    ];

    for (const [word, charIndex] of [
      ['Había', 0],
      ['una', PAGE_TEXT.indexOf('una')],
      ['estrella.', PAGE_TEXT.indexOf('estrella.')],
    ] as const) {
      act(() => options.onBoundary?.(charIndex));
      expect(
        document.querySelector('.storybook-word.is-current')?.textContent,
      ).toBe(word);
    }
  });

  it('keeps browser speech for legacy stories without bookId', async () => {
    const { onRead } = renderReader({ bookId: undefined });

    clickAction(t('reader.read'));

    await waitFor(() => {
      expect(onRead).toHaveBeenCalledWith(PAGE_TEXT, expect.any(Object));
    });
    expect(requestBookNarration).not.toHaveBeenCalled();
    expect(audioInstances).toHaveLength(0);
  });
});
