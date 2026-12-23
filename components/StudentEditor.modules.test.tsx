import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import StudentEditor from './StudentEditor';
import { t } from '../utils/messages';

function checkboxFor(label: string): HTMLInputElement {
  const input = screen
    .getByText(label)
    .closest('label')
    ?.querySelector('input[type="checkbox"]');

  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`Checkbox for ${label} not found`);
  }

  return input;
}

describe('StudentEditor module toggles (SPEC-035)', () => {
  it('defaults all five modules to enabled for a new student', () => {
    render(
      <StudentEditor
        student={null}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        iconOptions={['face']}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Accesibilidad' }));

    expect(checkboxFor(t('editor.moduleCreate'))).toBeChecked();
    expect(checkboxFor(t('editor.moduleLibrary'))).toBeChecked();
    expect(checkboxFor(t('editor.moduleDesign'))).toBeChecked();
    expect(checkboxFor(t('editor.modulePresentation'))).toBeChecked();
    expect(checkboxFor(t('editor.moduleCommunication'))).toBeChecked();
  });

  it('reflects saved presentation and communication toggles', () => {
    render(
      <StudentEditor
        student={{
          id: 'student-1',
          teacher_id: 'teacher-1',
          name: 'Ana',
          age: null,
          birthdate: null,
          avatar_icon: 'person',
          notes: null,
          is_active: true,
          created_at: null,
          updated_at: null,
          student_settings: {
            id: 'settings-1',
            student_id: 'student-1',
            content_filter_level: null,
            max_stories_per_day: null,
            preferred_protagonists: null,
            preferred_sceneries: null,
            preferred_styles: null,
            theme: null,
            updated_at: null,
            scan_interval: 3000,
            scan_columns: 2,
            voice_feedback: true,
            sound_enabled: true,
            sweep_enabled: true,
            input_mode: 'scan',
            line_height: 'normal',
            bold_titles: false,
            uppercase: false,
            voice_gender: 'auto',
            font_size: 'normal',
            modules: {
              create: true,
              library: true,
              design: true,
              presentation: false,
              communication: false,
            },
            book_story_size: 'medium',
            book_audience: 'child',
            book_reading_speed: 'normal',
          },
        }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        iconOptions={['face']}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Accesibilidad' }));

    expect(checkboxFor(t('editor.modulePresentation'))).not.toBeChecked();
    expect(checkboxFor(t('editor.moduleCommunication'))).not.toBeChecked();
  });
});

describe('StudentEditor book complexity values', () => {
  const STUDENT = {
    id: 'student-1',
    teacher_id: 'teacher-1',
    name: 'Ana',
    age: null,
    birthdate: null,
    avatar_icon: 'person',
    notes: null,
    is_active: true,
    created_at: null,
    updated_at: null,
    student_settings: {
      id: 'settings-1',
      student_id: 'student-1',
      content_filter_level: null,
      max_stories_per_day: null,
      preferred_protagonists: null,
      preferred_sceneries: null,
      preferred_styles: null,
      theme: null,
      updated_at: null,
      scan_interval: 3000,
      scan_columns: 2,
      voice_feedback: true,
      sound_enabled: true,
      sweep_enabled: true,
      input_mode: 'scan',
      line_height: 'normal',
      bold_titles: false,
      uppercase: false,
      voice_gender: 'auto',
      font_size: 'normal',
      modules: {
        create: true,
        library: true,
        design: true,
        presentation: true,
        communication: true,
      },
      book_story_size: 'medium',
      book_audience: 'child',
    },
  } as const;

  it.each([
    ['Largo', 'large'],
    ['Corto', 'small'],
  ])('saves the backend story size for %s', (label, expected) => {
    const onSave = vi.fn();
    render(
      <StudentEditor
        student={STUDENT as never}
        onSave={onSave}
        onCancel={vi.fn()}
        iconOptions={['face']}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Accesibilidad' }));
    fireEvent.click(screen.getByRole('button', { name: label }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar Cambios/ }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][1]).toMatchObject({
      book_story_size: expected,
    });
  });
});
