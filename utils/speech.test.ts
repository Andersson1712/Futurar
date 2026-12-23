import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  configureSpeechVoice,
  pauseSpeaking,
  pickSpanishVoice,
  resumeSpeaking,
  speak,
  stopSpeaking,
  type VoiceLike,
} from './speech';

const VOICES: VoiceLike[] = [
  { name: 'English (US)', lang: 'en-US' },
  { name: 'Monica', lang: 'es-ES' },
  { name: 'Jorge', lang: 'es-US' },
  { name: 'Paulina', lang: 'es-MX' },
  { name: 'Google español', lang: 'es-AR' },
];

describe('pickSpanishVoice (SPEC-015)', () => {
  it('prefers es-AR and then the regional order', () => {
    expect(pickSpanishVoice(VOICES)?.lang).toBe('es-AR');

    const withoutAr = VOICES.filter((voice) => voice.lang !== 'es-AR');
    expect(pickSpanishVoice(withoutAr)?.lang).toBe('es-US');
  });

  it('honors gender hints when a matching name exists', () => {
    const voices: VoiceLike[] = [
      { name: 'Jorge', lang: 'es-US' },
      { name: 'Monica', lang: 'es-US' },
    ];

    expect(pickSpanishVoice(voices, 'male')?.name).toBe('Jorge');
    expect(pickSpanishVoice(voices, 'female')?.name).toBe('Monica');
  });

  it('falls back to the best regional voice without a gender match', () => {
    const voices: VoiceLike[] = [
      { name: 'Voz Uno', lang: 'es-US' },
      { name: 'Voz Dos', lang: 'es-ES' },
    ];

    expect(pickSpanishVoice(voices, 'female')?.name).toBe('Voz Uno');
  });

  it('returns undefined when there are no Spanish voices', () => {
    expect(
      pickSpanishVoice([{ name: 'English', lang: 'en-US' }]),
    ).toBeUndefined();
  });

  it('prefers es-419 over es-US when available', () => {
    const voices: VoiceLike[] = [
      { name: 'Latina', lang: 'es-419' },
      { name: 'Jorge', lang: 'es-US' },
    ];

    expect(pickSpanishVoice(voices)?.lang).toBe('es-419');
  });
});


class FakeUtterance {
  text: string;
  lang = '';
  rate = 1;
  volume = 1;
  pitch = 1;
  voice: unknown = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onboundary: ((event: { charIndex: number }) => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

function installSpeechSynthesis(options: {
  voices?: VoiceLike[];
  speaking?: boolean;
  pending?: boolean;
}) {
  const voices = options.voices ?? [];
  const synth = {
    speaking: options.speaking ?? false,
    pending: options.pending ?? false,
    paused: false,
    cancel: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    speak: vi.fn(),
    getVoices: vi.fn(() => voices),
  };

  const previousUtterance = (globalThis as Record<string, unknown>).SpeechSynthesisUtterance;
  const previousSynth = Object.getOwnPropertyDescriptor(window, 'speechSynthesis');

  (globalThis as Record<string, unknown>).SpeechSynthesisUtterance = FakeUtterance;
  Object.defineProperty(window, 'speechSynthesis', {
    value: synth,
    configurable: true,
    writable: true,
  });

  return {
    synth,
    restore: () => {
      (globalThis as Record<string, unknown>).SpeechSynthesisUtterance = previousUtterance;
      if (previousSynth) Object.defineProperty(window, 'speechSynthesis', previousSynth);
      else delete (window as unknown as Record<string, unknown>).speechSynthesis;
    },
  };
}

describe('speech synthesis', () => {
  afterEach(() => {
    vi.useRealTimers();
    configureSpeechVoice({ gender: 'auto' });
  });

  it('speaks immediately with the selected Spanish voice when idle', () => {
    configureSpeechVoice({ gender: 'auto' });
    const { synth, restore } = installSpeechSynthesis({
      voices: [{ name: 'Google español', lang: 'es-AR' }],
    });

    try {
      const utterance = speak('Hola') as unknown as FakeUtterance;

      expect(synth.cancel).not.toHaveBeenCalled();
      expect(synth.speak).toHaveBeenCalledTimes(1);
      expect(utterance.lang).toBe('es-AR');
      expect(utterance.voice).toEqual({ name: 'Google español', lang: 'es-AR' });
    } finally {
      restore();
    }
  });

  it('waits a tick after cancelling ongoing speech before speaking again', () => {
    vi.useFakeTimers();
    const { synth, restore } = installSpeechSynthesis({
      voices: [{ name: 'Google español', lang: 'es-AR' }],
      speaking: true,
    });

    try {
      speak('Primera');

      expect(synth.cancel).toHaveBeenCalledTimes(1);
      expect(synth.speak).not.toHaveBeenCalled();

      vi.advanceTimersByTime(60);

      expect(synth.speak).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }
  });

  it('keeps the default rate when callers pass an undefined rate', () => {
    const { synth, restore } = installSpeechSynthesis({
      voices: [{ name: 'Google español', lang: 'es-AR' }],
    });

    try {
      speak('uno');
      speak('dos', { rate: undefined });
      speak('tres', { rate: 1.3 });

      const rates = synth.speak.mock.calls.map(
        (call) => (call[0] as unknown as FakeUtterance).rate,
      );
      expect(rates).toEqual([0.9, 0.9, 1.3]);
    } finally {
      restore();
    }
  });

  it('forwards word boundary events and pauses/resumes speech', () => {
    const { synth, restore } = installSpeechSynthesis({
      voices: [{ name: 'Google español', lang: 'es-AR' }],
      speaking: false,
    });

    try {
      const onBoundary = vi.fn();
      speak('Hola mundo', { onBoundary });
      const utterance = synth.speak.mock.calls[0]?.[0] as unknown as FakeUtterance;
      utterance.onboundary?.({ charIndex: 5 });
      expect(onBoundary).toHaveBeenCalledWith(5);

      synth.speaking = true;
      pauseSpeaking();
      expect(synth.pause).toHaveBeenCalledTimes(1);

      synth.paused = true;
      resumeSpeaking();
      expect(synth.resume).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }
  });

  it('drops a pending utterance when speech is stopped', () => {
    vi.useFakeTimers();
    const { synth, restore } = installSpeechSynthesis({
      voices: [{ name: 'Google español', lang: 'es-AR' }],
      speaking: true,
    });

    try {
      speak('Primera');
      stopSpeaking();
      vi.advanceTimersByTime(120);

      expect(synth.speak).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });
});
