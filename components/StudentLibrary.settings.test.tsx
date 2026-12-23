import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import StudentLibrary from './StudentLibrary';

vi.mock('../utils/speech', () => ({
  speak: vi.fn(),
  speakOption: vi.fn(),
  stopSpeaking: vi.fn(),
  pauseSpeaking: vi.fn(),
  resumeSpeaking: vi.fn(),
}));

vi.mock('../services/backendBooks', () => ({
  listStudentBooks: vi.fn(async () => [
    {
      id: 'book-1',
      title: 'Cuento guardado',
      createdAt: '2026-01-01T00:00:00.000Z',
      isFavorite: false,
    },
  ]),
  getStudentBook: vi.fn(),
}));

vi.mock('../services/backendDesigns', () => ({
  listStudentDesigns: vi.fn(async () => []),
  getStudentDesign: vi.fn(),
  designSummaryToStory: vi.fn(),
  designDetailToStory: vi.fn(),
}));

vi.mock('../services/backendPresentations', () => ({
  listStudentPresentations: vi.fn(async () => []),
  getStudentPresentation: vi.fn(),
  presentationSummaryToStory: vi.fn(),
  presentationDetailToStory: vi.fn(),
}));

vi.mock('../services/backendCommunications', () => ({
  listStudentCommunications: vi.fn(async () => []),
  getStudentCommunication: vi.fn(),
  communicationSummaryToStory: vi.fn(),
  communicationDetailToStory: vi.fn(),
}));

describe('StudentLibrary columns (SPEC-035)', () => {
  it('uses the profile column count for the library grid', async () => {
    render(
      <StudentLibrary
        studentId="student-1"
        studentName="Ana"
        scanColumns={3}
        onSelectStory={vi.fn()}
        onBack={vi.fn()}
      />,
    );

    await screen.findAllByText('Cuento guardado');
    const tile = screen
      .getAllByText('Cuento guardado')
      .map((node) => node.closest('[data-option]'))
      .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement);
    const grid = tile?.parentElement;

    expect(grid).toBeInstanceOf(HTMLElement);
    expect((grid as HTMLElement).className).toContain('md:grid-cols-3');
  });
});
