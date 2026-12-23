import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
    requestBookNarration,
    type BookNarrationPayload,
} from '../services/backendBooks';
import { useScanSettingsOptional } from '../contexts/ScanSettingsContext';
import { playSelectionSound } from '../utils/audio';
import {
    speak,
    stopSpeaking,
    speakOption,
    pauseSpeaking,
    resumeSpeaking,
} from '../utils/speech';
import { t } from '../utils/messages';
import {
    AUDIENCE_LABEL_KEYS,
    READING_SPEED_RATE,
    STORY_SIZE_LABEL_KEYS,
    normalizeAudience,
    normalizeReadingSpeed,
    normalizeStorySize,
} from '../utils/storySettings';
import { getChapterImage } from '../utils/images';
import { parseStoryPages } from '../utils/bookPages';
import type { StoryPage } from '../types';

export interface ReadAloudOptions {
    rate?: number;
    onBoundary?: (charIndex: number) => void;
    onEnd?: () => void;
}

type StoryReaderProps = {
    title: string;
    content: string;
    pages?: StoryPage[];
    protagonist: string;
    scenery: string;
    mission: string;
    style: string;
    storySize?: string;
    audience?: string;
    customStructure?: string;
    readingSpeed?: string;
    onClose: () => void;
    studentId?: string;
    persisted?: boolean;
    bookId?: string;
    dedication?: string;
    dedicationPosition?: 'start' | 'end';
    isFavorite?: boolean;
    onDedicationChange?: (
        dedication: { text: string; position: 'start' | 'end' } | null,
    ) => void;
    onFavoriteChange?: (isFavorite: boolean) => void;
    initialScrollTop?: number;
    onScrollProgress?: (scrollTop: number) => void;
    onRead: (text: string, options?: ReadAloudOptions) => void;
    voiceEnabled?: boolean;
    onCreateAnother?: () => void;
    scanInterval?: number;
};

interface ActionOption {
    id: string;
    label: string;
    icon: string;
    description: string;
}

interface ReaderPage {
    kind: 'dedication' | 'story';
    content: string;
    imageUrl?: string;
    storyPageNumber?: number;
}

interface RenderedWord {
    text: string;
    index: number;
}

const base64ToBlob = (audioBase64: string, mimeType: string): Blob => {
    const binary = atob(audioBase64);
    const bytes = new Uint8Array(binary.length);

    for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
    }

    return new Blob([bytes], { type: mimeType });
};

/** Splits a page into paragraphs of words with one global word index. */
function splitPageParagraphs(content: string): RenderedWord[][] {
    let counter = 0;

    return content
        .split(/\n\s*\n+/)
        .map((paragraph) => paragraph.trim())
        .filter(Boolean)
        .map((paragraph) =>
            paragraph
                .split(/\s+/)
                .filter(Boolean)
                .map((text) => ({ text, index: counter++ })),
        );
}

function countWords(content: string): number {
    return splitPageParagraphs(content).reduce(
        (total, paragraph) => total + paragraph.length,
        0,
    );
}

function wordIndexAtChar(content: string, charIndex: number): number {
    const before = content.slice(0, Math.max(0, charIndex));
    const matches = before.match(/\S+/g);

    // Speech boundary events report the first character of the word being
    // spoken, so the tokens before it count equals the active word index.
    return matches ? matches.length : 0;
}

// Matches the speech utility default rate; scaled by the student setting.
const BROWSER_READ_BASE_RATE = 0.9;

function pressProps(action: () => void) {
    return {
        onPointerDown: (event: React.PointerEvent) => {
            event.preventDefault();
            event.stopPropagation();
            action();
        },
        onClick: (event: React.MouseEvent) => {
            if (event.detail === 0) action();
        },
    };
}

const BookIllustration: React.FC<{
    src?: string;
    label: string;
}> = ({ src, label }) => {
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        setFailed(false);
    }, [src]);

    if (!src || failed) {
        return (
            <div
                className="storybook-illustration-fallback"
                role="img"
                aria-label={label}
            >
                <span
                    className="material-symbols-outlined text-6xl text-amber-800/70"
                    aria-hidden="true"
                >
                    auto_stories
                </span>
            </div>
        );
    }

    return (
        <img
            src={src}
            alt={label}
            className="storybook-illustration"
            onError={() => setFailed(true)}
        />
    );
};

