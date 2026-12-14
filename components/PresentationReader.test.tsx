import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PresentationReader } from './PresentationReader';
import type { PresentationSlidePayload } from '../services/backendPresentations';

const speak = vi.fn();
const stopSpeaking = vi.fn();

vi.mock('../utils/speech', () => ({
    speak: (...args: unknown[]) => speak(...args),
    stopSpeaking: () => stopSpeaking(),
    speakOption: vi.fn(),
}));

vi.mock('../utils/audio', () => ({
    playSelectionSound: vi.fn(),
}));

const SLIDES: PresentationSlidePayload[] = [
    { slideNumber: 1, title: 'Portada', bullets: ['Los volcanes'] },
    { slideNumber: 2, title: 'Como son', bullets: ['Conos', 'Lava'] },
    { slideNumber: 3, title: 'Cierre', bullets: ['Gracias'] },
];

describe('PresentationReader', () => {
    beforeEach(() => {
        speak.mockClear();
        stopSpeaking.mockClear();
    });

    it('shows the first slide with a spoken and visible page indicator', () => {
        render(<PresentationReader title="Volcanes" slides={SLIDES} onClose={vi.fn()} />);

        expect(screen.getByTestId('presentation-page')).toHaveTextContent('Página 1 de 3');
        expect(screen.getByRole('heading', { name: 'Portada' })).toBeInTheDocument();
        expect(screen.getByText('Los volcanes')).toBeInTheDocument();
    });

    it('walks forward and back one slide at a time', async () => {
        const user = userEvent.setup();
        render(<PresentationReader title="Volcanes" slides={SLIDES} onClose={vi.fn()} />);

        await user.click(screen.getByRole('button', { name: /Siguiente/ }));
        expect(screen.getByTestId('presentation-page')).toHaveTextContent('Página 2 de 3');
        expect(screen.getByText('Lava')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: /Anterior/ }));
        expect(screen.getByTestId('presentation-page')).toHaveTextContent('Página 1 de 3');
    });

    it('disables previous on the first slide and next on the last one', async () => {
        const user = userEvent.setup();
        render(<PresentationReader title="Volcanes" slides={SLIDES} onClose={vi.fn()} />);

        expect(screen.getByRole('button', { name: /Anterior/ })).toBeDisabled();

        await user.click(screen.getByRole('button', { name: /Siguiente/ }));
        await user.click(screen.getByRole('button', { name: /Siguiente/ }));

        expect(screen.getByTestId('presentation-page')).toHaveTextContent('Página 3 de 3');
        expect(screen.getByRole('button', { name: /Siguiente/ })).toBeDisabled();
    });

    it('reads the current slide only when voice is enabled', async () => {
        const user = userEvent.setup();
        const { rerender } = render(
            <PresentationReader title="Volcanes" slides={SLIDES} onClose={vi.fn()} />,
        );

        await user.click(screen.getByRole('button', { name: /Siguiente/ }));
        expect(speak).not.toHaveBeenCalled();

        rerender(
            <PresentationReader title="Volcanes" slides={SLIDES} onClose={vi.fn()} voiceEnabled />,
        );

        // No autoplay: mounting or flipping voice on stays silent.
        expect(speak).not.toHaveBeenCalled();

        await user.click(screen.getByRole('button', { name: /Escuchar/ }));
        expect(speak).toHaveBeenCalledWith('Como son. Conos. Lava');
    });

    it('closes through the close action', async () => {
        const user = userEvent.setup();
        const onClose = vi.fn();
        render(<PresentationReader title="Volcanes" slides={SLIDES} onClose={onClose} />);

        await user.click(screen.getByRole('button', { name: /Cerrar/ }));

        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
