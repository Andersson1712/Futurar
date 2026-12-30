import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../test/msw/server';
import {
  API_BASE,
  SAMPLE_PROTAGONIST_PHOTO,
} from '../test/msw/handlers';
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

vi.mock('../services/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { access_token: 'token-1' } },
      }),
      refreshSession: vi.fn(),
    },
  },
}));

const { requestBookGenerationMock, followJobMock } = vi.hoisted(() => ({
  requestBookGenerationMock: vi.fn(),
  followJobMock: vi.fn(),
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

function makeProfile(): ProfilePayload {
  return {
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

async function openProtagonistStep() {
  vi.mocked(listActiveProfiles).mockResolvedValue([makeProfile()]);
  render(<StudentApp onSwitchToTeacher={vi.fn()} />);

  await screen.findAllByText('Ana');
  fireEvent.pointerDown(optionContaining('Ana'));
  await screen.findByText(t('wizard.menuTitle'));
  fireEvent.pointerDown(optionContaining(t('wizard.createStory')));
  await screen.findByText(t('wizard.protagonistTitle'));
}

const READY_PHOTO = {
  ...SAMPLE_PROTAGONIST_PHOTO,
  status: 'ready',
  sheetPath: 'users/teacher-1/profiles/student-1/character-sheet.png',
};

describe('StudentApp personalized protagonist option (SPEC-040 S5)', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    followJobMock.mockResolvedValue({
      id: 'job-1',
      bookId: 'book-1',
      status: 'completed',
      progress: 100,
      book: {
        id: 'book-1',
        version: 1,
        title: 'La aventura de Ana',
        totalPages: 1,
        pages: [{ pageNumber: 1, content: 'Página 1' }],
      },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
  });
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());

  it('does not show Mi protagonista when the profile has no ready sheet', async () => {
    let listCalls = 0;
    server.use(
      http.get(`${API_BASE}/api/v1/protagonist-photos`, () => {
        listCalls += 1;
        return HttpResponse.json([
          { ...SAMPLE_PROTAGONIST_PHOTO, status: 'uploaded', sheetPath: null },
        ]);
      }),
    );

    await openProtagonistStep();

    await waitFor(() => {
      expect(listCalls).toBeGreaterThan(0);
    });
    expect(screen.queryByText(t('wizard.myProtagonist'))).not.toBeInTheDocument();
    expect(screen.getAllByText('Un dragón').length).toBeGreaterThan(0);
  });

  it('selects Mi protagonista on pointerdown and carries protagonistPhotoId into the request', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/protagonist-photos`, () =>
        HttpResponse.json([READY_PHOTO]),
      ),
    );
    requestBookGenerationMock.mockResolvedValue({
      jobId: 'job-1',
      status: 'queued',
    });

    await openProtagonistStep();

    await waitFor(() => {
      expect(optionContaining(t('wizard.myProtagonist'))).toBeInTheDocument();
    });

    const myProtagonist = optionContaining(t('wizard.myProtagonist'));
    expect(myProtagonist.className).toContain('min-h-[62px]');
    fireEvent.pointerDown(myProtagonist);

    await screen.findByText(t('wizard.sceneryTitle'));
    fireEvent.pointerDown(optionContaining('Un bosque'));
    await screen.findByText(t('wizard.missionTitle'));
    fireEvent.pointerDown(optionContaining('Una estrella'));
    await screen.findByText(t('wizard.styleTitle'));
    fireEvent.pointerDown(optionContaining('Acuarela'));
    await screen.findByText(t('wizard.dedicationQuestion'));
    fireEvent.pointerDown(
      screen.getByRole('button', { name: t('wizard.dedicationNo') }),
    );

    await waitFor(() => {
      expect(requestBookGenerationMock).toHaveBeenCalledWith(
        {
          protagonist: t('wizard.myProtagonist'),
          scenery: 'Un bosque',
          mission: 'Una estrella',
          style: 'Acuarela',
          storySize: 'small',
          audience: 'adult',
          protagonistPhotoId: 'photo-1',
          profileId: 'student-1',
        },
        expect.anything(),
      );
    });
  });

  it('never selects Mi protagonista on release or click alone', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/protagonist-photos`, () =>
        HttpResponse.json([READY_PHOTO]),
      ),
    );

    await openProtagonistStep();
    await waitFor(() => {
      expect(optionContaining(t('wizard.myProtagonist'))).toBeInTheDocument();
    });

    const myProtagonist = optionContaining(t('wizard.myProtagonist'));
    fireEvent.pointerUp(myProtagonist);
    fireEvent.click(myProtagonist);

    expect(screen.getByText(t('wizard.protagonistTitle'))).toBeInTheDocument();
    expect(
      screen.queryByText(t('wizard.sceneryTitle')),
    ).not.toBeInTheDocument();
  });

  it('still selects the text protagonist option without a protagonistPhotoId', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/protagonist-photos`, () =>
        HttpResponse.json([READY_PHOTO]),
      ),
    );
    requestBookGenerationMock.mockResolvedValue({
      jobId: 'job-1',
      status: 'queued',
    });

    await openProtagonistStep();
    await waitFor(() => {
      expect(optionContaining(t('wizard.myProtagonist'))).toBeInTheDocument();
    });

    fireEvent.pointerDown(optionContaining('Un dragón'));
    await screen.findByText(t('wizard.sceneryTitle'));
    fireEvent.pointerDown(optionContaining('Un bosque'));
    await screen.findByText(t('wizard.missionTitle'));
    fireEvent.pointerDown(optionContaining('Una estrella'));
    await screen.findByText(t('wizard.styleTitle'));
    fireEvent.pointerDown(optionContaining('Acuarela'));
    await screen.findByText(t('wizard.dedicationQuestion'));
    fireEvent.pointerDown(
      screen.getByRole('button', { name: t('wizard.dedicationNo') }),
    );

    await waitFor(() => {
      const [request] = requestBookGenerationMock.mock.calls[0];
      expect(request).toMatchObject({
        protagonist: 'Un dragón',
        profileId: 'student-1',
      });
      expect(request).not.toHaveProperty('protagonistPhotoId');
    });
  });
});