const StoryReader: React.FC<StoryReaderProps> = ({
    title,
    content,
    pages: inputPages,
    protagonist,
    scenery,
    mission,
    style,
    storySize,
    audience,
    customStructure,
    readingSpeed,
    onClose,
    bookId,
    dedication,
    dedicationPosition = 'start',
    initialScrollTop = 0,
    onScrollProgress,
    onRead,
    voiceEnabled = true,
    scanInterval = 3000,
}) => {
    const [scanIndex, setScanIndex] = useState(0);
    const [isOpen, setIsOpen] = useState(false);
    const [pageIndex, setPageIndex] = useState(0);
    const [turnDirection, setTurnDirection] = useState<'next' | 'prev'>('next');
    const [turnCount, setTurnCount] = useState(0);
    const [pageAnnouncement, setPageAnnouncement] = useState('');
    const lastAnnouncedRef = useRef('');
    const [isSpeaking, setIsSpeaking] = useState(false);
    const [isReadingAloud, setIsReadingAloud] = useState(false);
    const [isPausedReading, setIsPausedReading] = useState(false);
    const [currentWordIndex, setCurrentWordIndex] = useState<number | null>(null);
    const readingAloudRef = useRef(false);
    const pausedRef = useRef(false);
    const [narrationStatus, setNarrationStatus] = useState<string | null>(null);
    const hasSelectedRef = useRef(false);
    const previewRef = useRef<HTMLDivElement>(null);
    const scrollSaveTimeoutRef = useRef<number | null>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const audioCancelRef = useRef<(() => void) | null>(null);
    const narrationTokenRef = useRef(0);
    const blobUrlRef = useRef<string | null>(null);

    const scanSettings = useScanSettingsOptional();
    const muteAssistantSetting = scanSettings?.setAssistantMuted;
    const speedMultiplier = READING_SPEED_RATE[normalizeReadingSpeed(readingSpeed)];

    // S5: the assistant voice stays silent while the story is read aloud.
    const applyReadingAloud = useCallback(
        (active: boolean) => {
            readingAloudRef.current = active;
            setIsReadingAloud(active);
            muteAssistantSetting?.(active);
        },
        [muteAssistantSetting],
    );

    const storyPages = useMemo(
        () => parseStoryPages(content, inputPages),
        [content, inputPages],
    );
    const resolvedStorySize = normalizeStorySize(storySize);
    const resolvedAudience = normalizeAudience(audience);

    const bookPages = useMemo<ReaderPage[]>(() => {
        const list: ReaderPage[] = [];

        if (dedication && dedicationPosition === 'start') {
            list.push({ kind: 'dedication', content: dedication });
        }

        storyPages.forEach((page, index) => {
            list.push({
                kind: 'story',
                content: page.content,
                imageUrl: page.imageUrl,
                storyPageNumber: index + 1,
            });
        });

        if (dedication && dedicationPosition === 'end') {
            list.push({ kind: 'dedication', content: dedication });
        }

        return list;
    }, [storyPages, dedication, dedicationPosition, scenery]);

    const safePageIndex = bookPages.length === 0
        ? 0
        : Math.min(pageIndex, bookPages.length - 1);
    const currentBookPage = bookPages[safePageIndex];
    const coverImage =
        storyPages.find((page) => page.imageUrl)?.imageUrl ??
        getChapterImage(scenery, 0);

    const renderedParagraphs = useMemo<RenderedWord[][]>(
        () =>
            currentBookPage?.kind === 'story'
                ? splitPageParagraphs(currentBookPage.content)
                : [],
        [currentBookPage],
    );

    const currentPageAnnouncement =
        currentBookPage?.kind === 'story' && currentBookPage.storyPageNumber
            ? t('reader.pageIndicator', {
                  current: currentBookPage.storyPageNumber,
                  total: storyPages.length,
              })
            : currentBookPage?.kind === 'dedication'
              ? 'Dedicatoria'
              : '';

    // Announce every page change visually and aloud (SPEC-037 D4), except
    // while the story narration owns the audio output (S5).
    useEffect(() => {
        if (!isOpen || !currentPageAnnouncement) return;
        if (lastAnnouncedRef.current === currentPageAnnouncement) return;

        lastAnnouncedRef.current = currentPageAnnouncement;
        setPageAnnouncement(currentPageAnnouncement);
        if (voiceEnabled && !readingAloudRef.current) {
            speak(currentPageAnnouncement);
        }
    }, [isOpen, safePageIndex, currentPageAnnouncement, voiceEnabled]);

    useEffect(() => {
        setCurrentWordIndex(null);
    }, [safePageIndex]);

    const stopNarration = useCallback(() => {
        narrationTokenRef.current += 1;

        const audio = audioRef.current;

        if (audio) {
            audio.onended = null;
            audio.onerror = null;
            audio.ontimeupdate = null;
            audio.pause();
            audio.src = '';
            audioRef.current = null;
        }

        const cancel = audioCancelRef.current;

        if (cancel) {
            audioCancelRef.current = null;
            cancel();
        }

        if (blobUrlRef.current) {
            URL.revokeObjectURL(blobUrlRef.current);
            blobUrlRef.current = null;
        }

        pausedRef.current = false;
        setIsPausedReading(false);
        setCurrentWordIndex(null);
        setIsSpeaking(false);
        applyReadingAloud(false);
    }, [applyReadingAloud]);

    const playAudioPayload = useCallback(
        (payload: BookNarrationPayload, totalWords: number): Promise<void> =>
            new Promise<void>((resolve, reject) => {
                const blob = base64ToBlob(
                    payload.audioBase64,
                    payload.mimeType,
                );
                const url = URL.createObjectURL(blob);
                blobUrlRef.current = url;
                const audio = new Audio(url);
                audioRef.current = audio;
                audio.playbackRate = speedMultiplier;
                let settled = false;

                const clearWordSync = () => {
                    audio.ontimeupdate = null;
                };

                const cleanup = () => {
                    audio.onended = null;
                    audio.onerror = null;
                    clearWordSync();

                    if (blobUrlRef.current === url) {
                        URL.revokeObjectURL(url);
                        blobUrlRef.current = null;
                    }

                    if (audioRef.current === audio) {
                        audioRef.current = null;
                    }

                    if (audioCancelRef.current === cancel) {
                        audioCancelRef.current = null;
                    }
                };

                const finish = (error?: unknown) => {
                    if (settled) return;
                    settled = true;
                    cleanup();

                    if (error) {
                        reject(error);
                    } else {
                        resolve();
                    }
                };

                function cancel() {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    resolve();
                }

                if (totalWords > 0) {
                    audio.ontimeupdate = () => {
                        const duration = audio.duration;

                        if (!Number.isFinite(duration) || duration <= 0) return;

                        const ratio = Math.min(
                            1,
                            Math.max(0, audio.currentTime / duration),
                        );
                        const index = Math.min(
                            totalWords - 1,
                            Math.floor(ratio * totalWords),
                        );
                        setCurrentWordIndex(index);
                    };
                }

                audioCancelRef.current = cancel;
                audio.onended = () => finish();
                audio.onerror = () => finish(new Error('Audio playback failed'));
                void audio
                    .play()
                    .catch((error: unknown) => finish(error));
            }),
        [speedMultiplier],
    );

    const storyPageNumberOffset = dedication && dedicationPosition === 'start' ? 1 : 0;

    const showStoryPage = useCallback(
        (storyPageNumber: number) => {
            const target = Math.max(
                0,
                Math.min(storyPages.length, storyPageNumber - 1),
            );
            const index = storyPageNumberOffset + target;
            if (index >= 0 && index < bookPages.length) {
                setIsOpen(true);
                setTurnDirection('next');
                setPageIndex(index);
                setTurnCount((count) => count + 1);
                setCurrentWordIndex(0);
            }
        },
        [bookPages.length, storyPageNumberOffset, storyPages.length],
    );

    const waitWhilePaused = useCallback(async () => {
        while (pausedRef.current) {
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
    }, []);

    const beginBrowserReading = useCallback(
        (options?: { keepStatus?: boolean }) => {
            stopNarration();
            stopSpeaking();
            if (!options?.keepStatus) setNarrationStatus(null);
            applyReadingAloud(true);
            const token = narrationTokenRef.current;
            let pageNumber = 1;

            const readPage = async () => {
                await waitWhilePaused();
                if (token !== narrationTokenRef.current) return;
                const page = storyPages[pageNumber - 1];

                if (!page) {
                    setIsSpeaking(false);
                    setCurrentWordIndex(null);
                    applyReadingAloud(false);
                    return;
                }

                showStoryPage(pageNumber);
                setIsSpeaking(true);

                onRead(page.content, {
                    rate: BROWSER_READ_BASE_RATE * speedMultiplier,
                    onBoundary: (charIndex: number) => {
                        if (token !== narrationTokenRef.current) return;
                        const lastIndex = Math.max(
                            0,
                            countWords(page.content) - 1,
                        );
                        setCurrentWordIndex(
                            Math.min(
                                lastIndex,
                                wordIndexAtChar(page.content, charIndex),
                            ),
                        );
                    },
                    onEnd: () => {
                        if (token !== narrationTokenRef.current) return;

                        if (pageNumber >= storyPages.length) {
                            setIsSpeaking(false);
                            setCurrentWordIndex(null);
                            applyReadingAloud(false);
                            return;
                        }

                        pageNumber += 1;
                        setCurrentWordIndex(null);
                        void readPage();
                    },
                });
            };

            void readPage();
        },
        [
            applyReadingAloud,
            onRead,
            showStoryPage,
            speedMultiplier,
            stopNarration,
            storyPages,
            waitWhilePaused,
        ],
    );

    const playBackendNarration = useCallback(async () => {
        if (!bookId) {
            beginBrowserReading();
            return;
        }

        stopNarration();
        stopSpeaking();
        setNarrationStatus(null);
        applyReadingAloud(true);
        const token = narrationTokenRef.current;

        try {
            let page = 1;
            let payload = await requestBookNarration(bookId, page);

            if (token !== narrationTokenRef.current) return;
            if (payload.totalPages < 1) {
                throw new Error('Invalid narration pagination');
            }

            setIsSpeaking(true);

            for (;;) {
                await waitWhilePaused();
                if (token !== narrationTokenRef.current) return;

                const resolvedPage = payload.page ?? page;
                showStoryPage(resolvedPage);
                const totalWords = countWords(
                    storyPages[resolvedPage - 1]?.content ?? '',
                );
                await playAudioPayload(payload, totalWords);

                if (token !== narrationTokenRef.current) return;
                if (page >= payload.totalPages) break;

                page += 1;
                payload = await requestBookNarration(bookId, page);

                if (token !== narrationTokenRef.current) return;
            }

            setIsSpeaking(false);
            setCurrentWordIndex(null);
            applyReadingAloud(false);
        } catch (error) {
            if (token !== narrationTokenRef.current) return;

            setIsSpeaking(false);
            setNarrationStatus(t('reader.narrationError'));
            beginBrowserReading({ keepStatus: true });
        }
    }, [
        applyReadingAloud,
        beginBrowserReading,
        bookId,
        playAudioPayload,
        showStoryPage,
        storyPages,
        stopNarration,
        waitWhilePaused,
    ]);

    const togglePauseReading = useCallback(() => {
        if (!readingAloudRef.current) return;

        const nextPaused = !pausedRef.current;
        pausedRef.current = nextPaused;
        setIsPausedReading(nextPaused);

        const audio = audioRef.current;

        if (audio) {
            if (nextPaused) {
                audio.pause();
            } else {
                void audio.play().catch(() => undefined);
            }
        }

        if (nextPaused) {
            pauseSpeaking();
        } else {
            resumeSpeaking();
        }
    }, []);

    const handleClose = useCallback(() => {
        stopNarration();
        stopSpeaking();
        onClose();
    }, [onClose, stopNarration]);

    useEffect(() => {
        return () => {
            narrationTokenRef.current += 1;
            const audio = audioRef.current;
            if (audio) {
                audio.onended = null;
                audio.onerror = null;
                audio.ontimeupdate = null;
                audio.pause();
                audio.src = '';
                audioRef.current = null;
            }
            audioCancelRef.current?.();
            audioCancelRef.current = null;
            if (blobUrlRef.current) {
                URL.revokeObjectURL(blobUrlRef.current);
                blobUrlRef.current = null;
            }
            pausedRef.current = false;
            muteAssistantSetting?.(false);
            stopSpeaking();
        };
    }, [muteAssistantSetting]);

    // Restore the legacy preview scroll position (SPEC-014)
    useEffect(() => {
        if (!initialScrollTop || !previewRef.current) return;

        const frame = requestAnimationFrame(() => {
            if (previewRef.current) {
                previewRef.current.scrollTop = initialScrollTop;
            }
        });

        return () => cancelAnimationFrame(frame);
    }, [initialScrollTop, storyPages.length]);

    const handlePreviewScroll = useCallback(() => {
        const node = previewRef.current;

        if (!node || !onScrollProgress) return;

        if (scrollSaveTimeoutRef.current !== null) {
            window.clearTimeout(scrollSaveTimeoutRef.current);
        }

        scrollSaveTimeoutRef.current = window.setTimeout(() => {
            onScrollProgress(node.scrollTop);
            scrollSaveTimeoutRef.current = null;
        }, 400);
    }, [onScrollProgress]);

    // Story intro announcement
    const voiceEnabledRef = useRef(voiceEnabled);
    voiceEnabledRef.current = voiceEnabled;
    useEffect(() => {
        if (content && scenery) {
            setPageIndex(0);
            setIsOpen(false);
            lastAnnouncedRef.current = '';
            if (voiceEnabledRef.current && !readingAloudRef.current) {
                setTimeout(() => {
                    if (!readingAloudRef.current) {
                        speak('¡Cuento listo! ¿Qué deseas hacer?');
                    }
                }, 1000);
            }
        }
    }, [content, scenery]);

    const openBook = useCallback(() => {
        setIsOpen(true);
        setTurnDirection('next');
        setPageIndex(0);
        setTurnCount((count) => count + 1);
        setCurrentWordIndex(null);
    }, []);

    // Once the reading view is open or reading, only Salir / Pausar (or
    // Reanudar) remain; Abrir libro and Leer disappear (S4 + handoff).
    const actionOptions = useMemo<ActionOption[]>(() => {
        const exitOption: ActionOption = {
            id: 'home',
            label: t('reader.exit'),
            icon: 'home',
            description: t('reader.home'),
        };

        if (!isOpen) {
            return [
                {
                    id: 'open',
                    label: t('reader.openBook'),
                    icon: 'menu_book',
                    description: t('reader.openBookDescription'),
                },
                {
                    id: 'read',
                    label: t('reader.read'),
                    icon: 'volume_up',
                    description: t('reader.read'),
                },
                exitOption,
            ];
        }

        if (isReadingAloud) {
            return [
                isPausedReading
                    ? {
                          id: 'resume',
                          label: t('reader.resumeReading'),
                          icon: 'play_arrow',
                          description: t('reader.resumeReading'),
                      }
                    : {
                          id: 'pause',
                          label: t('reader.pauseReading'),
                          icon: 'pause',
                          description: t('reader.pauseReading'),
                      },
                exitOption,
            ];
        }

        return [
            {
                id: 'read',
                label: t('reader.read'),
                icon: 'volume_up',
                description: 'Leer cuento en voz alta',
            },
            exitOption,
        ];
    }, [isOpen, isReadingAloud, isPausedReading]);

    const optionsKey = actionOptions
        .map((option) => `${option.id}:${option.label}`)
        .join('\u0001');
    const safeScanIndex =
        actionOptions.length === 0
            ? 0
            : Math.min(scanIndex, actionOptions.length - 1);

    // Reset scan focus when the option list changes
    useEffect(() => {
        setScanIndex(0);
    }, [optionsKey]);

    // Barrido automático
    useEffect(() => {
        if (actionOptions.length === 0) return;

        const timer = setInterval(() => {
            setScanIndex((prev) => (prev + 1) % actionOptions.length);
        }, scanInterval);

        return () => clearInterval(timer);
    }, [actionOptions.length, scanInterval, optionsKey]);

    // Anunciar opción (silenciado mientras se lee el cuento en voz alta)
    useEffect(() => {
        if (!voiceEnabled || isReadingAloud) return;
        const currentOption = actionOptions[safeScanIndex];
        if (currentOption) {
            speakOption(currentOption.description || currentOption.label);
        }
    }, [
        safeScanIndex,
        optionsKey,
        voiceEnabled,
        isReadingAloud,
        actionOptions,
    ]);

    // Manejar selección
    const handleSelect = useCallback((optionId: string) => {
        if (hasSelectedRef.current) return;
        hasSelectedRef.current = true;

        // Sonido de selección
        playSelectionSound();

        if (optionId === 'pause' || optionId === 'resume') {
            togglePauseReading();
        } else {
            stopNarration();
            stopSpeaking();

            switch (optionId) {
                case 'open':
                    openBook();
                    break;
                case 'read':
                    if (bookId) {
                        void playBackendNarration();
                    } else {
                        beginBrowserReading();
                    }
                    break;
                case 'home':
                    handleClose();
                    break;
            }
        }

        setTimeout(() => {
            hasSelectedRef.current = false;
        }, 1000);
    }, [beginBrowserReading, bookId, handleClose, openBook, playBackendNarration, stopNarration, togglePauseReading]);

    // Manejar teclas
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.code === 'Space' || e.code === 'Enter') {
                e.preventDefault();
                const active = actionOptions[safeScanIndex];
                if (active) handleSelect(active.id);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [safeScanIndex, handleSelect, actionOptions]);

    const pageLabel =
        currentBookPage?.kind === 'story' && currentBookPage.storyPageNumber
            ? t('reader.pageIndicator', {
                  current: currentBookPage.storyPageNumber,
                  total: storyPages.length,
              })
            : t('reader.dedicationTitle');

    return (
        <div className="reader-shell flex w-full flex-col bg-gradient-to-b from-slate-900 to-slate-950">
            {/* Header */}
            <div className="reader-header flex items-center justify-between border-b border-white/10 bg-black/30 px-4 py-3 md:px-6">
                <div className="flex min-w-0 items-center gap-3">
                    <button
                        type="button"
                        onClick={handleClose}
                        className="flex min-h-11 min-w-11 items-center justify-center rounded-full p-2 transition-colors hover:bg-white/10"
                        aria-label={t('reader.home')}
                    >
                        <span className="material-symbols-outlined text-xl" aria-hidden="true">arrow_back</span>
                    </button>
                    <div>
                        <h1 className="reader-title text-lg font-black text-white md:text-xl">{title}</h1>
                        <p className="text-xs text-gray-400">{storyPages.length} páginas</p>
                    </div>
                </div>
                {isSpeaking && (
                    <div
                        role="status"
                        aria-live="polite"
                        className="flex items-center gap-2 rounded-full bg-green-500/20 px-3 py-1"
                    >
                        <span className="material-symbols-outlined animate-pulse text-green-400" aria-hidden="true">volume_up</span>
                        <span className="text-xs font-bold text-green-400">
                            {isPausedReading ? t('reader.pausedStatus') : 'Leyendo...'}
                        </span>
                    </div>
                )}
            </div>

            {narrationStatus && (
                <div className="border-b border-red-500/30 bg-red-500/20 px-4 py-2 md:px-6">
                    <p
                        role="status"
                        aria-live="polite"
                        className="text-sm font-medium text-red-200"
                    >
                        {narrationStatus}
                    </p>
                </div>
            )}

            <div className="reader-body flex flex-1 flex-col gap-4 p-4">
                {/* Left column: storybook */}
                <div className="reader-storybook flex min-w-0 flex-col">
                    <div className="storybook-scene" aria-label={title}>
                        <button
                            type="button"
                            aria-label={t('reader.openBook')}
                            aria-hidden={isOpen}
                            tabIndex={isOpen ? -1 : 0}
                            disabled={isOpen}
                            className={`storybook-cover ${isOpen ? 'storybook-cover-open' : ''}`}
                            {...(isOpen ? {} : pressProps(() => handleSelect('open')))}
                        >
                            <span className="storybook-spine" aria-hidden="true" />
                            <span className="storybook-cover-content">
                                <span className="storybook-cover-art">
                                    {coverImage ? (
                                        <img
                                            src={coverImage}
                                            alt=""
                                            className="h-full w-full object-cover"
                                        />
                                    ) : (
                                        <span className="material-symbols-outlined text-6xl text-amber-200/80" aria-hidden="true">
                                            auto_stories
                                        </span>
                                    )}
                                </span>
                                <span className="storybook-cover-title">{title}</span>
                                <span className="storybook-cover-meta">
                                    {protagonist} · {scenery}
                                </span>
                                {dedication && (
                                    <span className="storybook-cover-dedication">
                                        {dedication}
                                    </span>
                                )}
                                <span className="storybook-cover-cta">
                                    <span className="material-symbols-outlined text-xl" aria-hidden="true">menu_book</span>
                                    {t('reader.tapToOpen')}
                                </span>
                            </span>
                        </button>

                        <div
                            ref={previewRef}
                            onScroll={handlePreviewScroll}
                            className={`storybook-pages ${isOpen ? 'storybook-pages-open' : ''}`}
                            aria-hidden={!isOpen}
                        >
                            {currentBookPage ? (
                                <article
                                    key={`${safePageIndex}-${turnCount}`}
                                    className={`storybook-page ${turnDirection === 'prev' ? 'storybook-page-back' : 'storybook-page-turn'}`}
                                >
                                    <header className="storybook-page-header">
                                        <span className="storybook-ornament" aria-hidden="true">✦</span>
                                        <span className="storybook-running-title">{title}</span>
                                        <span className="storybook-ornament" aria-hidden="true">✦</span>
                                    </header>

                                    {currentBookPage.kind === 'story' && (
                                        <div className="storybook-illustration-frame">
                                            <BookIllustration
                                                src={currentBookPage.imageUrl}
                                                label={`Ilustración de la página ${currentBookPage.storyPageNumber ?? 1}`}
                                            />
                                        </div>
                                    )}

                                    {currentBookPage.kind === 'dedication' ? (
                                        <div className="storybook-dedication-page">
                                            <span className="material-symbols-outlined text-4xl text-amber-700" aria-hidden="true">favorite</span>
                                            <p className="storybook-dedication-text">
                                                {currentBookPage.content}
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="storybook-text">
                                            {renderedParagraphs.map((paragraph, pIndex) => (
                                                <p key={pIndex}>
                                                    {paragraph.map((word, wIndex) => {
                                                        const stateClass =
                                                            currentWordIndex !== null &&
                                                            word.index === currentWordIndex
                                                                ? 'is-current'
                                                                : currentWordIndex !== null &&
                                                                    word.index < currentWordIndex
                                                                  ? 'is-read'
                                                                  : '';
                                                        return (
                                                            <React.Fragment key={word.index}>
                                                                {wIndex > 0 ? ' ' : ''}
                                                                <span
                                                                    className={`storybook-word ${stateClass}`.trim()}
                                                                    data-word-index={word.index}
                                                                >
                                                                    {word.text}
                                                                </span>
                                                            </React.Fragment>
                                                        );
                                                    })}
                                                </p>
                                            ))}
                                        </div>
                                    )}

                                    <footer className="storybook-page-footer">
                                        <span>{pageLabel}</span>
                                    </footer>
                                </article>
                            ) : (
                                <div className="storybook-page">
                                    <p className="storybook-text">No hay páginas para mostrar.</p>
                                </div>
                            )}
                        </div>
                    </div>

                    <p
                        role="status"
                        aria-live="polite"
                        className="mt-2 min-h-6 text-center text-sm font-bold text-amber-200"
                    >
                        {isOpen ? pageAnnouncement : t('reader.openBookHint')}
                    </p>
                    <p className="mt-1 text-center text-xs text-gray-400">
                        Misión: {mission} • Estilo: {style}
                    </p>
                    {(resolvedStorySize || resolvedAudience) && (
                        <p className="mt-1 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-300">
                            {resolvedStorySize && (
                                <span>
                                    {t('reader.bookSizeLabel', {
                                        size: t(STORY_SIZE_LABEL_KEYS[resolvedStorySize]),
                                    })}
                                </span>
                            )}
                            {resolvedAudience && (
                                <span>
                                    {t('reader.bookAudienceLabel', {
                                        audience: t(AUDIENCE_LABEL_KEYS[resolvedAudience]),
                                    })}
                                </span>
                            )}
                        </p>
                    )}
                    {customStructure && (
                        <p className="mt-1 text-center text-xs text-slate-400">
                            {t('reader.customStructureLabel', {
                                structure: customStructure,
                            })}
                        </p>
                    )}
                </div>

                {/* Right column: scanned actions */}
                <div className="reader-actions flex flex-col gap-3">
                    <h2 className="mb-2 text-center text-lg font-bold text-gray-400">
                        ¿Qué deseas hacer?
                    </h2>

                    {actionOptions.map((option, idx) => {
                        const isActive = idx === safeScanIndex;

                        return (
                            <button
                                key={option.id}
                                type="button"
                                {...pressProps(() => handleSelect(option.id))}
                                data-active={isActive ? 'true' : 'false'}
                                style={{ '--i': idx } as React.CSSProperties}
                                className={`
                                    relative flex items-center gap-4 overflow-hidden rounded-2xl p-4 transition-all duration-300 md:p-5
                                    ${isActive
                                        ? 'scale-[1.02] border-2 border-white bg-primary shadow-[0_0_30px_rgba(19,127,236,0.5)]'
                                        : 'border border-slate-700 bg-slate-800 opacity-70 hover:opacity-90'}
                                    cursor-pointer
                                `}
                            >
                                <div className={`
                                    flex size-12 flex-none items-center justify-center rounded-full md:size-14
                                    ${isActive ? 'bg-white/20' : 'bg-slate-900'}
                                `}>
                                    <span className={`material-symbols-outlined text-2xl md:text-3xl ${isActive ? 'text-white' : 'text-primary'}`} aria-hidden="true">
                                        {option.icon}
                                    </span>
                                </div>
                                <span className={`text-lg font-bold md:text-xl ${isActive ? 'text-white' : 'text-gray-300'}`}>
                                    {option.label}
                                </span>

                                {isActive && (
                                    <div className="ml-auto">
                                        <span className="material-symbols-outlined animate-pulse text-white" aria-hidden="true">check_circle</span>
                                    </div>
                                )}

                                {isActive && (
                                    <div className="absolute bottom-0 left-0 h-1 w-full overflow-hidden rounded-b-2xl bg-white/20">
                                        <div
                                            className="scan-progress-bar h-full bg-white"
                                            style={{ '--scan-duration': `${scanInterval}ms` } as React.CSSProperties}
                                        />
                                    </div>
                                )}
                            </button>
                        );
                    })}

                    {isReadingAloud && (
                        <p className="rounded-xl border border-border-accent bg-surface-dark px-3 py-2 text-xs text-slate-400">
                            {isPausedReading
                                ? t('reader.pausedHint')
                                : t('reader.assistantSilenced')}
                        </p>
                    )}
                </div>
            </div>

            {/* Footer */}
            <div className="border-t border-white/10 bg-black/30 px-4 py-2 text-center">
                <p className="text-xs text-gray-400">
                    Presiona <kbd className="rounded bg-slate-800 px-1.5 py-0.5">Espacio</kbd> o <kbd className="rounded bg-slate-800 px-1.5 py-0.5">Enter</kbd> para seleccionar
                </p>
            </div>
        </div>
    );
};

export default StoryReader;
