import { fireEvent, render, screen } from '@testing-library/react';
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

function renderReader(overrides: Record<string, unknown> = {}) {
  return render(
    <StoryReader
      title="La aventura del dragón"
      content={'CAPÍTULO 1\nHabía una vez un dragón curioso que buscaba una estrella.'}
      protagonist="Un dragón"
      scenery="Un bosque"
      mission="Una estrella"
      style="Acuarela"
      onClose={vi.fn()}
      onRead={vi.fn()}
      bookId="book-1"
      persisted
      voiceEnabled={false}
      scanInterval={50_000}
      {...overrides}
    />,
  );
}

describe('StoryReader dedication page (SPEC-022)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the dedication at the end on the cover', () => {
    renderReader({ dedication: 'Para Ana', dedicationPosition: 'end' });

    expect(screen.getByText('Para Ana')).toBeInTheDocument();
  });

  it('opens a dedicated story on its dedication page first', () => {
    renderReader({ dedication: 'Para Ana', dedicationPosition: 'start' });

    fireEvent.click(screen.getByText(t('reader.openBook')));

    expect(screen.getAllByText('Para Ana').length).toBeGreaterThan(0);
    expect(screen.getAllByText(t('reader.dedicationTitle')).length).toBeGreaterThan(0);
  });

  it('does not expose dedication or favorite actions in the reader', () => {
    renderReader();

    expect(screen.queryByText(t('reader.dedication'))).not.toBeInTheDocument();
    expect(screen.queryByText(t('reader.favoriteAdd'))).not.toBeInTheDocument();
    expect(screen.queryByText(t('reader.save'))).not.toBeInTheDocument();
  });
});
