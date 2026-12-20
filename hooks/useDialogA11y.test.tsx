import { fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useDialogA11y } from './useDialogA11y';

function TestDialog({ onClose = vi.fn() }: { onClose?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useDialogA11y(ref, true, onClose);

  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label="Prueba">
      <button>Primero</button>
      <button>Segundo</button>
    </div>
  );
}

describe('useDialogA11y (SPEC-016)', () => {
  it('moves focus into the dialog on mount', () => {
    render(<TestDialog />);

    expect(document.activeElement).toBe(screen.getByText('Primero'));
  });

  it('traps Tab and Shift+Tab inside the dialog', () => {
    render(<TestDialog />);

    const first = screen.getByText('Primero');
    const second = screen.getByText('Segundo');

    second.focus();
    fireEvent.keyDown(second, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(second);
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(<TestDialog onClose={onClose} />);

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('restores focus when the dialog unmounts', () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'Abrir';
    document.body.appendChild(trigger);
    trigger.focus();

    const { unmount } = render(<TestDialog />);
    expect(document.activeElement).toBe(screen.getByText('Primero'));

    unmount();
    expect(document.activeElement).toBe(trigger);

    trigger.remove();
  });

  it('keeps focus in a text field when the dialog re-renders with an inline onClose', () => {
    function TypingDialog({ text }: { text: string }) {
      const ref = useRef<HTMLDivElement>(null);

      useDialogA11y(ref, true, () => undefined);

      return (
        <div ref={ref} role="dialog" aria-modal="true" aria-label="Prueba">
          <button>Cerrar</button>
          <textarea aria-label="Mensaje" defaultValue={text} />
        </div>
      );
    }

    const { rerender } = render(<TypingDialog text="H" />);
    const textarea = screen.getByLabelText('Mensaje') as HTMLTextAreaElement;
    textarea.focus();

    rerender(<TypingDialog text="Ho" />);
    expect(document.activeElement).toBe(textarea);

    rerender(<TypingDialog text="Hol" />);
    expect(document.activeElement).toBe(textarea);
  });

  it('focuses the configured initial element when the dialog opens', () => {
    function FocusDialog() {
      const ref = useRef<HTMLDivElement>(null);
      const textareaRef = useRef<HTMLTextAreaElement>(null);

      useDialogA11y(ref, true, () => undefined, {
        initialFocusRef: textareaRef,
      });

      return (
        <div ref={ref} role="dialog" aria-modal="true" aria-label="Prueba">
          <button>Cerrar</button>
          <textarea ref={textareaRef} aria-label="Mensaje" />
        </div>
      );
    }

    render(<FocusDialog />);

    expect(document.activeElement).toBe(screen.getByLabelText('Mensaje'));
  });
});
