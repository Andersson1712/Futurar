import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StoryDetails from './StoryDetails';
import { ScanSettingsProvider } from '../contexts/ScanSettingsContext';
import { generateStoryPDF } from '../utils/pdfGenerator';
import { saveBookDedication, setBookFavorite } from '../services/backendBooks';
import { t } from '../utils/messages';
import type { Story } from '../types/database';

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

vi.mock('../utils/pdfGenerator', () => ({
  generateStoryPDF: vi.fn(),
}));

vi.mock('../services/backendBooks', () => ({
  saveBookDedication: vi.fn(),
  clearBookDedication: vi.fn(),
  setBookFavorite: vi.fn(),
}));

vi.mock('../services/backendContacts', () => ({
  listProfileContacts: vi.fn(async () => [
    {
      id: 'contact-1',
      profileId: 'student-1',
      name: 'Ana',
      relationship: 'mamá',
      dedicationReason: 'su cumpleaños',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ]),
}));

const STORY: Story = {
  id: 'book-1',
  title: 'La aventura del dragón',
  content: 'Había una vez un dragón.\n\nVolvió al bosque.',
  pages: [
    {
      pageNumber: 1,
      content: 'Había una vez un dragón.',
      imageUrl: 'https://signed.example/page-1.png',
    },
    {
      pageNumber: 2,
      content: 'Volvió al bosque.',
      imageUrl: 'https://signed.example/page-2.png',
    },
  ],
  protagonist: 'Un dragón',
  scenery: 'Un bosque',
  mission: 'Encontrar la estrella',
  style: 'Acuarela',
  image_url: null,
  student_id: 'student-1',
  type: 'story',
  created_at: '2026-01-01T00:00:00.000Z',
  is_favorite: false,
  dedication_to: null,
  dedication_reason: null,
  dedication_position: null,
};

function renderDetails(overrides: Partial<React.ComponentProps<typeof StoryDetails>> = {}) {
  const onRead = vi.fn();
  const onDedicationChange = vi.fn();
  const view = render(
    <ScanSettingsProvider>
      <StoryDetails
        story={STORY}
        persisted
        bookId="book-1"
        studentId="student-1"
        onBack={vi.fn()}
        onRead={onRead}
        onGoMenu={vi.fn()}
        voiceEnabled={false}
        soundEnabled={false}
        scanInterval={50_000}
        onDedicationChange={onDedicationChange}
        {...overrides}
      />
    </ScanSettingsProvider>,
  );

  return { onRead, onDedicationChange, ...view };
}

function optionElement(container: HTMLElement, id: string): HTMLElement {
  const element = container.querySelector(`[data-option="${id}"]`);
  if (!(element instanceof HTMLElement)) {
    throw new Error(`Option ${id} not found`);
  }
  return element;
}

describe('StoryDetails scanning and PDF dedication choice (SPEC-037)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(generateStoryPDF).mockResolvedValue(undefined);
  });

  it('renders the detail actions through the scanning surface', () => {
    const { container, onRead } = renderDetails();

    expect(optionElement(container, 'read')).toBeInTheDocument();
    expect(optionElement(container, 'pdf')).toBeInTheDocument();
    expect(optionElement(container, 'epub')).toBeInTheDocument();
    expect(container.querySelector('[data-option="save"]')).toBeNull();
    expect(optionElement(container, 'favorite')).toBeInTheDocument();
    expect(optionElement(container, 'back')).toBeInTheDocument();
    expect(optionElement(container, 'menu')).toBeInTheDocument();

    fireEvent.pointerDown(optionElement(container, 'read'));
    expect(onRead).toHaveBeenCalledTimes(1);
  });

  it('replaces Guardar with Marcar como favorito and toggles it', async () => {
    vi.mocked(setBookFavorite).mockResolvedValue({
      id: 'book-1',
      title: STORY.title,
      pageCount: 2,
      version: 1,
      isFavorite: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const onFavoriteChange = vi.fn();

    const { container } = renderDetails({ onFavoriteChange, isFavorite: false });

    expect(screen.queryByText('Guardar')).not.toBeInTheDocument();
    expect(optionElement(container, 'favorite').textContent).toContain(
      t('reader.favoriteAdd'),
    );

    fireEvent.pointerDown(optionElement(container, 'favorite'));

    await waitFor(() => {
      expect(setBookFavorite).toHaveBeenCalledWith('book-1', true);
    });
    expect(onFavoriteChange).toHaveBeenCalledWith(true);
    await waitFor(() => {
      expect(optionElement(container, 'favorite').textContent).toContain(
        t('reader.favoriteRemove'),
      );
    });
  });

  it('does not offer favorite for items that are not books', () => {
    const { container } = renderDetails({ bookId: undefined, designId: 'design-1' });

    expect(container.querySelector('[data-option="favorite"]')).toBeNull();
    expect(container.querySelector('[data-option="save"]')).toBeNull();
  });

  it('asks whether the PDF carries a dedication and downloads without one', async () => {
    const { container } = renderDetails();

    fireEvent.pointerDown(optionElement(container, 'pdf'));
    const dialog = await screen.findByRole('dialog', { name: 'Descargar PDF' });
    expect(
      within(dialog).getByText(t('reader.pdfChoiceQuestion')),
    ).toBeInTheDocument();

    fireEvent.click(within(dialog).getByText(t('reader.pdfNoDedicationOption')));

    await waitFor(() => {
      expect(generateStoryPDF).toHaveBeenCalledWith(
        expect.objectContaining({
          pages: STORY.pages,
          dedication: undefined,
          title: STORY.title,
        }),
      );
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps focus in the dedication fields while typing and saves before downloading', async () => {
    vi.mocked(saveBookDedication).mockResolvedValue({
      id: 'book-1',
      title: STORY.title,
      pages: [],
      totalPages: 2,
      protagonist: STORY.protagonist,
      scenery: STORY.scenery,
      mission: STORY.mission,
      style: STORY.style,
      version: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      dedicationTo: 'Ana',
      dedicationReason: 'su cumpleaños',
      dedicationPosition: 'start',
    });

    const { container, onDedicationChange } = renderDetails();

    fireEvent.pointerDown(optionElement(container, 'pdf'));
    const choice = await screen.findByRole('dialog', { name: 'Descargar PDF' });
    fireEvent.click(within(choice).getByText(t('reader.pdfDedicatedOption')));

    const form = await screen.findByRole('dialog', { name: 'Agregar Dedicatoria' });
    const nameInput = within(form).getByLabelText(
      t('reader.dedicationName'),
    ) as HTMLInputElement;
    expect(document.activeElement).toBe(nameInput);

    for (const partial of ['A', 'An', 'Ana']) {
      fireEvent.change(nameInput, { target: { value: partial } });
      expect(document.activeElement).toBe(nameInput);
    }

    fireEvent.click(within(form).getByText('Ana · mamá'));
    expect(nameInput.value).toBe('Ana');

    const reasonInput = within(form).getByLabelText(
      t('reader.dedicationReason'),
    ) as HTMLTextAreaElement;
    reasonInput.focus();
    for (const partial of ['s', 'su', 'su cumpleaños']) {
      fireEvent.change(reasonInput, { target: { value: partial } });
      expect(document.activeElement).toBe(reasonInput);
    }

    fireEvent.click(
      within(form).getByRole('button', { name: /Descargar PDF/i }),
    );

    await waitFor(() => {
      expect(saveBookDedication).toHaveBeenCalledWith('book-1', {
        to: 'Ana',
        reason: 'su cumpleaños',
        position: 'start',
      });
      expect(generateStoryPDF).toHaveBeenCalledWith(
        expect.objectContaining({
          pages: STORY.pages,
          dedication: {
            text: 'Para Ana: su cumpleaños',
            position: 'start',
          },
        }),
      );
    });
    expect(onDedicationChange).toHaveBeenCalledWith({
      text: 'Para Ana: su cumpleaños',
      position: 'start',
    });
  });

  it('pauses background scanning while the dedication dialog is open', async () => {
    const { container, onRead } = renderDetails();

    fireEvent.pointerDown(optionElement(container, 'pdf'));
    await screen.findByRole('dialog', { name: 'Descargar PDF' });

    fireEvent.keyDown(window, { code: 'Space' });
    expect(onRead).not.toHaveBeenCalled();
  });
});
