/**
 * StudentLibrary - Shows saved stories for a student
 * Displays a grid of story cards with scanning support
 */

import React, { useState, useEffect, useMemo } from 'react';
import { getStudentBook, listStudentBooks } from '../services/backendBooks';
import { bookDetailToStory, bookSummaryToStory } from '../services/bookMappers';
import {
    designDetailToStory,
    designSummaryToStory,
    getStudentDesign,
    listStudentDesigns,
} from '../services/backendDesigns';
import {
    getStudentPresentation,
    listStudentPresentations,
    presentationDetailToStory,
    presentationSummaryToStory,
} from '../services/backendPresentations';
import {
    communicationDetailToStory,
    communicationSummaryToStory,
    getStudentCommunication,
    listStudentCommunications,
} from '../services/backendCommunications';
import { MESSAGES, messageForErrorCode, t } from '../utils/messages';
import { ApiError, NetworkError } from '../services/backendApi';
import FocusStage from './FocusStage';
import { speak, stopSpeaking } from '../utils/speech';
import type { Story } from '../types/database';
import type { ScanOption } from '../types';

interface StudentLibraryProps {
    studentId: string;
    studentName: string;
    scanInterval?: number;
    scanColumns?: number;
    voiceEnabled?: boolean;
    soundEnabled?: boolean;
    isPaused?: boolean;
    onSelectStory: (story: Story) => void;
    onBack: () => void;
}

interface LibraryEntry {
    story: Story;
    isBackend: boolean;
    kind: 'book' | 'design' | 'presentation' | 'communication';
}

