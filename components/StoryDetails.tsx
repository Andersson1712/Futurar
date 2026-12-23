import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Story } from '../types/database';
import type { ScanOption } from '../types';
import {
    clearBookDedication,
    saveBookDedication,
    setBookFavorite,
} from '../services/backendBooks';
import {
    listProfileContacts,
    type ProfileContactPayload,
} from '../services/backendContacts';
import { generateStoryPDF } from '../utils/pdfGenerator';
import { storyCoverImage } from '../utils/bookPages';
import { speak } from '../utils/speech';
import { t } from '../utils/messages';
import {
    AUDIENCE_LABEL_KEYS,
    STORY_SIZE_LABEL_KEYS,
    normalizeAudience,
    normalizeStorySize,
} from '../utils/storySettings';
import { ApiError } from '../services/backendApi';
import { followJob } from '../services/bookGeneration';
import {
    getExportDownload,
    requestBookExport,
    requestDesignExport,
} from '../services/backendExports';
import { useDialogA11y } from '../hooks/useDialogA11y';
import FocusStage from './FocusStage';

interface StoryDetailsProps {
    story: Story;
    persisted?: boolean;
    bookId?: string;
    designId?: string;
    studentId?: string;
    onBack: () => void;
    onRead: () => void;
    onGoMenu: () => void;
    voiceEnabled?: boolean;
    onDedicationChange?: (
        dedication: { text: string; position: 'start' | 'end' } | null,
    ) => void;
    isFavorite?: boolean;
    onFavoriteChange?: (isFavorite: boolean) => void;
    scanInterval?: number;
    soundEnabled?: boolean;
    isPaused?: boolean;
    columns?: number;
    studentName?: string;
    studentIcon?: string;
}

type DialogStep = null | 'choice' | 'dedication';

function parseExistingDedication(story: Story): {
    name: string;
    reason: string;
} {
    const raw = story.dedication_to?.trim() ?? '';
    if (!raw) return { name: '', reason: '' };

    const match = /^Para\s+(.+?)(?::\s*(.*))?$/i.exec(raw);
    if (match) {
        return { name: match[1].trim(), reason: (match[2] ?? '').trim() };
    }

    if (raw.length <= 80) {
        return { name: raw, reason: story.dedication_reason ?? '' };
    }

    return { name: '', reason: raw };
}

/** SPEC-011: direct pointerdown acts immediately; keyboard click still works. */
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

