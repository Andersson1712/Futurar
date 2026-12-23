import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StoryReader from './StoryReader';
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
      persisted
      voiceEnabled={false}
      scanInterval={50_000}
      {...overrides}
    />,
  );
}

describe('StoryReader storybook (SPEC-037, S4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('offers only Salir, Abrir libro and Leer cuento en voz alta', () => {
    renderReader();

    expect(screen.getByText(t('reader.openBook'))).toBeInTheDocument();
    expect(screen.getByText(t('reader.read'))).toBeInTheDocument();
    expect(screen.getByText(t('reader.exit'))).toBeInTheDocument();

    expect(screen.queryByText(t('reader.save'))).not.toBeInTheDocument();
    expect(screen.queryByText(t('reader.dedication'))).not.toBeInTheDocument();
    expect(screen.queryByText(t('reader.favoriteAdd'))).not.toBeInTheDocument();
    expect(screen.queryByText(t('reader.nextPage'))).not.toBeInTheDocument();
    expect(screen.queryByText(t('reader.prevPage'))).not.toBeInTheDocument();
    expect(screen.queryByText(t('reader.other'))).not.toBeInTheDocument();
  });

  it('opens the book cover and shows the first page with its illustration', async () => {
    renderReader();

    expect(screen.getAllByText('La aventura del dragón').length).toBeGreaterThan(0);
    expect(screen.getByText(t('reader.tapToOpen'))).toBeInTheDocument();

    fireEvent.click(screen.getByText(t('reader.openBook')));

    await waitFor(() => {
      expect(document.querySelector('.storybook-text')?.textContent).toContain(
        'Había una vez un dragón curioso.',
      );
    });
    expect(
      screen.getByAltText('Ilustración de la página 1'),
    ).toHaveAttribute('src', 'https://signed.example/page-1.png');
    expect(screen.getAllByText('Página 1 de 2').length).toBeGreaterThan(0);
    expect(screen.queryByText(t('reader.nextPage'))).not.toBeInTheDocument();
  });

  it('shows a dedication page at the requested position and the cover dedication', async () => {
    const endView = renderReader({
      dedication: 'Para Ana',
      dedicationPosition: 'end',
    });

    expect(screen.getByText('Para Ana')).toBeInTheDocument();
    endView.unmount();

    renderReader({ dedication: 'Para Ana', dedicationPosition: 'start' });
    fireEvent.click(screen.getByText(t('reader.openBook')));

    expect(await screen.findAllByText('Para Ana')).not.toHaveLength(0);
    expect(
      screen.getAllByText(t('reader.dedicationTitle')).length,
    ).toBeGreaterThan(0);
  });

  it('uses pointerdown for reader actions and ignores release alone', async () => {
    const onRead = vi.fn();
    renderReader({ bookId: undefined, onRead });
    const readAction = screen.getByText(t('reader.read')).closest('button');
    expect(readAction).not.toBeNull();

    fireEvent.pointerUp(readAction as HTMLElement);
    fireEvent.click(readAction as HTMLElement, { detail: 1 });
    expect(onRead).not.toHaveBeenCalled();

    fireEvent.pointerDown(readAction as HTMLElement);
    await waitFor(() => {
      expect(onRead).toHaveBeenCalledTimes(1);
    });
  });

  it('falls back to a styled illustration when the page image is missing', async () => {
    renderReader({
      pages: [{ pageNumber: 1, content: 'Solo texto sin imagen.' }],
    });

    fireEvent.click(screen.getByText(t('reader.openBook')));

    await waitFor(() => {
      expect(document.querySelector('.storybook-text')?.textContent).toContain(
        'Solo texto sin imagen.',
      );
    });
    expect(
      screen.getByRole('img', { name: 'Ilustración de la página 1' }),
    ).toBeInTheDocument();
  });
});
