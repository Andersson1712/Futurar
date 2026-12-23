import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../test/a11y';
import StudentApp from './StudentApp';
import { listActiveProfiles, type ProfilePayload } from '../services/backendProfiles';
import { t } from '../utils/messages';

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

const { requestBookGenerationMock, followJobMock, listProfileContactsMock } =
  vi.hoisted(() => ({
    requestBookGenerationMock: vi.fn(),
    followJobMock: vi.fn(),
    listProfileContactsMock: vi.fn(),
  }));

vi.mock('../services/bookGeneration', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../services/bookGeneration')>();

  return {
    ...actual,
    requestBookGeneration: (...args: unknown[]) =>
      requestBookGenerationMock(...args),
    followJob: (...args: unknown[]) => followJobMock(...args),
  };
});

vi.mock('../services/backendContacts', () => ({
  listProfileContacts: (...args: unknown[]) => listProfileContactsMock(...args),
}));

vi.mock('../services/backendProfiles', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../services/backendProfiles')>();

  return {
    ...actual,
    listActiveProfiles: vi.fn(),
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

const CONTACT = {
  id: 'contact-1',
  profileId: 'student-1',
  name: 'Ana',
  relationship: 'mamá',
  dedicationReason: 'su cumpleaños',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function makeProfile(
  settings?: Partial<NonNullable<ProfilePayload['settings']>>,
): ProfilePayload {
  const baseSettings = {
    scanInterval: 50_000,
    scanColumns: 2,
    voiceFeedback: false,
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
    bookStorySize: 'small',
    bookAudience: 'adult',
    ...settings,
  };

  return {
    id: 'student-1',
    teacherId: 'teacher-1',
    name: 'Ana',
    avatarIcon: 'person',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    settings: baseSettings,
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

function buttonNamed(label: string): HTMLElement {
  const element = screen
    .getAllByRole('button')
    .find((candidate) => candidate.textContent?.includes(label));

  if (!element) {
    throw new Error(`Button ${label} not found`);
  }

  return element;
}

async function openBookOptions(profile: ProfilePayload | null) {
  vi.mocked(listActiveProfiles).mockResolvedValue(profile ? [profile] : []);

  const view = render(<StudentApp onSwitchToTeacher={vi.fn()} />);

  await screen.findAllByText('Ana');
  fireEvent.pointerDown(optionContaining('Ana'));
  await screen.findByText(t('wizard.menuTitle'));
  fireEvent.pointerDown(optionContaining(t('wizard.createStory')));
  await screen.findByText(t('wizard.protagonistTitle'));
  fireEvent.pointerDown(optionContaining('Un dragón'));
  await screen.findByText(t('wizard.sceneryTitle'));
  fireEvent.pointerDown(optionContaining('Un bosque'));
  await screen.findByText(t('wizard.missionTitle'));
  fireEvent.pointerDown(optionContaining('Una estrella'));
  await screen.findByText(t('wizard.styleTitle'));
  fireEvent.pointerDown(optionContaining('Acuarela'));
  await screen.findByText(t('wizard.dedicationQuestion'));

  return view;
}

describe('StudentApp book dedication step and request contract (S1)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    listProfileContactsMock.mockResolvedValue([CONTACT]);
    followJobMock.mockResolvedValue({
      id: 'job-1',
      bookId: 'book-1',
      status: 'completed',
      progress: 100,
      book: {
        id: 'book-1',
        version: 1,
        title: 'La aventura del dragón',
        totalPages: 5,
        pages: Array.from({ length: 5 }, (_, index) => ({
          pageNumber: index + 1,
          content: `Página ${index + 1}`,
        })),
      },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('asks only for dedication and sends profile size/audience without a dedication', async () => {
    requestBookGenerationMock.mockResolvedValue({
      jobId: 'job-1',
      status: 'queued',
    });

    await openBookOptions(makeProfile({ bookStorySize: 'small', bookAudience: 'adult' }));

    expect(screen.getByText(t('wizard.dedicationQuestion'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('wizard.dedicationYes') })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('wizard.dedicationNo') })).toBeInTheDocument();
    expect(screen.queryByText('Tamaño del cuento')).not.toBeInTheDocument();
    expect(screen.queryByText('Audiencia')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();

    fireEvent.pointerDown(buttonNamed(t('wizard.dedicationNo')));

    await waitFor(() => {
      expect(requestBookGenerationMock).toHaveBeenCalledWith(
        {
          protagonist: 'Un dragón',
          scenery: 'Un bosque',
          mission: 'Una estrella',
          style: 'Acuarela',
          storySize: 'small',
          audience: 'adult',
          profileId: 'student-1',
        },
        expect.anything(),
      );
    });
  });

  it("lists the student's saved contacts and sends the chosen dedication", async () => {
    requestBookGenerationMock.mockResolvedValue({
      jobId: 'job-1',
      status: 'queued',
    });

    await openBookOptions(makeProfile({ bookStorySize: 'medium', bookAudience: 'child' }));

    fireEvent.pointerDown(buttonNamed(t('wizard.dedicationYes')));

    expect(await screen.findByText('Ana · mamá')).toBeInTheDocument();
    expect(screen.getByText(t('wizard.dedicationContactsTitle'))).toBeInTheDocument();

    fireEvent.pointerDown(buttonNamed('Ana · mamá'));

    await waitFor(() => {
      expect(requestBookGenerationMock).toHaveBeenCalledWith(
        {
          protagonist: 'Un dragón',
          scenery: 'Un bosque',
          mission: 'Una estrella',
          style: 'Acuarela',
          storySize: 'medium',
          audience: 'child',
          dedication: {
            to: 'Ana',
            reason: 'su cumpleaños',
            position: 'start',
          },
          profileId: 'student-1',
        },
        expect.anything(),
      );
    });
  });

  it('shows an empty hint when the student has no saved contacts', async () => {
    listProfileContactsMock.mockResolvedValue([]);

    await openBookOptions(makeProfile());
    fireEvent.pointerDown(buttonNamed(t('wizard.dedicationYes')));

    expect(
      await screen.findByText(t('wizard.dedicationContactsEmpty')),
    ).toBeInTheDocument();
    expect(requestBookGenerationMock).not.toHaveBeenCalled();

    fireEvent.pointerDown(buttonNamed(t('wizard.back')));
    expect(
      await screen.findByText(t('wizard.dedicationQuestion')),
    ).toBeInTheDocument();
  });

  it('shows an error with retry when contacts fail to load', async () => {
    listProfileContactsMock
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce([CONTACT]);

    await openBookOptions(makeProfile());
    fireEvent.pointerDown(buttonNamed(t('wizard.dedicationYes')));

    expect(
      await screen.findByText(t('wizard.dedicationContactsError')),
    ).toBeInTheDocument();

    fireEvent.pointerDown(buttonNamed(t('wizard.dedicationRetry')));

    expect(await screen.findByText('Ana · mamá')).toBeInTheDocument();
  });

  it('omits untouched size/audience when the profile has no defaults', async () => {
    requestBookGenerationMock.mockResolvedValue({
      jobId: 'job-1',
      status: 'queued',
    });
    const profile = makeProfile();
    delete profile.settings;

    await openBookOptions(profile);

    fireEvent.pointerDown(buttonNamed(t('wizard.dedicationNo')));

    await waitFor(() => {
      const [request] = requestBookGenerationMock.mock.calls[0];
      expect(request).toMatchObject({
        protagonist: 'Un dragón',
        profileId: 'student-1',
      });
      expect(request).not.toHaveProperty('storySize');
      expect(request).not.toHaveProperty('audience');
      expect(request).not.toHaveProperty('dedication');
    });
  });

  it('maps the generated book pages, dedication position and options into the reader', async () => {
    requestBookGenerationMock.mockResolvedValue({
      jobId: 'job-1',
      status: 'queued',
    });
    const pages = Array.from({ length: 5 }, (_, index) => ({
      pageNumber: index + 1,
      content: `Página ${index + 1} del cuento.`,
    }));
    followJobMock.mockResolvedValue({
      id: 'job-1',
      bookId: 'book-1',
      status: 'completed',
      progress: 100,
      book: {
        id: 'book-1',
        version: 1,
        title: 'La aventura del dragón',
        protagonist: 'Un dragón',
        scenery: 'Un bosque',
        mission: 'Una estrella',
        style: 'Acuarela',
        storySize: 'small',
        audience: 'teen',
        customStructure: 'Empieza con un misterio.',
        dedication: { to: 'Ana', reason: 'su cumpleaños', position: 'start' },
        totalPages: 5,
        pages,
      },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    await openBookOptions(makeProfile({ bookStorySize: 'small', bookAudience: 'teen' }));
    fireEvent.pointerDown(buttonNamed(t('wizard.dedicationYes')));
    fireEvent.pointerDown(await screen.findByText('Ana · mamá'));

    await screen.findByText('La aventura del dragón');
    expect(screen.getByText(t('reader.bookSizeLabel', { size: t('wizard.storySizeSmall') }))).toBeInTheDocument();
    expect(screen.getByText(t('reader.bookAudienceLabel', { audience: t('wizard.audienceTeen') }))).toBeInTheDocument();
    expect(
      screen.getByText(t('reader.customStructureLabel', { structure: 'Empieza con un misterio.' })),
    ).toBeInTheDocument();

    fireEvent.pointerDown(optionContaining(t('reader.readBook')));

    await screen.findByText(t('reader.openBook'));
    fireEvent.pointerDown(buttonNamed(t('reader.openBook')));
    expect(
      await screen.findAllByText('Para Ana: su cumpleaños'),
    ).not.toHaveLength(0);
  });

  it('has no axe violations in the dedication question step', async () => {
    const { container } = await openBookOptions(makeProfile());

    await expectNoA11yViolations(container);
  });
});
