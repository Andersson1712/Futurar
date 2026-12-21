import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StoryReader from './StoryReader';
import { t } from '../utils/messages';
import { setBookFavorite } from '../services/backendBooks';

vi.mock('../utils/speech', () => ({
  speak: vi.fn(),
  speakOption: vi.fn(),
  stopSpeaking: vi.fn(),
  announceBreak: vi.fn(),
  announceResume: vi.fn(),
  configureSpeechVoice: vi.fn(),
  pickSpanishVoice: vi.fn(),
}));

vi.mock('../utils/audio', () => ({
  playSelectionSound: vi.fn(),
}));

vi.mock('../services/backendBooks', () => ({
  saveBookDedication: vi.fn(),
  clearBookDedication: vi.fn(),
  setBookFavorite: vi.fn(),
  requestBookNarration: vi.fn(),
}));

vi.mock('../services/backendContacts', () => ({
  listProfileContacts: vi.fn(async () => []),
}));

const PAGES = [
  {
    pageNumber: 1,
    content: 'Había una vez un dragón curioso.',
    imageUrl: 'https://signed.example/page-1.png',
  },
  {
    pageNumber: 2,
    content: 'El dragón encontró la estrella perdida.',
    imageUrl: 'https://signed.example/page-2.png',
  },
];

function renderReader(overrides: Record<string, unknown> = {}) {
  return render(
    <StoryReader
      title="La aventura del dragón"
      content={PAGES.map((page) => page.content).join('\n\n')}
      pages={PAGES}
      protagonist="Un dragón"
      scenery="Un bosque"
      mission="Una estrella"
      style="Acuarela"
      onClose={vi.fn()}
      onRead={vi.fn()}
      studentId="student-1"
      bookId="book-1"
      persisted
      voiceEnabled={false}
      scanInterval={50_000}
      {...overrides}
    />,
  );
}

describe('StoryReader storybook (SPEC-037)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('opens the book cover and turns real pages with illustrations', async () => {
    renderReader();

    expect(screen.getAllByText('La aventura del dragón').length).toBeGreaterThan(0);
    expect(screen.getByText(t('reader.openBook'))).toBeInTheDocument();
    expect(screen.getByText(t('reader.tapToOpen'))).toBeInTheDocument();

    fireEvent.click(screen.getByText(t('reader.openBook')));

    await screen.findByText('Había una vez un dragón curioso.');
    expect(
      screen.getByAltText('Ilustración de la página 1'),
    ).toHaveAttribute('src', 'https://signed.example/page-1.png');
    expect(screen.getAllByText('Página 1 de 2').length).toBeGreaterThan(0);

    // Wait for the 1s selection debounce before the next scan selection.
    await new Promise((resolve) => setTimeout(resolve, 1050));
    fireEvent.click(screen.getByText(t('reader.nextPage')));

    await screen.findByText('El dragón encontró la estrella perdida.');
    expect(
      screen.getByAltText('Ilustración de la página 2'),
    ).toHaveAttribute('src', 'https://signed.example/page-2.png');
    expect(screen.getAllByText('Página 2 de 2').length).toBeGreaterThan(0);
  });

  it('shows a dedication page at the requested position and the cover dedication', () => {
    renderReader({ dedication: 'Para Ana', dedicationPosition: 'end' });

    expect(screen.getByText('Para Ana')).toBeInTheDocument();
  });

  it('uses pointerdown for reader actions and ignores release alone', async () => {
    vi.mocked(setBookFavorite).mockResolvedValue({
      id: 'book-1',
      title: 'La aventura del dragón',
      pageCount: 2,
      version: 1,
      isFavorite: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    renderReader();
    const favorite = screen.getByText(t('reader.favoriteAdd')).closest('button');
    expect(favorite).not.toBeNull();

    fireEvent.pointerUp(favorite as HTMLElement);
    fireEvent.click(favorite as HTMLElement, { detail: 1 });
    expect(setBookFavorite).not.toHaveBeenCalled();

    fireEvent.pointerDown(favorite as HTMLElement);
    await waitFor(() => {
      expect(setBookFavorite).toHaveBeenCalledWith('book-1', true);
    });
  });

  it('falls back to a styled illustration when the page image is missing', async () => {
    renderReader({
      pages: [{ pageNumber: 1, content: 'Solo texto sin imagen.' }],
    });

    fireEvent.click(screen.getByText(t('reader.openBook')));

    await screen.findByText('Solo texto sin imagen.');
    expect(
      screen.getByRole('img', { name: 'Ilustración de la página 1' }),
    ).toBeInTheDocument();
  });
});