const StudentLibrary: React.FC<StudentLibraryProps> = ({
    studentId,
    studentName,
    scanInterval = 3000,
    scanColumns = 2,
    voiceEnabled = true,
    soundEnabled = true,
    isPaused = false,
    onSelectStory,
    onBack,
}) => {
    const [entries, setEntries] = useState<LibraryEntry[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [openingId, setOpeningId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);

    const visibleEntries = useMemo(
        () =>
            showFavoritesOnly
                ? entries.filter(({ story }) => story.is_favorite)
                : entries,
        [entries, showFavoritesOnly],
    );

    // Backend library (SPEC-008/029/029B/029C): books, designs,
    // presentations and boards. Legacy `stories` are no longer read
    // (SPEC-032 backfill verified empty); the table stays as rollback safety.
    useEffect(() => {
        let cancelled = false;

        const fetchStories = async () => {
            setIsLoading(true);
            setError(null);

            let backendStories: Story[] = [];
            try {
                const summaries = await listStudentBooks(studentId);
                backendStories = summaries.map((summary) =>
                    bookSummaryToStory(summary, studentId),
                );
            } catch (e) {
                console.warn('Backend library unavailable:', e);
            }

            // Diseños (SPEC-029) merge read-only alongside books.
            let designStories: Story[] = [];
            try {
                const summaries = await listStudentDesigns(studentId);
                designStories = summaries.map((summary) =>
                    designSummaryToStory(summary, studentId),
                );
            } catch (e) {
                console.warn('Backend designs unavailable:', e);
            }

            // Presentaciones (SPEC-029B) merge read-only alongside books.
            let presentationStories: Story[] = [];
            try {
                const summaries = await listStudentPresentations(studentId);
                presentationStories = summaries.map((summary) =>
                    presentationSummaryToStory(summary, studentId),
                );
            } catch (e) {
                console.warn('Backend presentations unavailable:', e);
            }

            // Tableros (SPEC-029C) merge read-only alongside books.
            let communicationStories: Story[] = [];
            try {
                const summaries = await listStudentCommunications(studentId);
                communicationStories = summaries.map((summary) =>
                    communicationSummaryToStory(summary, studentId),
                );
            } catch (e) {
                console.warn('Backend boards unavailable:', e);
            }

            if (cancelled) return;

            setEntries([
                ...backendStories.map((story) => ({
                    story,
                    isBackend: true,
                    kind: 'book' as const,
                })),
                ...designStories.map((story) => ({
                    story,
                    isBackend: true,
                    kind: 'design' as const,
                })),
                ...presentationStories.map((story) => ({
                    story,
                    isBackend: true,
                    kind: 'presentation' as const,
                })),
                ...communicationStories.map((story) => ({
                    story,
                    isBackend: true,
                    kind: 'communication' as const,
                })),
            ]);
            setIsLoading(false);
        };

        void fetchStories();

        return () => {
            cancelled = true;
        };
    }, [studentId]);

    // Convert stories to scan options
    const storyOptions: ScanOption[] = useMemo(() => {
        const options: ScanOption[] = visibleEntries.map(({ story }) => ({
            id: story.id,
            label: story.title,
            icon:
                story.type === 'design'
                    ? 'brush'
                    : story.type === 'presentation'
                      ? 'slideshow'
                      : story.type === 'communication'
                        ? 'forum'
                        : 'auto_stories',
            image: story.image_url || undefined,
            description:
                story.type === 'design'
                    ? story.content || t('library.designDescription')
                    : story.type === 'presentation'
                      ? story.content || t('library.presentationDescription')
                      : story.type === 'communication'
                        ? story.content || t('library.communicationDescription')
                        : story.protagonist
                          ? `${story.protagonist} en ${story.scenery}`
                          : 'Cuento guardado',
        }));

        // Add "Back to Menu" option at the end
        options.push({
            id: 'back',
            label: t('library.backToMenu'),
            icon: 'arrow_back',
        });

        return options;
    }, [visibleEntries]);

    // Handle story selection: backend books need their detail first
    const handleSelect = async (opt: ScanOption) => {
        stopSpeaking();

        if (opt.id === 'back') {
            if (voiceEnabled) speak('Volviendo al menú');
            onBack();
            return;
        }

        const entry = entries.find((item) => item.story.id === opt.id);
        if (!entry) return;

        if (voiceEnabled) speak(`Abriendo ${entry.story.title}`);

        setOpeningId(entry.story.id);
        try {
            if (entry.kind === 'design') {
                const design = await getStudentDesign(entry.story.id);
                onSelectStory(designDetailToStory(design, studentId));
            } else if (entry.kind === 'presentation') {
                const presentation = await getStudentPresentation(entry.story.id);
                onSelectStory(presentationDetailToStory(presentation, studentId));
            } else if (entry.kind === 'communication') {
                const board = await getStudentCommunication(entry.story.id);
                onSelectStory(communicationDetailToStory(board, studentId));
            } else {
                const book = await getStudentBook(entry.story.id);
                onSelectStory(bookDetailToStory(book, studentId));
            }
        } catch (e) {
            const message =
                e instanceof ApiError
                    ? messageForErrorCode(e.code)
                    : e instanceof NetworkError
                      ? MESSAGES.errors.network
                      : MESSAGES.errors.libraryUnavailable;
            setError(message);
        } finally {
            setOpeningId(null);
        }
    };

    const openingEntry = openingId
        ? entries.find((item) => item.story.id === openingId)
        : undefined;

    // Loading state
    if (isLoading || openingId) {
        return (
            <div className="library-state w-full max-w-4xl mx-auto text-center py-16">
                <span className="material-symbols-outlined text-6xl text-primary animate-spin">
                    progress_activity
                </span>
                <p className="mt-4 text-lg text-gray-400">
                    {openingId
                        ? openingEntry?.kind === 'design'
                            ? t('library.openDesign')
                            : openingEntry?.kind === 'presentation'
                              ? t('library.openPresentation')
                              : openingEntry?.kind === 'communication'
                                ? t('library.openCommunication')
                                : t('library.openStory')
                        : t('library.loading')}
                </p>
            </div>
        );
    }

    // Error state
    if (error) {
        return (
            <div className="library-state w-full max-w-4xl mx-auto text-center py-16">
                <span className="material-symbols-outlined text-6xl text-red-400">error</span>
                <p className="mt-4 text-lg text-red-400" role="alert">{error}</p>
                <button
                    onClick={onBack}
                    className="mt-6 px-6 py-3 min-h-11 bg-primary rounded-xl font-bold hover:bg-primary/80 transition-colors"
                >
                    {t('library.backToMenu')}
                </button>
            </div>
        );
    }

    // Empty state
    if (entries.length === 0) {
        return (
            <div className="library-state w-full max-w-4xl mx-auto text-center py-16">
                <div className="mb-8">
                    <span className="material-symbols-outlined text-8xl text-gray-600">
                        library_books
                    </span>
                </div>
                <h2 className="text-2xl md:text-3xl font-black mb-4">
                    {t('library.emptyTitle')}
                </h2>
                <p className="text-gray-400 text-lg mb-8">
                    {t('library.emptyHint')}
                </p>
                <button
                    onClick={onBack}
                    className="px-8 py-4 min-h-11 bg-primary rounded-2xl font-bold text-lg hover:bg-primary/80 transition-all hover:scale-105 flex items-center gap-3 mx-auto"
                >
                    <span className="material-symbols-outlined">auto_stories</span>
                    {t('library.createFirst')}
                </button>
            </div>
        );
    }

    return (
        <div className="library-shell">
        <FocusStage
            options={storyOptions}
            onSelect={handleSelect}
            columns={scanColumns}
            scanInterval={scanInterval}
            soundEnabled={soundEnabled}
            voiceEnabled={voiceEnabled}
            isPaused={isPaused}
            mapTitle="📚 Mi Biblioteca"
            stepLabel="Mi Biblioteca"
            studentName={studentName}
            descriptionFor={(opt) => opt.description}
            stageTop={
                <div className="library-toolbar mt-4 flex flex-col items-center gap-3">
                    <p className="text-base text-slate-400">
                        {visibleEntries.length}{' '}
                        {visibleEntries.length === 1 ? 'cuento' : 'cuentos'} guardados
                    </p>
                    <button
                        type="button"
                        onClick={() => setShowFavoritesOnly((prev) => !prev)}
                        aria-pressed={showFavoritesOnly}
                        className={`inline-flex min-h-11 items-center gap-2 rounded-xl border-2 px-5 py-3 font-bold transition-all ${
                            showFavoritesOnly
                                ? 'border-primary bg-primary/20 text-white'
                                : 'border-white/10 text-slate-400 hover:border-white/30'
                        }`}
                    >
                        <span className="material-symbols-outlined" aria-hidden="true">
                            {showFavoritesOnly ? 'star' : 'star_border'}
                        </span>
                        {showFavoritesOnly ? t('library.all') : t('library.favorites')}
                    </button>
                </div>
            }
        />
        </div>
    );
};

export default StudentLibrary;
