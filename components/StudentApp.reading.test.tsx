import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StudentApp from './StudentApp';
import { PROGRESS_STORAGE_KEY } from '../utils/progressStore';
import { t } from '../utils/messages';

const speak = vi.fn();
const speakOption = vi.fn();

vi.mock('../utils/speech', () => ({
  speak: (...args: unknown[]) => speak(...args),
  speakOption: (...args: unknown[]) => speakOption(...args),
  stopSpeaking: vi.fn(),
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

const PROFILE = {
  id: 'student-1',
  teacherId: 'teacher-1',
  name: 'Ana',
  avatarIcon: 'person',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  settings: {
    scanInterval: 50_000,
    scanColumns: 2,
    voiceFeedback: true,
    soundEnabled: false,
    sweepEnabled: false,
    inputMode: 'pointer',
    lineHeight: 'normal',
    boldTitles: false,
    uppercase: false,
    voiceGender: 'auto',
    fontSize: 'normal',
    modules: {
      create: true,
      library: true,
      design: false,
      presentation: false,
      communication: false,
    },
    bookStorySize: 'medium',
    bookAudience: 'child',
    bookReadingSpeed: 'fast',
  },
};

vi.mock('../services/backendProfiles', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../services/backendProfiles')>();

  return {
    ...actual,
    listActiveProfiles: vi.fn(async () => [PROFILE]),
  };
});

describe('StudentApp read-aloud fallback wiring (S5, S6, T8)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('speaks each page at the student speed even while the assistant is muted', async () => {
    localStorage.setItem(
      PROGRESS_STORAGE_KEY,
      JSON.stringify({
        studentId: 'student-1',
        step: 'RESULT_VIEW',
        config: {
          title: 'La aventura del dragón',
          content: 'CAPÍTULO 1\nHabía una vez.\n\nCAPÍTULO 2\nEl dragón voló.',
          type: 'story',
          protagonist: 'Un dragón',
          scenery: 'Un bosque',
          mission: 'Una estrella',
          style: 'Acuarela',
          pages: [
            { pageNumber: 1, content: 'Había una vez.' },
            { pageNumber: 2, content: 'El dragón voló.' },
          ],
        },
        updatedAt: new Date().toISOString(),
      }),
    );

    render(<StudentApp onSwitchToTeacher={vi.fn()} />);

    await screen.findByText(t('reader.read'));
    await new Promise((resolve) => setTimeout(resolve, 1100));
    speak.mockClear();
    speakOption.mockClear();

    fireEvent.pointerDown(
      screen.getByText(t('reader.read')).closest('button') as HTMLElement,
    );

    await waitFor(() => expect(speak).toHaveBeenCalledTimes(1));
    const [firstText, firstOptions] = speak.mock.calls[0] as [
      string,
      { rate?: number; onEnd?: () => void },
    ];
    expect(firstText).toBe('Había una vez.');
    expect(firstOptions.rate).toBeCloseTo(1.17);
    expect(speakOption).not.toHaveBeenCalled();

    firstOptions.onEnd?.();

    await waitFor(() => expect(speak).toHaveBeenCalledTimes(2));
    const [secondText, secondOptions] = speak.mock.calls[1] as [
      string,
      { rate?: number; onEnd?: () => void },
    ];
    expect(secondText).toBe('El dragón voló.');
    expect(secondOptions.rate).toBeCloseTo(1.17);

    secondOptions.onEnd?.();

    await waitFor(() => expect(speakOption).toHaveBeenCalled());
  });
});
