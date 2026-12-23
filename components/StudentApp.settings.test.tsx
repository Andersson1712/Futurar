import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StudentApp from './StudentApp';
import { listActiveProfiles, type ProfilePayload } from '../services/backendProfiles';
import { t } from '../utils/messages';
import { saveProgress } from '../utils/progressStore';

vi.mock('../utils/speech', () => ({
  speak: vi.fn(),
  speakOption: vi.fn(),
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

vi.mock('../services/backendProfiles', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../services/backendProfiles')>();

  return {
    ...actual,
    listActiveProfiles: vi.fn(async () => []),
    listProfileOptions: vi.fn(async () => ({
      protagonists: [
        { id: 'p1', label: 'Un dragón', icon: 'pets', isEnabled: true, level: 1 },
      ],
      scenarios: [
        { id: 's1', label: 'Un bosque', icon: 'forest', isEnabled: true, level: 1 },
      ],
      missions: [
        { id: 'm1', label: 'Una estrella', icon: 'star', isEnabled: true, level: 1 },
      ],
      styles: [
        { id: 'st1', label: 'Acuarela', icon: 'brush', isEnabled: true, level: 1 },
      ],
    })),
  };
});

function makeProfile(
  scanColumns: number,
  modules: Record<string, boolean>,
): ProfilePayload {
  return {
    id: 'student-1',
    teacherId: 'teacher-1',
    name: 'Ana',
    avatarIcon: 'person',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    settings: {
      scanInterval: 3000,
      scanColumns,
      voiceFeedback: false,
      soundEnabled: false,
      sweepEnabled: true,
      inputMode: 'scan',
      lineHeight: 'normal',
      boldTitles: false,
      uppercase: false,
      voiceGender: 'auto',
      fontSize: 'normal',
      modules: {
        create: true,
        library: true,
        design: true,
        presentation: true,
        communication: true,
        ...modules,
      },
      bookStorySize: 'medium',
      bookAudience: 'child',
    },
  };
}

function optionContaining(label: string): HTMLElement {
  const element = screen
    .getAllByText(label)
    .map((node) => node.closest('[data-option]'))
    .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement);

  if (!element) {
    throw new Error(`Option ${label} not found`);
  }

  return element;
}

function gridFor(label: string): HTMLElement {
  const grid = optionContaining(label).parentElement;

  if (!(grid instanceof HTMLElement)) {
    throw new Error(`Grid for ${label} not found`);
  }

  return grid;
}

async function enterAsAna(profile: ProfilePayload): Promise<void> {
  vi.mocked(listActiveProfiles).mockResolvedValue([profile]);

  render(<StudentApp onSwitchToTeacher={vi.fn()} />);

  await screen.findAllByText('Ana');
  fireEvent.pointerDown(optionContaining('Ana'));
  await screen.findByText(t('wizard.menuTitle'));
}

describe('StudentApp per-student configuration (SPEC-035)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('uses the profile column count on menu and wizard grids', async () => {
    await enterAsAna(makeProfile(1, {}));

    expect(gridFor(t('wizard.createStory')).className).toContain(
      'grid-cols-1',
    );

    fireEvent.pointerDown(optionContaining(t('wizard.createStory')));
    await screen.findByText(t('wizard.protagonistTitle'));

    expect(gridFor('Un dragón').className).toContain('grid-cols-1');
  });

  it('keeps four configured columns instead of capping at three', async () => {
    await enterAsAna(makeProfile(4, {}));

    expect(gridFor(t('wizard.createStory')).className).toContain(
      'lg:grid-cols-4',
    );
  });

  it('hides disabled modules and keeps enabled ones', async () => {
    await enterAsAna(
      makeProfile(2, {
        create: false,
        library: true,
        design: false,
        presentation: false,
        communication: false,
      }),
    );

    expect(screen.getAllByText(t('wizard.library')).length).toBeGreaterThan(0);
    expect(screen.queryByText(t('wizard.createStory'))).not.toBeInTheDocument();
    expect(screen.queryByText(t('wizard.design'))).not.toBeInTheDocument();
    expect(
      screen.queryByText(t('wizard.presentation')),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(t('wizard.communication')),
    ).not.toBeInTheDocument();
  });

  it('defaults missing module keys to enabled for legacy settings', async () => {
    await enterAsAna(
      makeProfile(2, {
        create: true,
        library: false,
        design: false,
      }),
    );

    expect(screen.getAllByText(t('wizard.createStory')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(t('wizard.presentation')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(t('wizard.communication')).length).toBeGreaterThan(0);
    expect(screen.queryByText(t('wizard.library'))).not.toBeInTheDocument();
    expect(screen.queryByText(t('wizard.design'))).not.toBeInTheDocument();
  });

  it('shows an accessible empty state when all modules are disabled', async () => {
    await enterAsAna(
      makeProfile(2, {
        create: false,
        library: false,
        design: false,
        presentation: false,
        communication: false,
      }),
    );

    expect(screen.getByRole('status')).toHaveTextContent(t('wizard.noModules'));
    expect(document.querySelector('[data-option]')).toBeNull();
  });

  it('falls back to the menu when restored progress targets a disabled module', async () => {
    vi.mocked(listActiveProfiles).mockResolvedValue([
      makeProfile(2, { library: false }),
    ]);
    saveProgress({
      studentId: 'student-1',
      step: 'LIBRARY',
      config: {
        protagonist: '',
        scenery: '',
        mission: '',
        style: '',
        type: 'story',
      },
      updatedAt: new Date().toISOString(),
    });

    render(<StudentApp onSwitchToTeacher={vi.fn()} />);

    await screen.findByText(t('wizard.menuTitle'));
    expect(
      screen.queryByText('📚 Mi Biblioteca'),
    ).not.toBeInTheDocument();
  });
});