const StoryDetails: React.FC<StoryDetailsProps> = ({
    story,
    persisted = false,
    bookId,
    designId,
    studentId,
    onBack,
    onRead,
    onGoMenu,
    voiceEnabled = true,
    onDedicationChange,
    isFavorite: initialFavorite = false,
    onFavoriteChange,
    scanInterval = 3000,
    soundEnabled = true,
    isPaused = false,
    columns = 2,
    studentName,
    studentIcon = 'person',
}) => {
    const [isExporting, setIsExporting] = useState(false);
    const [dialog, setDialog] = useState<DialogStep>(null);
    const [contacts, setContacts] = useState<ProfileContactPayload[]>([]);
    const [dedicationName, setDedicationName] = useState('');
    const [dedicationReason, setDedicationReason] = useState('');
    const [dedicationPosition, setDedicationPosition] = useState<'start' | 'end'>(
        story.dedication_position === 'end' ? 'end' : 'start',
    );
    const [isSavingDedication, setIsSavingDedication] = useState(false);
    const [dedicationError, setDedicationError] = useState('');
    const [exportStatus, setExportStatus] = useState('');
    const [isExportingEpub, setIsExportingEpub] = useState(false);
    const [epubStatus, setEpubStatus] = useState('');
    const [isExportingDesignPdf, setIsExportingDesignPdf] = useState(false);
    const [designPdfStatus, setDesignPdfStatus] = useState('');
    const [isFavorite, setIsFavorite] = useState(initialFavorite);
    const [isSavingFavorite, setIsSavingFavorite] = useState(false);
    const [favoriteStatus, setFavoriteStatus] = useState('');
    const dialogRef = useRef<HTMLDivElement>(null);
    const choiceInitialRef = useRef<HTMLButtonElement>(null);
    const dedicationNameRef = useRef<HTMLInputElement>(null);

    const closeDialog = useCallback(() => {
        if (isExporting || isSavingDedication) return;
        setDialog(null);
    }, [isExporting, isSavingDedication]);

    const initialFocusRef =
        dialog === 'dedication' ? dedicationNameRef : choiceInitialRef;

    useDialogA11y(dialogRef, dialog !== null, closeDialog, {
        initialFocusRef,
    });

    const coverImage = useMemo(
        () => storyCoverImage(story.pages, story.image_url),
        [story.pages, story.image_url],
    );

    useEffect(() => {
        setIsFavorite(initialFavorite);
    }, [initialFavorite]);

    const handleToggleFavorite = async () => {
        if (!bookId || isSavingFavorite) return;

        setIsSavingFavorite(true);
        try {
            const updated = await setBookFavorite(bookId, !isFavorite);
            const next = updated.isFavorite ?? !isFavorite;

            setIsFavorite(next);
            onFavoriteChange?.(next);
            setFavoriteStatus(t('reader.favoriteSaved'));
            if (voiceEnabled) speak(t('reader.favoriteSaved'));
        } catch (error) {
            console.error('Error updating favorite:', error);
            setFavoriteStatus(t('reader.favoriteError'));
            if (voiceEnabled) speak(t('reader.favoriteError'));
        } finally {
            setIsSavingFavorite(false);
            setTimeout(() => setFavoriteStatus(''), 3000);
        }
    };

    // SPEC-031B: server-side flyer PDF (designs keep no client PDF path:
    // the dedication choice flow below is books-only).
    const handleGenerateDesignPDF = async () => {
        if (!designId || isExportingDesignPdf) return;

        const controller = new AbortController();
        setIsExportingDesignPdf(true);
        setDesignPdfStatus(t('reader.designPdfGenerating'));
        if (voiceEnabled) speak(t('reader.designPdfGenerating'));

        try {
            const job = await requestDesignExport(
                designId,
                { format: 'pdf' },
                { signal: controller.signal },
            );
            const finalStatus = await followJob(job.jobId, {
                signal: controller.signal,
            });

            if (finalStatus.status === 'failed' || !finalStatus.bookId) {
                throw new ApiError({
                    statusCode: 502,
                    code: finalStatus.error?.code ?? 'INTERNAL',
                    message:
                        finalStatus.error?.message ?? 'export failed',
                });
            }

            const { downloadUrl } = await getExportDownload(job.jobId, {
                signal: controller.signal,
            });
            const link = document.createElement('a');
            link.href = downloadUrl;
            link.download = `${story.title}.pdf`;
            document.body.appendChild(link);
            link.click();
            link.remove();

            setDesignPdfStatus(t('reader.designPdfReady'));
            if (voiceEnabled) speak(t('reader.designPdfReady'));
        } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
                return;
            }

            setDesignPdfStatus(t('reader.designPdfFailed'));
            if (voiceEnabled) speak(t('reader.designPdfFailed'));
        } finally {
            setIsExportingDesignPdf(false);
            setTimeout(() => setDesignPdfStatus(''), 5000);
        }
    };

    // SPEC-031: server-side EPUB through the export job pipeline.
    const handleGenerateEPUB = async () => {
        if (!bookId || isExportingEpub) return;

        const controller = new AbortController();
        setIsExportingEpub(true);
        setEpubStatus(t('reader.epubGenerating'));
        if (voiceEnabled) speak(t('reader.epubGenerating'));

        try {
            const job = await requestBookExport(
                bookId,
                { format: 'epub' },
                { signal: controller.signal },
            );
            const finalStatus = await followJob(job.jobId, {
                signal: controller.signal,
            });

            if (finalStatus.status === 'failed' || !finalStatus.bookId) {
                throw new ApiError({
                    statusCode: 502,
                    code: finalStatus.error?.code ?? 'INTERNAL',
                    message:
                        finalStatus.error?.message ?? 'export failed',
                });
            }

            const { downloadUrl } = await getExportDownload(job.jobId, {
                signal: controller.signal,
            });
            const link = document.createElement('a');
            link.href = downloadUrl;
            link.download = `${story.title}.epub`;
            document.body.appendChild(link);
            link.click();
            link.remove();

            setEpubStatus(t('reader.epubReady'));
            if (voiceEnabled) speak(t('reader.epubReady'));
        } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
                return;
            }

            // Any export failure speaks the same localized message: the
            // button context already says what failed.
            setEpubStatus(t('reader.epubFailed'));
            if (voiceEnabled) speak(t('reader.epubFailed'));
        } finally {
            setIsExportingEpub(false);
            setTimeout(() => setEpubStatus(''), 5000);
        }
    };

    const generatePdfWithDedication = async (
        dedication?: { text: string; position: 'start' | 'end' },
    ) => {
        if (isExporting) return;
        setIsExporting(true);
        setExportStatus('Iniciando...');
        if (voiceEnabled) speak('Generando tu cuento en PDF, por favor espera un momento.');

        try {
            await generateStoryPDF({
                title: story.title,
                content: story.content || '',
                protagonist: story.protagonist,
                scenery: story.scenery,
                mission: story.mission,
                style: story.style,
                pages: story.pages,
                dedication,
                onProgress: (status) => setExportStatus(status),
            });

            setExportStatus('¡Listo!');
            if (voiceEnabled) speak('Tu PDF ha sido descargado correctamente.');
            setDialog(null);
        } catch (error) {
            console.error(error);
            setExportStatus('Error al generar PDF');
            if (voiceEnabled) speak('Hubo un error al generar el PDF.');
        } finally {
            setIsExporting(false);
            setTimeout(() => setExportStatus(''), 5000);
        }
    };

    const openDedicationForm = () => {
        const parsed = parseExistingDedication(story);
        setDedicationName(parsed.name);
        setDedicationReason(parsed.reason);
        setDedicationPosition(
            story.dedication_position === 'end' ? 'end' : 'start',
        );
        setDedicationError('');
        setDialog('dedication');

        if (studentId) {
            void listProfileContacts(studentId)
                .then(setContacts)
                .catch((error) => {
                    console.error('Error loading contacts:', error);
                });
        }
    };

    const handleExportClick = () => {
        if (isExporting) return;
        setDialog('choice');
        if (voiceEnabled) speak('¿Este cuento lleva dedicatoria?');
    };

    const handleDownloadWithoutDedication = () => {
        setDialog(null);
        void generatePdfWithDedication(undefined);
    };

    const handleDownloadWithDedication = async () => {
        const name = dedicationName.trim();
        if (!name || isExporting || isSavingDedication) return;

        const reason = dedicationReason.trim();
        const text = reason ? `Para ${name}: ${reason}` : `Para ${name}`;
        const position = dedicationPosition;

        setIsSavingDedication(true);
        setDedicationError('');
        try {
            let finalText = text;

            if (bookId) {
                const updated = await saveBookDedication(bookId, {
                    to: name,
                    reason: reason || undefined,
                    position,
                });
                finalText = updated.dedicationTo
                    ? updated.dedicationReason
                        ? `Para ${updated.dedicationTo}: ${updated.dedicationReason}`
                        : `Para ${updated.dedicationTo}`
                    : typeof updated.dedication === 'string'
                      ? updated.dedication
                      : text;
            }

            onDedicationChange?.({ text: finalText, position });
            await generatePdfWithDedication({ text: finalText, position });
        } catch (error) {
            console.error('Error saving dedication:', error);
            setDedicationError(t('reader.dedicationError'));
            if (voiceEnabled) speak(t('reader.dedicationError'));
        } finally {
            setIsSavingDedication(false);
        }
    };

    const handleClearDedication = async () => {
        if (!bookId || isSavingDedication) return;

        setIsSavingDedication(true);
        setDedicationError('');
        try {
            await clearBookDedication(bookId);
            onDedicationChange?.(null);
            setDedicationName('');
            setDedicationReason('');
            if (voiceEnabled) speak(t('reader.dedicationRemoved'));
            setDialog(null);
        } catch (error) {
            console.error('Error clearing dedication:', error);
            setDedicationError(t('reader.dedicationError'));
            if (voiceEnabled) speak(t('reader.dedicationError'));
        } finally {
            setIsSavingDedication(false);
        }
    };

    const detailOptions: ScanOption[] = useMemo(() => {
        const options: ScanOption[] = [
            {
                id: 'read',
                label: t('reader.readBook'),
                icon: 'auto_stories',
                description: 'Abrir el libro y leer la historia',
            },
            {
                id: 'pdf',
                label: t('reader.downloadPdf'),
                icon: 'picture_as_pdf',
                description: designId
                    ? (designPdfStatus || t('reader.designPdfGenerating'))
                    : 'Descargar el cuento en PDF',
            },
        ];

        if (bookId) {
            options.push({
                id: 'epub',
                label: t('reader.epubDownload'),
                icon: 'book',
                description: epubStatus || t('reader.epubDownload'),
            });
        }

        if (bookId) {
            options.push({
                id: 'favorite',
                label: isFavorite
                    ? t('reader.favoriteRemove')
                    : t('reader.favoriteAdd'),
                icon: isFavorite ? 'star' : 'star_border',
                description: isFavorite
                    ? t('reader.favoriteRemove')
                    : t('reader.favoriteAdd'),
            });
        }

        options.push(
            {
                id: 'back',
                label: t('reader.backToLibrary'),
                icon: 'arrow_back',
                description: 'Volver a la biblioteca',
            },
            {
                id: 'menu',
                label: t('reader.goMenu'),
                icon: 'home',
                description: 'Volver al menú principal',
            },
        );

        return options;
    }, [
        bookId,
        designId,
        designPdfStatus,
        epubStatus,
        isFavorite,
    ]);

    const handleActionSelect = (option: ScanOption) => {
        switch (option.id) {
            case 'read':
                onRead();
                break;
            case 'pdf':
                if (designId) void handleGenerateDesignPDF();
                else handleExportClick();
                break;
            case 'epub':
                void handleGenerateEPUB();
                break;
            case 'favorite':
                void handleToggleFavorite();
                break;
            case 'back':
                onBack();
                break;
            case 'menu':
                onGoMenu();
                break;
        }
    };

    const scanPaused = isPaused || dialog !== null;
    const statusMessage =
        exportStatus ||
        epubStatus ||
        designPdfStatus ||
        dedicationError ||
        favoriteStatus;
    const storySize = normalizeStorySize(story.storySize);
    const audience = normalizeAudience(story.audience);

    return (
        <>
            <FocusStage
                options={detailOptions}
                onSelect={handleActionSelect}
                mapTitle="Acciones del cuento"
                stepLabel="Detalles del cuento"
                studentName={studentName}
                studentIcon={studentIcon}
                columns={columns}
                scanInterval={scanInterval}
                soundEnabled={soundEnabled}
                voiceEnabled={voiceEnabled}
                isPaused={scanPaused}
                descriptionFor={(option) => option.description}
                stageTop={
                    <div className="flex flex-col items-center gap-2">
                        <div className="story-detail-hero flex items-center gap-3">
                            <div className="story-detail-cover h-28 w-20 flex-none overflow-hidden rounded-xl border border-white/15 bg-slate-800 shadow-lg">
                                {coverImage ? (
                                    <img
                                        src={coverImage}
                                        alt={story.title}
                                        className="h-full w-full object-cover"
                                    />
                                ) : (
                                    <div className="flex h-full w-full items-center justify-center bg-slate-700">
                                        <span
                                            className="material-symbols-outlined text-3xl text-slate-400"
                                            aria-hidden="true"
                                        >
                                            auto_stories
                                        </span>
                                    </div>
                                )}
                            </div>
                            <div className="story-detail-meta max-w-[30ch] text-left">
                                <h1 className="text-lg font-black leading-tight text-white md:text-2xl">
                                    {story.title}
                                </h1>
                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                    {story.protagonist && (
                                        <span className="rounded-full border border-primary/20 bg-primary/20 px-2 py-0.5 text-xs font-bold text-primary">
                                            {story.protagonist}
                                        </span>
                                    )}
                                    {story.scenery && (
                                        <span className="rounded-full border border-blue-500/20 bg-blue-500/20 px-2 py-0.5 text-xs font-bold text-blue-400">
                                            {story.scenery}
                                        </span>
                                    )}
                                    {story.style && (
                                        <span className="rounded-full border border-purple-500/20 bg-purple-500/20 px-2 py-0.5 text-xs font-bold text-purple-400">
                                            {story.style}
                                        </span>
                                    )}
                                </div>
                                {story.mission && (
                                    <p className="mt-1 text-xs text-slate-400">
                                        Misión: {story.mission}
                                    </p>
                                )}
                                {storySize && (
                                    <p className="mt-1 text-xs text-slate-300">
                                        {t('reader.bookSizeLabel', {
                                            size: t(STORY_SIZE_LABEL_KEYS[storySize]),
                                        })}
                                    </p>
                                )}
                                {audience && (
                                    <p className="mt-1 text-xs text-slate-300">
                                        {t('reader.bookAudienceLabel', {
                                            audience: t(AUDIENCE_LABEL_KEYS[audience]),
                                        })}
                                    </p>
                                )}
                                {story.customStructure && (
                                    <p className="mt-1 text-xs text-slate-400">
                                        {t('reader.customStructureLabel', {
                                            structure: story.customStructure,
                                        })}
                                    </p>
                                )}
                            </div>
                        </div>
                        {statusMessage && (
                            <p
                                aria-live="polite"
                                className={`text-sm ${
                                    dedicationError || exportStatus.includes('Error')
                                        ? 'text-red-300'
                                        : 'text-slate-300'
                                }`}
                            >
                                {statusMessage}
                            </p>
                        )}
                    </div>
                }
                mapExtra={
                    <p className="mb-2 text-xs text-slate-400">
                        {t('reader.detailHint')}
                    </p>
                }
            />

            {/* Choice dialog: dedicated or not (SPEC-037 D2) */}
            {dialog === 'choice' && (
                <div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
                    <div
                        ref={dialogRef}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="pdf-choice-title"
                        className="modal-surface modal-surface--scroll w-full max-w-lg rounded-3xl border border-slate-700 bg-slate-900 p-6 shadow-2xl md:p-8"
                    >
                        <div className="modal-header mb-4 flex items-center justify-between gap-3">
                            <h2
                                id="pdf-choice-title"
                                className="flex items-center gap-2 text-2xl font-bold text-white"
                            >
                                <span className="material-symbols-outlined text-primary" aria-hidden="true">
                                    picture_as_pdf
                                </span>
                                {t('reader.pdfChoiceTitle')}
                            </h2>
                            <button
                                type="button"
                                onClick={closeDialog}
                                aria-label={t('reader.dedicationClose')}
                                className="flex min-h-11 min-w-11 items-center justify-center rounded-xl text-gray-300 hover:bg-white/10 hover:text-white"
                            >
                                <span className="material-symbols-outlined" aria-hidden="true">
                                    close
                                </span>
                            </button>
                        </div>
                        <p className="mb-6 text-base text-slate-300">
                            {t('reader.pdfChoiceQuestion')}
                        </p>
                        <div className="flex flex-col gap-3">
                            <button
                                ref={choiceInitialRef}
                                type="button"
                                {...pressProps(openDedicationForm)}
                                className="flex min-h-14 w-full items-center justify-center gap-3 rounded-2xl bg-primary px-4 py-3 text-lg font-bold text-white transition hover:bg-primary/90"
                            >
                                <span className="material-symbols-outlined" aria-hidden="true">
                                    favorite
                                </span>
                                {t('reader.pdfDedicatedOption')}
                            </button>
                            <button
                                type="button"
                                {...pressProps(handleDownloadWithoutDedication)}
                                className="flex min-h-14 w-full items-center justify-center gap-3 rounded-2xl bg-white px-4 py-3 text-lg font-bold text-slate-900 transition hover:bg-gray-100"
                            >
                                <span className="material-symbols-outlined" aria-hidden="true">
                                    download
                                </span>
                                {t('reader.pdfNoDedicationOption')}
                            </button>
                            <button
                                type="button"
                                onClick={closeDialog}
                                className="min-h-12 w-full rounded-2xl bg-white/5 px-4 py-3 font-bold text-slate-200 transition hover:bg-white/10"
                            >
                                {t('reader.dedicationClose')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Dedication form dialog (SPEC-022 / SPEC-037) */}
            {dialog === 'dedication' && (
                <div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
                    <div
                        ref={dialogRef}
                        role="dialog"
                        aria-modal="true"
                        aria-label="Agregar Dedicatoria"
                        className="modal-surface modal-surface--scroll max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-3xl border border-slate-700 bg-slate-900 p-6 shadow-2xl md:p-8"
                    >
                        <div className="modal-header mb-4 flex items-center justify-between gap-3">
                            <h2 className="flex items-center gap-2 text-2xl font-bold text-white">
                                <span className="material-symbols-outlined text-primary" aria-hidden="true">
                                    favorite
                                </span>
                                Agregar Dedicatoria
                            </h2>
                            <button
                                type="button"
                                onClick={closeDialog}
                                disabled={isExporting || isSavingDedication}
                                aria-label={t('reader.dedicationClose')}
                                className="flex min-h-11 min-w-11 items-center justify-center rounded-xl text-gray-300 hover:bg-white/10 hover:text-white disabled:opacity-40"
                            >
                                <span className="material-symbols-outlined" aria-hidden="true">
                                    close
                                </span>
                            </button>
                        </div>

                        <div className="space-y-4">
                            <p className="text-xs text-gray-400">
                                {t('reader.dedicationPrivacy')}
                            </p>

                            {contacts.length > 0 && (
                                <div className="flex flex-wrap gap-2">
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
                                                    ? 'border-primary bg-primary/20 text-white'
                                                    : 'border-white/10 text-gray-300 hover:border-white/30'
                                            }`}
                                            disabled={isExporting}
                                        >
                                            {contact.name} · {contact.relationship}
                                        </button>
                                    ))}
                                </div>
                            )}

                            <div>
                                <label
                                    htmlFor="story-dedication-name"
                                    className="mb-1 block text-sm font-bold text-gray-300"
                                >
                                    {t('reader.dedicationName')}
                                </label>
                                <input
                                    id="story-dedication-name"
                                    ref={dedicationNameRef}
                                    type="text"
                                    value={dedicationName}
                                    onChange={(event) =>
                                        setDedicationName(event.target.value)
                                    }
                                    maxLength={80}
                                    placeholder="Para mi querido..."
                                    className="min-h-11 w-full rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 text-white focus:border-primary focus:outline-none"
                                    disabled={isExporting || isSavingDedication}
                                />
                            </div>

                            <div>
                                <label
                                    htmlFor="story-dedication-reason"
                                    className="mb-1 block text-sm font-bold text-gray-300"
                                >
                                    {t('reader.dedicationReason')}
                                </label>
                                <textarea
                                    id="story-dedication-reason"
                                    value={dedicationReason}
                                    onChange={(event) =>
                                        setDedicationReason(event.target.value)
                                    }
                                    maxLength={200}
                                    className="min-h-[96px] w-full rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 text-white focus:border-primary focus:outline-none"
                                    disabled={isExporting || isSavingDedication}
                                />
                            </div>

                            <div>
                                <p className="mb-2 text-sm font-bold text-gray-300">
                                    {t('reader.dedicationPosition')}
                                </p>
                                <div className="grid grid-cols-2 gap-3">
                                    {([
                                        { value: 'start', label: t('reader.dedicationStart') },
                                        { value: 'end', label: t('reader.dedicationEnd') },
                                    ] as const).map((option) => (
                                        <button
                                            key={option.value}
                                            type="button"
                                            {...pressProps(() =>
                                                setDedicationPosition(option.value),
                                            )}
                                            className={`min-h-12 rounded-xl border-2 p-3 font-bold transition-all ${
                                                dedicationPosition === option.value
                                                    ? 'border-primary bg-primary/20 text-white'
                                                    : 'border-slate-700 bg-slate-800 text-gray-300 hover:border-slate-500'
                                            }`}
                                            disabled={isExporting}
                                        >
                                            {option.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {dedicationError && (
                                <p
                                    role="alert"
                                    className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200"
                                >
                                    {dedicationError}
                                </p>
                            )}

                            <button
                                type="button"
                                {...pressProps(() => void handleDownloadWithDedication())}
                                disabled={
                                    !dedicationName.trim() ||
                                    isExporting ||
                                    isSavingDedication
                                }
                                className={`flex min-h-14 w-full items-center justify-center gap-2 rounded-xl py-4 text-lg font-bold transition-all ${
                                    isExporting || isSavingDedication
                                        ? 'cursor-wait bg-gray-600 text-white'
                                        : 'bg-white text-slate-900 hover:bg-gray-100'
                                } disabled:opacity-50`}
                            >
                                {isExporting || isSavingDedication ? (
                                    <>
                                        <span
                                            className="material-symbols-outlined animate-spin"
                                            aria-hidden="true"
                                        >
                                            progress_activity
                                        </span>
                                        {exportStatus || 'Generando...'}
                                    </>
                                ) : (
                                    <>
                                        <span className="material-symbols-outlined" aria-hidden="true">
                                            download
                                        </span>
                                        {t('reader.downloadPdf')}
                                    </>
                                )}
                            </button>

                            {bookId && story.dedication_to && (
                                <button
                                    type="button"
                                    {...pressProps(() => void handleClearDedication())}
                                    disabled={isExporting || isSavingDedication}
                                    className="min-h-12 w-full rounded-xl bg-white/5 px-4 py-3 font-bold text-gray-200 transition hover:bg-white/10 disabled:opacity-40"
                                >
                                    {t('reader.dedicationClear')}
                                </button>
                            )}

                            <button
                                type="button"
                                onClick={closeDialog}
                                disabled={isExporting || isSavingDedication}
                                className="min-h-12 w-full rounded-xl bg-white/5 px-4 py-3 font-bold text-gray-200 transition hover:bg-white/10 disabled:opacity-40"
                            >
                                {t('reader.dedicationClose')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

export default StoryDetails;
