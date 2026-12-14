import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PresentationSlidePayload } from '../services/backendPresentations';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { playSelectionSound } from '../utils/audio';
import { speak, stopSpeaking } from '../utils/speech';
import { t } from '../utils/messages';

type PresentationReaderProps = {
    title: string;
    slides: PresentationSlidePayload[];
    onClose: () => void;
    voiceEnabled?: boolean;
    onRead?: (text: string) => void;
    initialSlide?: number;
};

/**
 * SPEC-029B: slide-by-slide reader. One slide at a time, explicit previous and
 * next actions, a visible and spoken `Página X de Y` indicator, no autoplay and
 * no automatic movement. Targets stay at or above 44px for switch scanning.
 */
export function PresentationReader({
    title,
    slides,
    onClose,
    voiceEnabled = false,
    onRead,
    initialSlide = 0,
}: PresentationReaderProps) {
    const dialogRef = useRef<HTMLElement>(null);
    const nextRef = useRef<HTMLButtonElement>(null);
    const [index, setIndex] = useState(() =>
        Math.min(Math.max(initialSlide, 0), Math.max(slides.length - 1, 0)),
    );

    const total = slides.length;
    const slide = slides[index];

    useDialogA11y(dialogRef, true, onClose);

    useEffect(() => {
        nextRef.current?.focus();
    }, []);

    const slideText = useMemo(() => {
        if (!slide) return '';
        return [slide.title, ...slide.bullets].join('. ');
    }, [slide]);

    const announce = useCallback(
        (nextIndex: number) => {
            const nextSlide = slides[nextIndex];
            if (!nextSlide) return;

            const page = t('presentation.page', {
                current: nextIndex + 1,
                total,
            });
            const text = [page, nextSlide.title, ...nextSlide.bullets].join('. ');

            onRead?.(text);
            if (voiceEnabled) speak(text);
        },
        [onRead, slides, total, voiceEnabled],
    );

    const goTo = useCallback(
        (nextIndex: number) => {
            const clamped = Math.min(Math.max(nextIndex, 0), total - 1);

            if (clamped === index) return;

            playSelectionSound();
            setIndex(clamped);
            announce(clamped);
        },
        [announce, index, total],
    );

    useEffect(() => () => stopSpeaking(), []);

    if (!slide) {
        return (
            <section className="reader" role="dialog" aria-modal="true" aria-label={title}>
                <p>{t('presentation.page', { current: 0, total: 0 })}</p>
                <button type="button" className="access-button" data-option onClick={onClose}>
                    {t('presentation.close')}
                </button>
            </section>
        );
    }

    const isFirst = index === 0;
    const isLast = index === total - 1;

    return (
        <section
            className="reader presentation-reader"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            ref={dialogRef}
        >
            <header className="reader-header">
                <h2>{title}</h2>
                <p className="presentation-page" aria-live="polite" data-testid="presentation-page">
                    {t('presentation.page', { current: index + 1, total })}
                </p>
            </header>

            <article className="presentation-slide">
                <h3>{slide.title}</h3>
                <ul>
                    {slide.bullets.map((bullet) => (
                        <li key={bullet}>{bullet}</li>
                    ))}
                </ul>
            </article>

            <div className="reader-actions">
                <button
                    type="button"
                    className="access-button"
                    data-option
                    onClick={() => goTo(index - 1)}
                    disabled={isFirst}
                    aria-label={`${t('presentation.previous')}. ${t('presentation.previousHint')}`}
                >
                    {t('presentation.previous')}
                </button>

                <button
                    type="button"
                    className="access-button"
                    data-option
                    onClick={() => {
                        playSelectionSound();
                        onRead?.(slideText);
                        if (voiceEnabled) speak(slideText);
                    }}
                    aria-label={`${t('presentation.listen')}. ${t('presentation.listenHint')}`}
                >
                    {t('presentation.listen')}
                </button>

                <button
                    type="button"
                    className="access-button"
                    data-option
                    ref={nextRef}
                    onClick={() => goTo(index + 1)}
                    disabled={isLast}
                    aria-label={`${t('presentation.next')}. ${t('presentation.nextHint')}`}
                >
                    {t('presentation.next')}
                </button>

                <button
                    type="button"
                    className="access-button"
                    data-option
                    onClick={onClose}
                    aria-label={`${t('presentation.close')}. ${t('presentation.closeHint')}`}
                >
                    {t('presentation.close')}
                </button>
            </div>
        </section>
    );
}

export default PresentationReader;
