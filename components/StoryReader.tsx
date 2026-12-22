import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  clearBookDedication,
  requestBookNarration,
  saveBookDedication,
  setBookFavorite,
  type BookNarrationPayload,
} from '../services/backendBooks';
import { formatDedication } from '../services/bookMappers';
import {
  listProfileContacts,
  type ProfileContactPayload,
} from '../services/backendContacts';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { playSelectionSound } from '../utils/audio';
import { speak, stopSpeaking, speakOption } from '../utils/speech';
import { t } from '../utils/messages';
import {
    AUDIENCE_LABEL_KEYS,
    STORY_SIZE_LABEL_KEYS,
    normalizeAudience,
    normalizeStorySize,
} from '../utils/storySettings';
import { getChapterImage } from '../utils/images';
import { parseStoryPages } from '../utils/bookPages';
import { generateStoryPDF } from '../utils/pdfGenerator';
import type { StoryPage } from '../types';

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
    onRead: (text: string) => void;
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

const base64ToBlob = (audioBase64: string, mimeType: string): Blob => {
    const binary = atob(audioBase64);
    const bytes = new Uint8Array(binary.length);

    for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
    }

    return new Blob([bytes], { type: mimeType });
};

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
    onClose,
    studentId,
    persisted = false,
    bookId,
    dedication,
    dedicationPosition = 'start',
    isFavorite: initialFavorite = false,
    onDedicationChange,
    onFavoriteChange,
    initialScrollTop = 0,
    onScrollProgress,
    onRead,
    voiceEnabled = true,
    onCreateAnother,
    scanInterval = 3000
}) => {
    const [scanIndex, setScanIndex] = useState(0);
    const [isOpen, setIsOpen] = useState(false);
    const [pageIndex, setPageIndex] = useState(0);
    const [turnDirection, setTurnDirection] = useState<'next' | 'prev'>('next');
    const [turnCount, setTurnCount] = useState(0);
    const [pageAnnouncement, setPageAnnouncement] = useState('');
    const lastAnnouncedRef = useRef('');
    const [isSaving, setIsSaving] = useState(false);
    const [isGeneratingPDF, setIsGeneratingPDF] = useState(false);
    const [saveMessage, setSaveMessage] = useState<string | null>(null);
    const [isSpeaking, setIsSpeaking] = useState(false);
    const [narrationStatus, setNarrationStatus] = useState<string | null>(null);
    const hasSelectedRef = useRef(false);
    const [pdfProgress, setPdfProgress] = useState<string>('');
    const previewRef = useRef<HTMLDivElement>(null);
    const scrollSaveTimeoutRef = useRef<number | null>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const audioCancelRef = useRef<(() => void) | null>(null);
    const narrationTokenRef = useRef(0);
    const blobUrlRef = useRef<string | null>(null);

    // Dedication + favorite (SPEC-022)
    const [showDedicationModal, setShowDedicationModal] = useState(false);
    const [contacts, setContacts] = useState<ProfileContactPayload[]>([]);
    const [dedicationName, setDedicationName] = useState('');
    const [dedicationReason, setDedicationReason] = useState('');
    const [dedicationAt, setDedicationAt] = useState<'start' | 'end'>(
        dedicationPosition,
    );
    const [isSavingDedication, setIsSavingDedication] = useState(false);
    const [isFavorite, setIsFavorite] = useState(initialFavorite);
    const dedicationDialogRef = useRef<HTMLDivElement>(null);
    const dedicationNameInputRef = useRef<HTMLInputElement>(null);

    useDialogA11y(
        dedicationDialogRef,
        showDedicationModal,
        () => setShowDedicationModal(false),
        { initialFocusRef: dedicationNameInputRef },
    );

    useEffect(() => {
        setIsFavorite(initialFavorite);
    }, [initialFavorite]);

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

    const currentPageAnnouncement =
        currentBookPage?.kind === 'story' && currentBookPage.storyPageNumber
            ? t('reader.pageIndicator', {
                  current: currentBookPage.storyPageNumber,
                  total: storyPages.length,
              })
            : currentBookPage?.kind === 'dedication'
              ? 'Dedicatoria'
              : '';

    // Announce every page change visually and aloud (SPEC-037 D4)
    useEffect(() => {
        if (!isOpen || !currentPageAnnouncement) return;
        if (lastAnnouncedRef.current === currentPageAnnouncement) return;

        lastAnnouncedRef.current = currentPageAnnouncement;
        setPageAnnouncement(currentPageAnnouncement);
        if (voiceEnabled) speak(currentPageAnnouncement);
    }, [isOpen, safePageIndex, currentPageAnnouncement, voiceEnabled]);

    const showToast = useCallback((message: string) => {
        setSaveMessage(message);
        setTimeout(() => setSaveMessage(null), 3000);
    }, []);

    const stopNarration = useCallback(() => {
        narrationTokenRef.current += 1;

        const audio = audioRef.current;

        if (audio) {
            audio.onended = null;
            audio.onerror = null;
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

        setIsSpeaking(false);
    }, []);

    const playAudioPayload = useCallback(
        (payload: BookNarrationPayload): Promise<void> =>
            new Promise<void>((resolve, reject) => {
                const blob = base64ToBlob(
                    payload.audioBase64,
                    payload.mimeType,
                );
                const url = URL.createObjectURL(blob);
                blobUrlRef.current = url;
                const audio = new Audio(url);
                audioRef.current = audio;
                let settled = false;

                const cleanup = () => {
                    audio.onended = null;
                    audio.onerror = null;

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

                audioCancelRef.current = cancel;
                audio.onended = () => finish();
                audio.onerror = () => finish(new Error('Audio playback failed'));
                void audio
                    .play()
                    .catch((error: unknown) => finish(error));
            }),
        [],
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
            }
        },
        [bookPages.length, storyPageNumberOffset, storyPages.length],
    );

    const playBackendNarration = useCallback(async () => {
        if (!bookId) {
            onRead(content);
            return;
        }

        stopNarration();
        stopSpeaking();
        setNarrationStatus(null);
        const token = narrationTokenRef.current;

        try {
            let payload = await requestBookNarration(bookId, 1);

            if (token !== narrationTokenRef.current) return;
            if (payload.totalPages < 1) {
                throw new Error('Invalid narration pagination');
            }

            setIsSpeaking(true);
            let page = 1;

            for (;;) {
                showStoryPage(payload.page ?? page);
                await playAudioPayload(payload);

                if (token !== narrationTokenRef.current) return;
                if (page >= payload.totalPages) break;

                page += 1;
                payload = await requestBookNarration(bookId, page);

                if (token !== narrationTokenRef.current) return;
            }

            setIsSpeaking(false);
        } catch (error) {
            if (token !== narrationTokenRef.current) return;

            setIsSpeaking(false);
            setNarrationStatus(t('reader.narrationError'));
            onRead(content);
        }
    }, [bookId, content, onRead, playAudioPayload, showStoryPage, stopNarration]);

    const handleClose = useCallback(() => {
        stopNarration();
        stopSpeaking();
        onClose();
    }, [onClose, stopNarration]);

    useEffect(() => {
        return () => {
            stopNarration();
            stopSpeaking();
        };
    }, [stopNarration]);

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
            if (voiceEnabledRef.current) {
                setTimeout(() => {
                    speak('¡Cuento listo! ¿Qué deseas hacer?');
                }, 1000);
            }
        }
    }, [content, scenery]);

    const openBook = useCallback(() => {
        setIsOpen(true);
        setTurnDirection('next');
        setPageIndex(0);
        setTurnCount((count) => count + 1);
    }, []);

    const goNextPage = useCallback(() => {
        if (!isOpen) {
            openBook();
            return;
        }
        if (safePageIndex >= bookPages.length - 1) return;
        setTurnDirection('next');
        setPageIndex(safePageIndex + 1);
        setTurnCount((count) => count + 1);
    }, [bookPages.length, isOpen, openBook, safePageIndex]);

    const goPrevPage = useCallback(() => {
        if (!isOpen || safePageIndex <= 0) return;
        setTurnDirection('prev');
        setPageIndex(safePageIndex - 1);
        setTurnCount((count) => count + 1);
    }, [isOpen, safePageIndex]);

    const actionOptions = useMemo<ActionOption[]>(() => {
        const options: ActionOption[] = [];

        if (!isOpen) {
            options.push({
                id: 'open',
                label: t('reader.openBook'),
                icon: 'menu_book',
                description: 'Abrir el libro y pasar a la primera página',
            });
        } else {
            options.push(
                {
                    id: 'prev',
                    label: t('reader.prevPage'),
                    icon: 'chevron_left',
                    description: 'Volver a la página anterior',
                },
                {
                    id: 'next',
                    label: t('reader.nextPage'),
                    icon: 'chevron_right',
                    description: 'Pasar a la página siguiente',
                },
            );
        }

        options.push(
            {
                id: 'read',
                label: t('reader.read'),
                icon: 'volume_up',
                description: 'Leer cuento en voz alta',
            },
            {
                id: 'save',
                label: t('reader.save'),
                icon: 'bookmark',
                description: 'Guardar en mi biblioteca',
            },
            {
                id: 'dedication',
                label: t('reader.dedication'),
                icon: 'auto_stories',
                description: t('reader.dedicationTitle'),
            },
            {
                id: 'favorite',
                label: isFavorite
                    ? t('reader.favoriteRemove')
                    : t('reader.favoriteAdd'),
                icon: isFavorite ? 'star' : 'star_border',
                description: isFavorite
                    ? t('reader.favoriteRemove')
                    : t('reader.favoriteAdd'),
            },
            {
                id: 'pdf',
                label: t('reader.pdf'),
                icon: 'picture_as_pdf',
                description: 'Descargar como PDF',
            },
            {
                id: 'new',
                label: t('reader.other'),
                icon: 'restart_alt',
                description: 'Crear otro cuento',
            },
            {
                id: 'home',
                label: 'Salir',
                icon: 'home',
                description: t('reader.home'),
            },
        );

        return options;
    }, [isOpen, isFavorite]);

    const optionsKey = actionOptions
        .map((option) => `${option.id}:${option.label}`)
        .join('\u0001');
    const scanPaused =
        isGeneratingPDF || isSaving || showDedicationModal || isSavingDedication;
    const safeScanIndex =
        actionOptions.length === 0
            ? 0
            : Math.min(scanIndex, actionOptions.length - 1);

    // Reset scan focus when the option list changes (open/closed, favorite)
    useEffect(() => {
        setScanIndex(0);
    }, [optionsKey]);

    // Barrido automático
    useEffect(() => {
        if (scanPaused || actionOptions.length === 0) return;

        const timer = setInterval(() => {
            setScanIndex((prev) => (prev + 1) % actionOptions.length);
        }, scanInterval);

        return () => clearInterval(timer);
    }, [scanPaused, actionOptions.length, scanInterval, optionsKey]);

    // Anunciar opción
    useEffect(() => {
        if (voiceEnabled && !scanPaused) {
            const currentOption = actionOptions[safeScanIndex];
            if (currentOption) {
                speakOption(currentOption.description || currentOption.label);
            }
        }
    }, [
        safeScanIndex,
        optionsKey,
        voiceEnabled,
        scanPaused,
        actionOptions,
    ]);

    // Guardar historia en biblioteca
    const handleSaveStory = useCallback(() => {
        // Books generated through the backend are already persisted (SPEC-008).
        if (persisted) {
            setSaveMessage('Tu cuento ya está en tu biblioteca');
            if (voiceEnabled) speak('Tu cuento ya está en tu biblioteca');
            setTimeout(() => setSaveMessage(null), 3000);
            return;
        }

        // SPEC-032: no legacy fallback. An unpersisted story has no data
        // layer to save to — report loudly instead of a silent success.
        setSaveMessage('Error: este cuento no está guardado en tu biblioteca');
        if (voiceEnabled) speak('Error: este cuento no está guardado en tu biblioteca');
        setTimeout(() => setSaveMessage(null), 3000);
    }, [persisted, voiceEnabled]);

    // Generar PDF usando la utilidad centralizada
    const generatePDF = async () => {
        setIsGeneratingPDF(true);
        setPdfProgress('Iniciando generación de PDF...');
        if (voiceEnabled) speak('Iniciando generación de PDF. Esto puede tomar unos momentos.');

        try {
            await generateStoryPDF({
                title,
                content,
                pages: inputPages,
                protagonist,
                scenery,
                mission,
                style,
                dedication: dedication
                    ? { text: dedication, position: dedicationPosition }
                    : undefined,
                onProgress: (status) => setPdfProgress(status)
            });

            setPdfProgress('¡Listo!');

            if (voiceEnabled) {
                speak('PDF descargado correctamente.');
            }
        } catch (error: any) {
            console.error('Error generando PDF:', error);
            setPdfProgress('Error al generar PDF');
            if (voiceEnabled) {
                speak('Error al generar el PDF: ' + (error.message || 'Error desconocido'));
            }
        } finally {
            setIsGeneratingPDF(false);
            setTimeout(() => setPdfProgress(''), 3000);
        }
    };

    // Dedicatoria (SPEC-022)
    const openDedication = useCallback(async () => {
        setDedicationAt(dedicationPosition);
        setShowDedicationModal(true);

        if (!studentId || !bookId) return;

        try {
            setContacts(await listProfileContacts(studentId));
        } catch (error) {
            console.error('Error loading contacts:', error);
        }
    }, [studentId, bookId, dedicationPosition]);

    const handleSaveDedication = async () => {
        if (!bookId || !dedicationName.trim()) return;

        setIsSavingDedication(true);
        try {
            const updated = await saveBookDedication(bookId, {
                to: dedicationName.trim(),
                reason: dedicationReason.trim() || undefined,
                position: dedicationAt,
            });

            onDedicationChange?.({
                text: formatDedication(updated) ?? '',
                position: updated.dedicationPosition ?? 'start',
            });
            setShowDedicationModal(false);
            showToast(t('reader.dedicationSaved'));
            if (voiceEnabled) speak(t('reader.dedicationSaved'));
        } catch (error) {
            console.error('Error saving dedication:', error);
            showToast(t('reader.dedicationError'));
        } finally {
            setIsSavingDedication(false);
        }
    };

    const handleClearDedication = async () => {
        if (!bookId) return;

        setIsSavingDedication(true);
        try {
            await clearBookDedication(bookId);
            onDedicationChange?.(null);
            setShowDedicationModal(false);
            showToast(t('reader.dedicationRemoved'));
        } catch (error) {
            console.error('Error clearing dedication:', error);
            showToast(t('reader.dedicationError'));
        } finally {
            setIsSavingDedication(false);
        }
    };

    const handleToggleFavorite = async () => {
        if (!bookId) {
            showToast(t('reader.favoriteError'));
            return;
        }

        try {
            const updated = await setBookFavorite(bookId, !isFavorite);
            const next = updated.isFavorite ?? !isFavorite;

            setIsFavorite(next);
            onFavoriteChange?.(next);
            showToast(t('reader.favoriteSaved'));
        } catch (error) {
            console.error('Error updating favorite:', error);
            showToast(t('reader.favoriteError'));
        }
    };

    // Manejar selección
    const handleSelect = useCallback((optionId: string) => {
        if (hasSelectedRef.current) return;
        hasSelectedRef.current = true;

        // Sonido de selección
        playSelectionSound();
        stopNarration();
        stopSpeaking();

        switch (optionId) {
            case 'open':
                openBook();
                break;
            case 'next':
                goNextPage();
                break;
            case 'prev':
                goPrevPage();
                break;
            case 'read':
                if (bookId) {
                    void playBackendNarration();
                } else {
                    onRead(content);
                }
                break;
            case 'save':
                handleSaveStory();
                break;
            case 'dedication':
                void openDedication();
                break;
            case 'favorite':
                void handleToggleFavorite();
                break;
            case 'pdf':
                generatePDF();
                break;
            case 'new':
                onCreateAnother?.();
                break;
            case 'home':
                handleClose();
                break;
        }

        setTimeout(() => {
            hasSelectedRef.current = false;
        }, 1000);
    }, [bookId, content, onRead, onCreateAnother, handleClose, handleSaveStory, generatePDF, openDedication, handleToggleFavorite, playBackendNarration, stopNarration, openBook, goNextPage, goPrevPage]);

    // Manejar teclas
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (showDedicationModal) return;

            if (e.code === 'Space' || e.code === 'Enter') {
                e.preventDefault();
                const active = actionOptions[safeScanIndex];
                if (active) handleSelect(active.id);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [safeScanIndex, handleSelect, showDedicationModal, actionOptions]);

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
                        <span className="text-xs font-bold text-green-400">Leyendo...</span>
                    </div>
                )}
                {isSaving && (
                    <div
                        role="status"
                        aria-live="polite"
                        className="flex items-center gap-2 rounded-full bg-primary/20 px-3 py-1"
                    >
                        <span className="material-symbols-outlined animate-spin text-primary" aria-hidden="true">progress_activity</span>
                        <span className="text-xs font-bold text-primary">Guardando...</span>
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

            {/* Save Message Toast */}
            {saveMessage && (
                <div className={`reader-toast fixed left-1/2 top-20 z-50 flex -translate-x-1/2 items-center gap-2 rounded-xl px-6 py-3 font-bold text-white shadow-lg animate-fade-in ${saveMessage.includes('Error') ? 'bg-red-500/90' : 'bg-green-500/90'
                    }`}>
                    <span className="material-symbols-outlined" aria-hidden="true">
                        {saveMessage.includes('Error') ? 'error' : 'check_circle'}
                    </span>
                    {saveMessage}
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
                                            {currentBookPage.content
                                                .split(/\n\s*\n+/)
                                                .map((paragraph) => paragraph.trim())
                                                .filter(Boolean)
                                                .map((paragraph, index) => (
                                                    <p key={index}>{paragraph}</p>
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
                                disabled={isGeneratingPDF}
                                data-active={isActive ? 'true' : 'false'}
                                style={{ '--i': idx } as React.CSSProperties}
                                className={`
                                    relative flex items-center gap-4 overflow-hidden rounded-2xl p-4 transition-all duration-300 md:p-5
                                    ${isActive
                                        ? 'scale-[1.02] border-2 border-white bg-primary shadow-[0_0_30px_rgba(19,127,236,0.5)]'
                                        : 'border border-slate-700 bg-slate-800 opacity-70 hover:opacity-90'}
                                    ${isGeneratingPDF ? 'cursor-wait' : 'cursor-pointer'}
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

                    {/* Indicador de generación PDF con Progreso */}
                    {isGeneratingPDF && (
                        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-yellow-500/30 bg-yellow-500/20 p-4">
                            <div className="flex items-center gap-3">
                                <span className="material-symbols-outlined animate-spin text-3xl text-yellow-400" aria-hidden="true">auto_awesome</span>
                                <span className="text-lg font-bold text-yellow-400">Preparando tu PDF</span>
                            </div>
                            <p className="animate-pulse text-center text-sm text-yellow-200">{pdfProgress}</p>
                        </div>
                    )}
                </div>
            </div>

            {/* Dedication Modal (SPEC-022) */}
            {showDedicationModal && (
                <div
                    className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
                    role="presentation"
                >
                    <div
                        ref={dedicationDialogRef}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="dedication-title"
                        className="modal-surface modal-surface--scroll max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-600 bg-slate-800 p-6 text-white"
                    >
                        <h2
                            id="dedication-title"
                            className="mb-2 text-2xl font-black"
                        >
                            {t('reader.dedicationTitle')}
                        </h2>
                        <p className="mb-4 text-sm text-gray-400">
                            {t('reader.dedicationHint')}
                        </p>
                        <p className="mb-4 text-xs text-gray-500">
                            {t('reader.dedicationPrivacy')}
                        </p>

                        {contacts.length > 0 && (
                            <div className="mb-4 flex flex-wrap gap-2">
                                {contacts.map((contact) => (
                                    <button
                                        key={contact.id}
                                        type="button"
                                        {...pressProps(() => {
                                            setDedicationName(contact.name);
                                            setDedicationReason(
                                                contact.dedicationReason ?? '',
                                            );
                                        })}
                                        className={`min-h-11 rounded-xl border-2 px-4 py-2 text-sm font-bold transition-all ${
                                            dedicationName === contact.name
                                                ? 'border-primary bg-primary/20'
                                                : 'border-white/10 text-gray-300 hover:border-white/30'
                                        }`}
                                    >
                                        {contact.name} · {contact.relationship}
                                    </button>
                                ))}
                            </div>
                        )}

                        <label
                            htmlFor="reader-dedication-name"
                            className="mb-1 block text-sm font-medium text-gray-400"
                        >
                            {t('reader.dedicationName')}
                        </label>
                        <input
                            id="reader-dedication-name"
                            ref={dedicationNameInputRef}
                            type="text"
                            value={dedicationName}
                            onChange={(event) =>
                                setDedicationName(event.target.value)
                            }
                            maxLength={80}
                            className="mb-4 min-h-11 w-full rounded-xl border border-slate-600 bg-slate-900 px-4 py-3 focus:border-primary focus:outline-none"
                        />

                        <label
                            htmlFor="reader-dedication-reason"
                            className="mb-1 block text-sm font-medium text-gray-400"
                        >
                            {t('reader.dedicationReason')}
                        </label>
                        <input
                            id="reader-dedication-reason"
                            type="text"
                            value={dedicationReason}
                            onChange={(event) =>
                                setDedicationReason(event.target.value)
                            }
                            maxLength={200}
                            className="mb-4 min-h-11 w-full rounded-xl border border-slate-600 bg-slate-900 px-4 py-3 focus:border-primary focus:outline-none"
                        />

                        <p className="mb-2 text-sm font-medium text-gray-400">
                            {t('reader.dedicationPosition')}
                        </p>
                        <div className="mb-6 flex gap-3">
                            {([
                                { value: 'start', label: t('reader.dedicationStart') },
                                { value: 'end', label: t('reader.dedicationEnd') },
                            ] as const).map((option) => (
                                <button
                                    key={option.value}
                                    type="button"
                                    {...pressProps(() => setDedicationAt(option.value))}
                                    className={`min-h-11 flex-1 rounded-xl border-2 px-4 py-3 font-bold transition-all ${
                                        dedicationAt === option.value
                                            ? 'border-primary bg-primary/20'
                                            : 'border-white/10 text-gray-400 hover:border-white/30'
                                    }`}
                                >
                                    {option.label}
                                </button>
                            ))}
                        </div>

                        <div className="flex flex-col gap-3">
                            <button
                                type="button"
                                {...pressProps(() => void handleSaveDedication())}
                                disabled={!dedicationName.trim() || isSavingDedication}
                                className="min-h-12 rounded-xl bg-primary px-4 py-3 font-bold hover:bg-primary/80 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {t('reader.dedicationSave')}
                            </button>
                            {bookId && dedication && (
                                <button
                                    type="button"
                                    {...pressProps(() => void handleClearDedication())}
                                    disabled={isSavingDedication}
                                    className="min-h-12 rounded-xl bg-white/5 px-4 py-3 font-bold hover:bg-white/10 disabled:opacity-50"
                                >
                                    {t('reader.dedicationClear')}
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setShowDedicationModal(false)}
                                className="min-h-12 rounded-xl bg-white/5 px-4 py-3 font-bold hover:bg-white/10"
                            >
                                {t('reader.dedicationClose')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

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
