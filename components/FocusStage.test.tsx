import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FocusStage from './FocusStage';
import { speakOption } from '../utils/speech';
import { ScanSettingsProvider } from '../contexts/ScanSettingsContext';
import type { ScanOption } from '../types';

vi.mock('../utils/speech', () => ({
  speakOption: vi.fn(),
  stopSpeaking: vi.fn(),
  pauseSpeaking: vi.fn(),
  resumeSpeaking: vi.fn(),
}));

vi.mock('../utils/audio', () => ({
  playSelectionSound: vi.fn(),
}));

const OPTIONS: ScanOption[] = [
  { id: 'a', label: 'Opción A', icon: 'star' },
  { id: 'b', label: 'Opción B', icon: 'bolt' },
];

function optionElement(label: string): HTMLElement {
  const element = screen
    .getAllByText(label)
    .map((node) => node.closest('[data-option]'))
    .find((candidate): candidate is HTMLElement => candidate instanceof HTMLElement);

  if (!element) {
    throw new Error(`Option ${label} not found`);
  }

  return element;
}

function renderStage(
  props: Partial<React.ComponentProps<typeof FocusStage>> = {},
) {
  return render(
    <FocusStage
      options={OPTIONS}
      onSelect={vi.fn()}
      mapTitle="Opciones"
      stepLabel="Paso"
      scanInterval={1000}
      {...props}
    />,
  );
}

describe('FocusStage (SPEC-011)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('selects the pressed option on pointerdown even when another is focused', () => {
    const onSelect = vi.fn();
    renderStage({ onSelect });

    // The scan focus starts on A; pressing B must win immediately.
    fireEvent.pointerDown(optionElement('Opción B'));

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(OPTIONS[1]);
  });

  it('never selects on release alone', () => {
    const onSelect = vi.fn();
    renderStage({ onSelect });

    fireEvent.pointerUp(optionElement('Opción B'));
    fireEvent.click(optionElement('Opción B'));

    expect(onSelect).not.toHaveBeenCalled();
  });

  it('ignores double activation from the synthetic click after pointerdown', () => {
    const onSelect = vi.fn();
    renderStage({ onSelect });

    const optionB = optionElement('Opción B');
    fireEvent.pointerDown(optionB);
    fireEvent.click(optionB);

    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('still selects the scan-focused option with Space', () => {
    const onSelect = vi.fn();
    renderStage({ onSelect });

    fireEvent.keyDown(window, { code: 'Space' });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(OPTIONS[0]);
  });

  it('pauses the scan timer while a selection is in flight', () => {
    const onSelect = vi.fn();
    renderStage({ onSelect });

    fireEvent.pointerDown(optionElement('Opción B'));
    expect(onSelect).toHaveBeenCalledTimes(1);

    // The interval is cancelled during the selection lock, so no new focus
    // activation can fire while the UI reacts.
    fireEvent.keyDown(window, { code: 'Space' });
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('falls back to the focused option when pressing outside the options', () => {
    const onSelect = vi.fn();
    renderStage({ onSelect });

    fireEvent.pointerDown(document.body);

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(OPTIONS[0]);
  });

  it('ignores input while paused', () => {
    const onSelect = vi.fn();
    renderStage({ onSelect, isPaused: true });

    fireEvent.pointerDown(optionElement('Opción B'));
    fireEvent.pointerDown(document.body);
    fireEvent.keyDown(window, { code: 'Space' });

    expect(onSelect).not.toHaveBeenCalled();
  });

  it('does not auto-advance when sweeping is disabled', () => {
    const onSelect = vi.fn();
    render(
      <ScanSettingsProvider initialSettings={{ sweepEnabled: false }}>
        <FocusStage
          options={OPTIONS}
          onSelect={onSelect}
          mapTitle="Opciones"
          stepLabel="Paso"
          scanInterval={1000}
        />
      </ScanSettingsProvider>,
    );

    vi.advanceTimersByTime(3000);
    fireEvent.keyDown(window, { code: 'Space' });

    expect(onSelect).toHaveBeenCalledWith(OPTIONS[0]);
  });

  it('does not auto-advance in mouse or touch modes', () => {
    const mouseSelect = vi.fn();
    render(
      <ScanSettingsProvider initialSettings={{ inputMode: 'mouse' }}>
        <FocusStage
          options={OPTIONS}
          onSelect={mouseSelect}
          mapTitle="Opciones"
          stepLabel="Paso"
          scanInterval={1000}
        />
      </ScanSettingsProvider>,
    );

    vi.advanceTimersByTime(3000);
    fireEvent.keyDown(window, { code: 'Space' });
    expect(mouseSelect).toHaveBeenCalledWith(OPTIONS[0]);
  });

  it('advances the spotlight in scan order and keeps the active tile marked', () => {
    renderStage();

    expect(screen.getByText('Opción 1 de 2')).toBeInTheDocument();
    expect(optionElement('Opción A').dataset.active).toBe('true');

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByText('Opción 2 de 2')).toBeInTheDocument();
    expect(optionElement('Opción B').dataset.active).toBe('true');
    expect(optionElement('Opción A').dataset.active).toBe('false');
  });

  it('uses the configured column count on the numbered option map', () => {
    const { rerender } = renderStage({ columns: 1 });
    expect(optionElement('Opción A').parentElement?.className).toContain('grid-cols-1');

    rerender(
      <FocusStage
        options={OPTIONS}
        onSelect={vi.fn()}
        mapTitle="Opciones"
        stepLabel="Paso"
        columns={3}
        scanInterval={1000}
      />,
    );
    expect(optionElement('Opción A').parentElement?.className).toContain('md:grid-cols-3');

    rerender(
      <FocusStage
        options={OPTIONS}
        onSelect={vi.fn()}
        mapTitle="Opciones"
        stepLabel="Paso"
        columns={4}
        scanInterval={1000}
      />,
    );
    expect(optionElement('Opción A').parentElement?.className).toContain('lg:grid-cols-4');
  });

  it('shows the empty state instead of tiles when there are no options', () => {
    renderStage({ options: [], emptyTitle: 'No hay módulos habilitados' });

    expect(screen.getByRole('status')).toHaveTextContent('No hay módulos habilitados');
    expect(document.querySelector('[data-option]')).toBeNull();
  });
  it('keeps the scan focus and voice when the parent recreates the options array', () => {
    const onSelect = vi.fn();
    const { rerender } = renderStage({ onSelect });
    const speakMock = vi.mocked(speakOption);

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText('Opción 2 de 2')).toBeInTheDocument();
    speakMock.mockClear();

    rerender(
      <FocusStage
        options={OPTIONS.map((option) => ({ ...option }))}
        onSelect={onSelect}
        mapTitle="Opciones"
        stepLabel="Paso"
        scanInterval={1000}
      />,
    );

    expect(screen.getByText('Opción 2 de 2')).toBeInTheDocument();
    expect(optionElement('Opción B').dataset.active).toBe('true');
    expect(speakMock).not.toHaveBeenCalled();
  });
});

