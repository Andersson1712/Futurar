import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    createActionItem,
    deleteActionItem,
    listActionOptions,
    listActions,
    listProfileItems,
    saveProfileItems,
    updateOption,
    type ActionOptionPayload,
    type OptionPatch,
    type ProfileItemPayload,
} from '../services/backendActions';
import {
    createProfileContact,
    deleteProfileContact,
    listProfileContacts,
    updateProfileContact,
    type ProfileContactPayload,
} from '../services/backendContacts';
import type { Student, StudentSettings } from '../types/database';
import { ApiError } from '../services/backendApi';
import {
    ASSISTIVE_DEVICES,
    EMPTY_PROTAGONIST_TRAITS,
    PROTAGONIST_ASSISTIVE_DEVICES_MAX,
    PROTAGONIST_TRAITS_MAX_LENGTH,
    deleteProtagonistPhoto,
    generateCharacterSheet,
    getCurrentProfileProtagonistPhoto,
    getProtagonistPhoto,
    isFeatureDisabledError,
    protagonistErrorMessage,
    protagonistPhotoId,
    updateProtagonistTraits,
    uploadProtagonistPhoto,
    type AssistiveDevice,
    type ProtagonistPhotoPayload,
    type ProtagonistTraitsDto,
} from '../services/backendProtagonist';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { t } from '../utils/messages';
import {
    READING_SPEEDS,
    READING_SPEED_LABEL_KEYS,
} from '../utils/storySettings';

interface StudentWithSettings extends Student {
    student_settings?: StudentSettings | null;
}

interface StudentEditorProps {
    student: StudentWithSettings | null;
    onSave: (studentData: Partial<Student>, settingsData: Partial<StudentSettings>) => void;
    onCancel: () => void;
    iconOptions: string[];
}

// Icon mapping based on element name keywords
const getIconForLabel = (label: string, category: string): string => {
    const labelLower = label.toLowerCase();

    // Protagonist icons
    if (category === 'protagonist') {
        if (labelLower.includes('animal') || labelLower.includes('perro') || labelLower.includes('gato')) return 'pets';
        if (labelLower.includes('persona') || labelLower.includes('niño') || labelLower.includes('niña')) return 'face_6';
        if (labelLower.includes('robot')) return 'smart_toy';
        if (labelLower.includes('fantasía') || labelLower.includes('dragon') || labelLower.includes('unicornio')) return 'auto_fix';
        if (labelLower.includes('superhero') || labelLower.includes('héroe')) return 'bolt';
        if (labelLower.includes('princesa') || labelLower.includes('príncipe')) return 'diamond';
        return 'face';
    }

    // Scenario icons
    if (category === 'scenario') {
        if (labelLower.includes('selva') || labelLower.includes('bosque')) return 'forest';
        if (labelLower.includes('espacio') || labelLower.includes('planeta')) return 'rocket_launch';
        if (labelLower.includes('castillo') || labelLower.includes('palacio')) return 'castle';
        if (labelLower.includes('mar') || labelLower.includes('océano') || labelLower.includes('agua')) return 'water';
        if (labelLower.includes('ciudad')) return 'location_city';
        if (labelLower.includes('montaña')) return 'terrain';
        if (labelLower.includes('desierto')) return 'wb_sunny';
        if (labelLower.includes('playa')) return 'beach_access';
        return 'landscape';
    }

    // Mission icons
    if (category === 'mission') {
        if (labelLower.includes('explorar') || labelLower.includes('aventura')) return 'explore';
        if (labelLower.includes('rescatar') || labelLower.includes('salvar')) return 'volunteer_activism';
        if (labelLower.includes('descubrir') || labelLower.includes('buscar')) return 'search';
        if (labelLower.includes('proteger') || labelLower.includes('defender')) return 'shield';
        if (labelLower.includes('aprender')) return 'school';
        if (labelLower.includes('amigo') || labelLower.includes('amistad')) return 'people';
        if (labelLower.includes('encontrar') || labelLower.includes('tesoro')) return 'emoji_events';
        return 'flag';
    }

    // Style icons
    if (category === 'style') {
        if (labelLower.includes('acuarela') || labelLower.includes('agua')) return 'water_drop';
        if (labelLower.includes('cartoon') || labelLower.includes('animado')) return 'animation';
        if (labelLower.includes('realista') || labelLower.includes('foto')) return 'camera';
        if (labelLower.includes('pixel')) return 'grid_on';
        if (labelLower.includes('3d')) return 'view_in_ar';
        if (labelLower.includes('comic')) return 'auto_stories';
        return 'palette';
    }

    return 'category';
};

// Element section component
interface ElementEntry {
    id: string;
    label: string;
    icon: string;
    isEnabled: boolean;
    level: number;
}

interface ElementSectionProps {
    title: string;
    icon: string;
    elements: ElementEntry[];
    onToggle: (id: string, enabled: boolean) => void;
    onDelete: (id: string) => void;
    onAdd: (label: string) => void;
    maxEnabled: number;
    maxPerPage: number;
    optionId: string;
    onSaveQuota: (optionId: string, patch: OptionPatch) => void;
}

const ElementSection: React.FC<ElementSectionProps> = ({
    title,
    icon,
    elements,
    onToggle,
    onDelete,
    onAdd,
    maxEnabled,
    maxPerPage,
    optionId,
    onSaveQuota
}) => {
    const [newLabel, setNewLabel] = useState('');
    const [showAddForm, setShowAddForm] = useState(false);
    // SPEC-023C quota editor: local draft follows the stored quota and is
    // only pushed through onSaveQuota (PATCH options/:id) on explicit save.
    const [quotaMaxEnabled, setQuotaMaxEnabled] = useState(String(maxEnabled));
    const [quotaMaxPerPage, setQuotaMaxPerPage] = useState(String(maxPerPage));

    const enabledCount = elements.filter(e => e.isEnabled).length;
    const levelCount = (level: number) =>
        elements.filter(e => e.isEnabled && e.level === level).length;
    const canEnable = (element: ElementEntry) =>
        element.isEnabled ||
        (enabledCount < maxEnabled && levelCount(element.level) < maxPerPage);

    const handleAdd = () => {
        if (newLabel.trim()) {
            onAdd(newLabel.trim());
            setNewLabel('');
            setShowAddForm(false);
        }
    };

    const handleSaveQuota = () => {
        const parsedMaxEnabled = Number.parseInt(quotaMaxEnabled, 10);
        const parsedMaxPerPage = Number.parseInt(quotaMaxPerPage, 10);

        if (
            !Number.isInteger(parsedMaxEnabled) ||
            !Number.isInteger(parsedMaxPerPage)
        ) {
            return;
        }

        onSaveQuota(optionId, {
            // Server clamps to 1-12 (UpdateOptionDto); mirror the range here
            // so an out-of-range draft never leaves the editor.
            maxEnabled: Math.min(12, Math.max(1, parsedMaxEnabled)),
            maxPerPage: Math.min(12, Math.max(1, parsedMaxPerPage)),
        });
    };

    return (
        <div className="bg-background-dark rounded-xl p-4 border border-border-accent">
            <div className="element-card-header flex items-center justify-between mb-4">
                {/* h2 under the page h1: axe heading-order stays clean. */}
                <h2 className="font-bold text-lg flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary">
                        {icon}
                    </span>
                    {title}
                </h2>
                <span className={`text-sm font-bold px-2 py-1 rounded-full ${enabledCount >= maxEnabled ? 'bg-amber-500/20 text-amber-400' : 'bg-primary/20 text-primary'
                    }`}>
                    {enabledCount}/{maxEnabled} habilitados · {maxPerPage}/página
                </span>
            </div>

            {/* SPEC-023C quota editor: raising the quota lets the teacher
                enable more items; the client-side toggle/add caps stay. */}
            <div className="flex flex-wrap items-end gap-2 mb-4">
                <label
                    htmlFor={`quota-max-enabled-${optionId}`}
                    className="flex flex-col gap-1 text-sm font-medium text-gray-400"
                >
                    {t('editor.quotaMaxEnabled')}
                    <input
                        id={`quota-max-enabled-${optionId}`}
                        type="number"
                        min={1}
                        max={12}
                        value={quotaMaxEnabled}
                        onChange={(e) => setQuotaMaxEnabled(e.target.value)}
                        aria-label={t('editor.quotaMaxEnabled')}
                        className="w-20 min-h-11 bg-surface-dark border border-border-accent rounded-lg px-3 py-2 text-white focus:border-primary focus:outline-none"
                    />
                </label>
                <label
                    htmlFor={`quota-max-per-page-${optionId}`}
                    className="flex flex-col gap-1 text-sm font-medium text-gray-400"
                >
                    {t('editor.quotaMaxPerPage')}
                    <input
                        id={`quota-max-per-page-${optionId}`}
                        type="number"
                        min={1}
                        max={12}
                        value={quotaMaxPerPage}
                        onChange={(e) => setQuotaMaxPerPage(e.target.value)}
                        aria-label={t('editor.quotaMaxPerPage')}
                        className="w-20 min-h-11 bg-surface-dark border border-border-accent rounded-lg px-3 py-2 text-white focus:border-primary focus:outline-none"
                    />
                </label>
                <button
                    type="button"
                    onClick={handleSaveQuota}
                    className="min-h-11 px-4 py-2 bg-white/10 hover:bg-white/20 rounded-lg font-bold transition-colors"
                >
                    {t('editor.quotaSave')}
                </button>
            </div>

            <div className="space-y-2 mb-4">
                {elements.map(element => (
                    <div
                        key={element.id}
                        className={`flex items-center justify-between p-3 rounded-lg border transition-all ${element.isEnabled
                            ? 'bg-primary/10 border-primary/30'
                            : 'bg-white/5 border-white/10'
                            }`}
                    >
                        <div className="flex items-center gap-3">
                            <span className={`material-symbols-outlined ${element.isEnabled ? 'text-primary' : 'text-gray-400'}`}>
                                {element.icon}
                            </span>
                            <span className={element.isEnabled ? 'text-white' : 'text-gray-400'}>
                                {element.label}
                            </span>
                        </div>
                        <div className="flex items-center gap-2">
                            {/* Toggle button */}
                            <button
                                type="button"
                                aria-label={`${element.label}: ${element.isEnabled ? t('editor.disable') : t('editor.enable')}`}
                                aria-pressed={element.isEnabled}
                                onClick={() => {
                                    if (!canEnable(element)) {
                                        alert(
                                            enabledCount >= maxEnabled
                                                ? t('editor.limitOption')
                                                : t('editor.limitPage'),
                                        );
                                        return;
                                    }
                                    onToggle(element.id, !element.isEnabled);
                                }}
                                className="flex min-h-11 min-w-11 items-center justify-center"
                            >
                                <span className={`relative block w-12 h-6 rounded-full transition-colors ${element.isEnabled ? 'bg-primary' : 'bg-gray-600'
                                    }`}>
                                    <span className={`absolute top-0.5 left-0 w-5 h-5 bg-white rounded-full transition-transform ${element.isEnabled ? 'translate-x-6' : 'translate-x-0.5'
                                    }`} />
                                </span>
                            </button>
                            {/* Delete button */}
                            <button
                                type="button"
                                onClick={() => {
                                    if (confirm(`¿Eliminar "${element.label}"?`)) {
                                        onDelete(element.id);
                                    }
                                }}
                                className="flex min-h-11 min-w-11 items-center justify-center p-1.5 hover:bg-red-500/20 rounded-lg text-red-400 hover:text-red-300 transition-colors"
                            >
                                <span className="material-symbols-outlined text-sm">delete</span>
                            </button>
                        </div>
                    </div>
                ))}

                {elements.length === 0 && (
                    <p className="text-gray-400 text-center py-4">No hay elementos. Agrega uno nuevo.</p>
                )}
            </div>

            {/* Add new element */}
            {showAddForm ? (
                <div className="element-add-form flex gap-2">
                    <input
                        type="text"
                        value={newLabel}
                        onChange={(e) => setNewLabel(e.target.value)}
                        placeholder="Nombre del elemento..."
                        className="flex-1 bg-surface-dark border border-border-accent rounded-lg px-3 py-2 text-white focus:border-primary focus:outline-none"
                        autoFocus
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') handleAdd();
                            if (e.key === 'Escape') setShowAddForm(false);
                        }}
                    />
                    <button
                        type="button"
                        onClick={handleAdd}
                        className="min-h-11 px-4 py-2 bg-primary hover:bg-primary/80 rounded-lg font-bold transition-colors"
                    >
                        Agregar
                    </button>
                    <button
                        type="button"
                        onClick={() => setShowAddForm(false)}
                        className="min-h-11 px-4 py-2 bg-white/10 hover:bg-white/20 rounded-lg transition-colors"
                    >
                        Cancelar
                    </button>
                </div>
            ) : (
                <button
                    type="button"
                    onClick={() => setShowAddForm(true)}
                    className="min-h-11 w-full py-2 border-2 border-dashed border-white/20 hover:border-primary/50 rounded-lg text-gray-400 hover:text-primary flex items-center justify-center gap-2 transition-colors"
                >
                    <span className="material-symbols-outlined">add</span>
                    Agregar nuevo
                </button>
            )}
        </div>
    );
};


const ASSISTIVE_DEVICE_LABEL_KEYS = {
    wheelchair: 'protagonist.deviceWheelchair',
    walker: 'protagonist.deviceWalker',
    eyeglasses: 'protagonist.deviceEyeglasses',
    hearingAid: 'protagonist.deviceHearingAid',
    other: 'protagonist.deviceOther',
} as const;

function formatProtagonistDateTime(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    try {
        return new Intl.DateTimeFormat('es-AR', {
            dateStyle: 'long',
            timeStyle: 'short',
        }).format(date);
    } catch {
        return date.toLocaleString('es-AR');
    }
}

function hasTraitValues(traits: ProtagonistTraitsDto): boolean {
    return (
        [
            traits.hairColor,
            traits.hairStyle,
            traits.skinTone,
            traits.eyeColor,
            traits.glasses,
            traits.freckles,
            traits.clothingHints,
            traits.distinguishingFeatures,
        ].some((value) => value.trim().length > 0) ||
        traits.assistiveDevices.length > 0
    );
}

function normalizeTraitsForCompare(traits: ProtagonistTraitsDto): string {
    return JSON.stringify({
        hairColor: traits.hairColor.trim(),
        hairStyle: traits.hairStyle.trim(),
        skinTone: traits.skinTone.trim(),
        eyeColor: traits.eyeColor.trim(),
        glasses: traits.glasses,
        freckles: traits.freckles,
        assistiveDevices: [...traits.assistiveDevices].sort(),
        clothingHints: traits.clothingHints.trim(),
        distinguishingFeatures: traits.distinguishingFeatures.trim(),
    });
}

const ProtagonistPanel: React.FC<{ profileId: string }> = ({ profileId }) => {
    const [photo, setPhoto] = useState<ProtagonistPhotoPayload | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [featureDisabled, setFeatureDisabled] = useState(false);
    const [consentAccepted, setConsentAccepted] = useState(false);
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
    const [isUploading, setIsUploading] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [status, setStatus] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [traits, setTraits] = useState<ProtagonistTraitsDto>({
        ...EMPTY_PROTAGONIST_TRAITS,
        assistiveDevices: [],
    });
    const [isSavingTraits, setIsSavingTraits] = useState(false);
    const [isGeneratingSheet, setIsGeneratingSheet] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const dialogRef = useRef<HTMLDivElement>(null);
    const cancelDeleteRef = useRef<HTMLButtonElement>(null);

    const closeDeleteDialog = useCallback(() => {
        if (isDeleting) return;
        setDeleteDialogOpen(false);
    }, [isDeleting]);

    useDialogA11y(dialogRef, deleteDialogOpen, closeDeleteDialog, {
        initialFocusRef: cancelDeleteRef,
    });

    useEffect(() => {
        let cancelled = false;
        setIsLoading(true);
        setError(null);

        void getCurrentProfileProtagonistPhoto(profileId)
            .then((current) => {
                if (cancelled) return;
                setPhoto(current);
            })
            .catch((err) => {
                if (cancelled) return;
                setPhoto(null);
                if (isFeatureDisabledError(err)) {
                    setFeatureDisabled(true);
                }
            })
            .finally(() => {
                if (!cancelled) setIsLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [profileId]);

    const photoTraitsKey = photo?.traits ? JSON.stringify(photo.traits) : '';
    useEffect(() => {
        if (!photo?.traits) return;
        setTraits({
            ...EMPTY_PROTAGONIST_TRAITS,
            ...photo.traits,
            assistiveDevices: [...(photo.traits.assistiveDevices ?? [])],
        });
    }, [photo?.id, photoTraitsKey]);

    useEffect(() => {
        if (
            !selectedFile ||
            typeof URL === 'undefined' ||
            typeof URL.createObjectURL !== 'function'
        ) {
            setLocalPreviewUrl(null);
            return;
        }

        const url = URL.createObjectURL(selectedFile);
        setLocalPreviewUrl(url);
        return () => {
            if (typeof URL.revokeObjectURL === 'function') {
                URL.revokeObjectURL(url);
            }
        };
    }, [selectedFile]);

    const handleFeatureError = (err: unknown) => {
        if (isFeatureDisabledError(err)) {
            setFeatureDisabled(true);
            setError(null);
            return;
        }
        setError(protagonistErrorMessage(err));
    };

    const handleUpload = async () => {
        if (
            featureDisabled ||
            !consentAccepted ||
            !selectedFile ||
            isUploading
        ) {
            return;
        }

        setIsUploading(true);
        setError(null);
        setStatus(t('protagonist.uploading'));
        setUploadProgress(15);

        let uploadedId = '';

        try {
            const uploaded = await uploadProtagonistPhoto({
                profileId,
                photo: selectedFile,
                consentAccepted: true,
            });
            uploadedId = uploaded.photoId;
            setUploadProgress(75);

            let detail: ProtagonistPhotoPayload = {
                id: uploaded.photoId,
                photoId: uploaded.photoId,
                profileId,
                status: 'uploaded',
                expiresAt: uploaded.expiresAt,
                mimeType: uploaded.mimeType,
                sizeBytes: uploaded.sizeBytes,
            };

            try {
                detail = await getProtagonistPhoto(uploaded.photoId);
            } catch {
                // Upload succeeded; keep the metadata returned by the upload.
            }

            setPhoto(detail);
            setSelectedFile(null);
            setConsentAccepted(false);
            setUploadProgress(100);
            setStatus(t('protagonist.uploadSuccess'));
        } catch (err) {
            handleFeatureError(err);
            setStatus(null);
            return;
        } finally {
            setIsUploading(false);
        }

        // SPEC-040: the AI analyzes the photo and builds the canonical sheet;
        // the adult never types traits by hand.
        if (uploadedId) {
            await runSheetGeneration(uploadedId);
        }
    };

    const handleToggleDevice = (device: AssistiveDevice) => {
        setTraits((prev) => {
            if (prev.assistiveDevices.includes(device)) {
                return {
                    ...prev,
                    assistiveDevices: prev.assistiveDevices.filter(
                        (item) => item !== device,
                    ),
                };
            }
            if (prev.assistiveDevices.length >= PROTAGONIST_ASSISTIVE_DEVICES_MAX) {
                return prev;
            }
            return {
                ...prev,
                assistiveDevices: [...prev.assistiveDevices, device],
            };
        });
    };

    const handleSaveTraits = async () => {
        const id = protagonistPhotoId(photo);
        if (!id || isSavingTraits || featureDisabled) return;

        setIsSavingTraits(true);
        setError(null);
        try {
            const updated = await updateProtagonistTraits(id, traits);
            setPhoto(updated);
            setStatus(t('protagonist.traitsSaved'));
        } catch (err) {
            handleFeatureError(err);
        } finally {
            setIsSavingTraits(false);
        }
    };

    const runSheetGeneration = async (photoId: string) => {
        setIsGeneratingSheet(true);
        setError(null);
        setStatus(t('protagonist.analyzingSheet'));

        try {
            const sheet = await generateCharacterSheet(photoId);
            let detail: ProtagonistPhotoPayload | null = null;

            try {
                detail = await getProtagonistPhoto(photoId);
            } catch {
                detail = null;
            }

            setPhoto((prev) => {
                const base = detail ?? prev;

                if (!base) return base;

                return {
                    ...base,
                    status: 'ready',
                    sheetPath: sheet.sheetPath,
                    traits: sheet.traits,
                    photoPreviewUrl: detail ? base.photoPreviewUrl : null,
                    previewUrl: detail ? base.previewUrl : null,
                };
            });
            setTraits({
                ...EMPTY_PROTAGONIST_TRAITS,
                ...sheet.traits,
                assistiveDevices: [...(sheet.traits.assistiveDevices ?? [])],
            });
            setStatus(t('protagonist.sheetReady'));
        } catch (err) {
            handleFeatureError(err);
            setStatus(null);
        } finally {
            setIsGeneratingSheet(false);
        }
    };

    const handleGenerateSheet = async () => {
        const id = protagonistPhotoId(photo);
        if (!id || isGeneratingSheet || isSavingTraits || featureDisabled) {
            return;
        }

        // Only persist manual edits. With an empty/unedited form the backend
        // analyzes the photo and generates the sheet on its own.
        const currentTraits = photo?.traits;
        const manualEdited =
            hasTraitValues(traits) &&
            (!currentTraits ||
                normalizeTraitsForCompare(currentTraits) !==
                    normalizeTraitsForCompare(traits));

        if (manualEdited) {
            setIsSavingTraits(true);
            setError(null);
            try {
                const updated = await updateProtagonistTraits(id, traits);
                setPhoto(updated);
            } catch (err) {
                handleFeatureError(err);
                return;
            } finally {
                setIsSavingTraits(false);
            }
        }

        await runSheetGeneration(id);
    };

    const handleConfirmDelete = async () => {
        const id = protagonistPhotoId(photo);
        if (!id || isDeleting) return;

        setIsDeleting(true);
        setError(null);
        try {
            await deleteProtagonistPhoto(id);
            setPhoto(null);
            setDeleteDialogOpen(false);
            setSelectedFile(null);
            setTraits({ ...EMPTY_PROTAGONIST_TRAITS, assistiveDevices: [] });
            setStatus(t('protagonist.deleted'));
        } catch (err) {
            handleFeatureError(err);
        } finally {
            setIsDeleting(false);
        }
    };

    const previewUrl =
        localPreviewUrl ??
        photo?.photoPreviewUrl ??
        photo?.previewUrl ??
        null;
    const controlsDisabled = featureDisabled;

    return (
        <div className="animate-fade-in flex-1 overflow-y-auto">
            <div className="p-4 bg-background-dark rounded-xl border border-border-accent mb-6">
                <h2 className="font-bold text-lg flex items-center gap-2 mb-2">
                    <span className="material-symbols-outlined text-primary" aria-hidden="true">
                        face_retouching_natural
                    </span>
                    {t('protagonist.title')}
                </h2>
                <p className="text-sm text-gray-400">{t('protagonist.description')}</p>

                {featureDisabled && (
                    <p
                        role="status"
                        aria-live="polite"
                        className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200"
                    >
                        {t('protagonist.featureDisabled')}
                    </p>
                )}

                {isLoading ? (
                    <p role="status" aria-live="polite" className="mt-4 text-sm text-gray-300">
                        {t('protagonist.loading')}
                    </p>
                ) : (
                    <>
                        {error && (
                            <p
                                role="alert"
                                className="mt-4 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200"
                            >
                                {error}
                            </p>
                        )}
                        {status && (
                            <p
                                role="status"
                                aria-live="polite"
                                className="mt-4 text-sm font-bold text-primary"
                            >
                                {status}
                            </p>
                        )}

                        <div className="mt-5 space-y-4">
                            <label
                                htmlFor="protagonist-consent"
                                className="flex min-h-11 items-start gap-3 rounded-xl border border-border-accent bg-surface-dark p-3 cursor-pointer"
                            >
                                <input
                                    id="protagonist-consent"
                                    type="checkbox"
                                    checked={consentAccepted}
                                    onChange={(event) =>
                                        setConsentAccepted(event.target.checked)
                                    }
                                    disabled={controlsDisabled || isUploading}
                                    aria-label={t('protagonist.consentLabel')}
                                    className="mt-0.5 size-6 flex-none accent-[#137fec]"
                                />
                                <span className="text-sm text-gray-200">
                                    {t('protagonist.consentLabel')}
                                </span>
                            </label>
                            {!consentAccepted && !featureDisabled && (
                                <p className="text-xs text-amber-300">
                                    {t('protagonist.consentRequired')}
                                </p>
                            )}

                            <div>
                                <label
                                    htmlFor="protagonist-photo-input"
                                    className="mb-2 block text-sm font-medium text-gray-300"
                                >
                                    {t('protagonist.fileLabel')}
                                </label>
                                <input
                                    id="protagonist-photo-input"
                                    type="file"
                                    accept="image/jpeg,image/png"
                                    disabled={controlsDisabled || isUploading}
                                    aria-label={t('protagonist.fileLabel')}
                                    onChange={(event) =>
                                        setSelectedFile(event.target.files?.[0] ?? null)
                                    }
                                    className="min-h-11 w-full rounded-xl border border-border-accent bg-surface-dark px-3 py-2 text-white file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:bg-primary file:px-4 file:text-white focus:border-primary focus:outline-none"
                                />
                                <p className="mt-2 text-xs text-gray-400">
                                    {t('protagonist.fileHint')}
                                </p>
                                {selectedFile && (
                                    <p className="mt-1 text-sm text-gray-200" aria-live="polite">
                                        {t('protagonist.fileSelected', {
                                            name: selectedFile.name,
                                        })}
                                    </p>
                                )}
                            </div>

                            <button
                                type="button"
                                onClick={() => void handleUpload()}
                                disabled={
                                    controlsDisabled ||
                                    isUploading ||
                                    !consentAccepted ||
                                    !selectedFile
                                }
                                aria-label={t('protagonist.upload')}
                                className="min-h-11 min-w-11 w-full rounded-xl bg-primary px-6 py-3 font-bold text-white transition-colors hover:bg-primary/80 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {isUploading
                                    ? t('protagonist.uploading')
                                    : t('protagonist.upload')}
                            </button>

                            {isUploading && (
                                <div
                                    role="progressbar"
                                    aria-label={t('protagonist.uploadProgress')}
                                    aria-valuemin={0}
                                    aria-valuemax={100}
                                    aria-valuenow={uploadProgress}
                                    className="h-3 w-full overflow-hidden rounded-full bg-slate-800"
                                >
                                    <div
                                        className="h-full rounded-full bg-primary transition-all"
                                        style={{ width: `${uploadProgress}%` }}
                                    />
                                </div>
                            )}

                            {previewUrl && (
                                <div className="overflow-hidden rounded-xl border border-border-accent bg-black/30 p-2">
                                    <img
                                        src={previewUrl}
                                        alt={t('protagonist.previewAlt')}
                                        className="mx-auto max-h-64 rounded-lg object-contain"
                                    />
                                </div>
                            )}

                            {photo?.sheetPreviewUrl && (
                                <div className="overflow-hidden rounded-xl border border-border-accent bg-white p-2">
                                    <img
                                        src={photo.sheetPreviewUrl}
                                        alt={t('protagonist.sheetPreviewAlt')}
                                        className="mx-auto max-h-64 rounded-lg object-contain"
                                    />
                                </div>
                            )}

                            {photo?.expiresAt && !photo.sheetPath && (
                                <p
                                    role="status"
                                    className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-3 text-sm text-blue-200"
                                >
                                    {t('protagonist.retentionNotice', {
                                        dateTime: formatProtagonistDateTime(
                                            photo.expiresAt,
                                        ),
                                    })}
                                </p>
                            )}
                        </div>

                        {photo && (
                            <div className="mt-6 border-t border-border-accent pt-5">
                                <h3 className="mb-2 text-base font-bold">
                                    {t('protagonist.traitsTitle')}
                                </h3>
                                <p className="mb-4 text-sm text-gray-400">
                                    {t('protagonist.traitsOptionalHint')}
                                </p>
                                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                    {(
                                        [
                                            ['hairColor', 'protagonist.hairColor'],
                                            ['hairStyle', 'protagonist.hairStyle'],
                                            ['skinTone', 'protagonist.skinTone'],
                                            ['eyeColor', 'protagonist.eyeColor'],
                                            ['glasses', 'protagonist.glasses'],
                                            ['freckles', 'protagonist.freckles'],
                                        ] as const
                                    ).map(([field, key]) => (
                                        <div key={field}>
                                            <label
                                                htmlFor={`protagonist-${field}`}
                                                className="mb-1 block text-sm font-medium text-gray-300"
                                            >
                                                {t(key)}
                                            </label>
                                            <input
                                                id={`protagonist-${field}`}
                                                type="text"
                                                value={traits[field]}
                                                maxLength={PROTAGONIST_TRAITS_MAX_LENGTH}
                                                disabled={controlsDisabled || isSavingTraits}
                                                aria-label={t(key)}
                                                onChange={(event) =>
                                                    setTraits((prev) => ({
                                                        ...prev,
                                                        [field]: event.target.value,
                                                    }))
                                                }
                                                className="min-h-11 w-full rounded-xl border border-border-accent bg-surface-dark px-3 py-2 text-white focus:border-primary focus:outline-none"
                                            />
                                        </div>
                                    ))}
                                </div>

                                <fieldset className="mt-4">
                                    <legend className="mb-2 text-sm font-medium text-gray-300">
                                        {t('protagonist.assistiveDevices')}
                                    </legend>
                                    <div className="flex flex-wrap gap-3">
                                        {ASSISTIVE_DEVICES.map((device) => (
                                            <label
                                                key={device}
                                                className="flex min-h-11 items-center gap-2 rounded-lg border border-border-accent px-3 cursor-pointer"
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={traits.assistiveDevices.includes(
                                                        device,
                                                    )}
                                                    disabled={controlsDisabled || isSavingTraits}
                                                    aria-label={t(
                                                        ASSISTIVE_DEVICE_LABEL_KEYS[device],
                                                    )}
                                                    onChange={() => handleToggleDevice(device)}
                                                    className="size-5 accent-[#137fec]"
                                                />
                                                <span className="text-sm">
                                                    {t(ASSISTIVE_DEVICE_LABEL_KEYS[device])}
                                                </span>
                                            </label>
                                        ))}
                                    </div>
                                </fieldset>

                                {(
                                    [
                                        ['clothingHints', 'protagonist.clothingHints'],
                                        [
                                            'distinguishingFeatures',
                                            'protagonist.distinguishingFeatures',
                                        ],
                                    ] as const
                                ).map(([field, key]) => (
                                    <div key={field} className="mt-4">
                                        <label
                                            htmlFor={`protagonist-${field}`}
                                            className="mb-1 block text-sm font-medium text-gray-300"
                                        >
                                            {t(key)}
                                        </label>
                                        <textarea
                                            id={`protagonist-${field}`}
                                            value={traits[field]}
                                            maxLength={PROTAGONIST_TRAITS_MAX_LENGTH}
                                            rows={2}
                                            disabled={controlsDisabled || isSavingTraits}
                                            aria-label={t(key)}
                                            onChange={(event) =>
                                                setTraits((prev) => ({
                                                    ...prev,
                                                    [field]: event.target.value,
                                                }))
                                            }
                                            className="min-h-11 w-full rounded-xl border border-border-accent bg-surface-dark px-3 py-2 text-white focus:border-primary focus:outline-none"
                                        />
                                    </div>
                                ))}
                                <p className="mt-2 text-xs text-gray-400">
                                    {t('protagonist.maxLengthHint')}
                                </p>

                                <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                                    <button
                                        type="button"
                                        onClick={() => void handleSaveTraits()}
                                        disabled={
                                            controlsDisabled ||
                                            isSavingTraits ||
                                            isGeneratingSheet
                                        }
                                        aria-label={t('protagonist.saveTraits')}
                                        className="min-h-11 min-w-11 flex-1 rounded-xl bg-white/10 px-4 py-3 font-bold transition-colors hover:bg-white/20 disabled:opacity-50"
                                    >
                                        {t('protagonist.saveTraits')}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => void handleGenerateSheet()}
                                        disabled={
                                            controlsDisabled ||
                                            isSavingTraits ||
                                            isGeneratingSheet
                                        }
                                        aria-label={t('protagonist.generateSheet')}
                                        className="min-h-11 min-w-11 flex-1 rounded-xl bg-primary px-4 py-3 font-bold text-white transition-colors hover:bg-primary/80 disabled:opacity-50"
                                    >
                                        {isGeneratingSheet
                                            ? t('protagonist.generatingSheet')
                                            : t('protagonist.generateSheet')}
                                    </button>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => setDeleteDialogOpen(true)}
                                    disabled={controlsDisabled || isDeleting}
                                    aria-label={t('protagonist.delete')}
                                    className="mt-3 min-h-11 min-w-11 w-full rounded-xl bg-red-500/20 px-4 py-3 font-bold text-red-300 transition-colors hover:bg-red-500/30 disabled:opacity-50"
                                >
                                    {t('protagonist.delete')}
                                </button>
                            </div>
                        )}
                    </>
                )}
            </div>

            {deleteDialogOpen && (
                <div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
                    <div
                        ref={dialogRef}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="protagonist-delete-title"
                        className="modal-surface modal-surface--scroll w-full max-w-lg rounded-3xl border border-slate-700 bg-slate-900 p-6 shadow-2xl md:p-8"
                    >
                        <h2
                            id="protagonist-delete-title"
                            className="mb-3 text-2xl font-bold text-white"
                        >
                            {t('protagonist.deleteTitle')}
                        </h2>
                        <p className="mb-6 text-base text-slate-300">
                            {t('protagonist.deleteQuestion')}
                        </p>
                        <div className="flex flex-col gap-3">
                            <button
                                ref={cancelDeleteRef}
                                type="button"
                                onClick={closeDeleteDialog}
                                disabled={isDeleting}
                                aria-label={t('protagonist.cancel')}
                                className="min-h-12 w-full rounded-2xl bg-white/10 px-4 py-3 font-bold text-white transition-colors hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
                            >
                                {t('protagonist.cancel')}
                            </button>
                            <button
                                type="button"
                                onClick={() => void handleConfirmDelete()}
                                disabled={isDeleting}
                                aria-label={t('protagonist.deleteConfirm')}
                                className="min-h-12 w-full rounded-2xl bg-red-500 px-4 py-3 font-bold text-white transition-colors hover:bg-red-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
                            >
                                {isDeleting
                                    ? t('protagonist.deleting')
                                    : t('protagonist.deleteConfirm')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

const StudentEditor: React.FC<StudentEditorProps> = ({
    student,
    onSave,
    onCancel,
    iconOptions
}) => {
    const [activeTab, setActiveTab] = useState<'profile' | 'config' | 'elements' | 'contacts' | 'protagonist'>('profile');
    const [isLoadingElements, setIsLoadingElements] = useState(false);

    const initialModules =
        student?.student_settings?.modules &&
        typeof student.student_settings.modules === 'object' &&
        !Array.isArray(student.student_settings.modules)
            ? (student.student_settings.modules as Record<string, boolean>)
            : {};

    // Student Data
    const [formData, setFormData] = useState({
        name: student?.name || '',
        avatar_icon: student?.avatar_icon || 'face',
        age: student?.age?.toString() || '',
        birthdate: student?.birthdate || '',
        notes: student?.notes || '',
        is_active: student?.is_active ?? true
    });

    // Settings Data
    const [settingsData, setSettingsData] = useState({
        scan_interval: student?.student_settings?.scan_interval || 3000,
        scan_columns: student?.student_settings?.scan_columns || 2,
        voice_feedback: student?.student_settings?.voice_feedback ?? true,
        sound_enabled: student?.student_settings?.sound_enabled ?? true,
        sweep_enabled: student?.student_settings?.sweep_enabled ?? true,
        input_mode: (student?.student_settings?.input_mode as string) || 'scan',
        font_size: (student?.student_settings?.font_size as string) || 'normal',
        line_height: (student?.student_settings?.line_height as string) || 'normal',
        bold_titles: student?.student_settings?.bold_titles ?? false,
        uppercase: student?.student_settings?.uppercase ?? false,
        voice_gender: (student?.student_settings?.voice_gender as string) || 'auto',
        modules: {
            create: initialModules.create ?? true,
            library: initialModules.library ?? true,
            design: initialModules.design ?? true,
            presentation: initialModules.presentation ?? true,
            communication: initialModules.communication ?? true
        },
        book_story_size: (student?.student_settings?.book_story_size as string) || 'medium',
        book_audience: (student?.student_settings?.book_audience as string) || 'child',
        book_reading_speed: (student?.student_settings?.book_reading_speed as string) || 'normal'
    });

    // Elements Data (SPEC-023 catalog)
    const [catalogOptions, setCatalogOptions] = useState<ActionOptionPayload[]>([]);
    const [profileItems, setProfileItems] = useState<Record<string, ProfileItemPayload>>({});
    const [elementsMessage, setElementsMessage] = useState<string | null>(null);

    // Contacts Data (SPEC-022)
    const [contacts, setContacts] = useState<ProfileContactPayload[]>([]);
    const [isLoadingContacts, setIsLoadingContacts] = useState(false);
    const [editingContactId, setEditingContactId] = useState<string | null>(null);
    const [contactMessage, setContactMessage] = useState<string | null>(null);
    const [contactForm, setContactForm] = useState({
        name: '',
        relationship: '',
        reason: ''
    });

    // Load elements when tab is selected and student exists
    useEffect(() => {
        if (activeTab === 'elements' && student?.id) {
            loadElements();
        }
    }, [activeTab, student?.id]);

    // Load contacts when tab is selected and student exists
    useEffect(() => {
        if (activeTab === 'contacts' && student?.id) {
            void loadContacts();
        }
    }, [activeTab, student?.id]);

    const loadContacts = async () => {
        if (!student?.id) return;

        setIsLoadingContacts(true);
        try {
            setContacts(await listProfileContacts(student.id));
        } catch (err) {
            console.error('Error loading contacts:', err);
        } finally {
            setIsLoadingContacts(false);
        }
    };

    const resetContactForm = () => {
        setContactForm({ name: '', relationship: '', reason: '' });
        setEditingContactId(null);
    };

    const showContactMessage = (message: string) => {
        setContactMessage(message);
        setTimeout(() => setContactMessage(null), 3000);
    };

    const handleSaveContact = async () => {
        if (
            !student?.id ||
            !contactForm.name.trim() ||
            !contactForm.relationship.trim()
        ) {
            return;
        }

        const input = {
            name: contactForm.name.trim(),
            relationship: contactForm.relationship.trim(),
            dedicationReason: contactForm.reason.trim() || undefined
        };

        try {
            if (editingContactId) {
                await updateProfileContact(editingContactId, input);
            } else {
                await createProfileContact(student.id, input);
            }

            resetContactForm();
            showContactMessage(t('editor.contactSaved'));
            await loadContacts();
        } catch (err) {
            console.error('Error saving contact:', err);
            showContactMessage(t('editor.contactError'));
        }
    };

    const handleEditContact = (contact: ProfileContactPayload) => {
        setEditingContactId(contact.id);
        setContactForm({
            name: contact.name,
            relationship: contact.relationship,
            reason: contact.dedicationReason ?? ''
        });
    };

    const handleDeleteContact = async (contactId: string) => {
        try {
            await deleteProfileContact(contactId);
            if (editingContactId === contactId) resetContactForm();
            await loadContacts();
        } catch (err) {
            console.error('Error deleting contact:', err);
            showContactMessage(t('editor.contactRemoveError'));
        }
    };

    const loadElements = async () => {
        if (!student?.id) return;

        setIsLoadingElements(true);
        try {
            const [actions, items] = await Promise.all([
                listActions(),
                listProfileItems(student.id)
            ]);
            const createAction = actions.find((action) => action.code === 'create');

            setCatalogOptions(
                createAction ? await listActionOptions(createAction.id) : []
            );
            setProfileItems(
                Object.fromEntries(items.map((item) => [item.itemId, item]))
            );
        } catch (err) {
            console.error('Error loading elements:', err);
        } finally {
            setIsLoadingElements(false);
        }
    };

    const handleToggleElement = async (itemId: string, enabled: boolean) => {
        if (!student?.id) return;

        setElementsMessage(null);
        try {
            const saved = await saveProfileItems(student.id, [
                { itemId, isEnabled: enabled }
            ]);
            setProfileItems(
                Object.fromEntries(saved.map((item) => [item.itemId, item]))
            );
        } catch (err) {
            console.error('Error toggling element:', err);
            if (err instanceof ApiError && err.code === 'LIMIT_EXCEEDED') {
                setElementsMessage(t('editor.limitExceeded'));
            }
        }
    };

    const handleDeleteElement = async (itemId: string) => {
        try {
            await deleteActionItem(itemId);
            await loadElements();
        } catch (err) {
            console.error('Error deleting element:', err);
        }
    };

    const handleAddElement = async (
        optionId: string,
        label: string,
        category: string
    ) => {
        const icon = getIconForLabel(label, category);

        try {
            await createActionItem(optionId, { label, icon });
            await loadElements();
        } catch (err) {
            console.error('Error adding element:', err);
        }
    };

    // SPEC-023C: teacher-facing quota editor backed by PATCH options/:id.
    const handleSaveQuota = async (optionId: string, patch: OptionPatch) => {
        setElementsMessage(null);
        try {
            const updated = await updateOption(optionId, patch);
            setCatalogOptions((prev) =>
                prev.map((option) =>
                    option.id === optionId ? { ...option, ...updated } : option,
                ),
            );
        } catch (err) {
            console.error('Error saving quota:', err);
            setElementsMessage(t('editor.quotaError'));
        }
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();

        if (!formData.name.trim()) {
            alert('El nombre es requerido');
            return;
        }

        onSave(
            {
                name: formData.name.trim(),
                avatar_icon: formData.avatar_icon,
                age: formData.age ? parseInt(formData.age) : null,
                birthdate: formData.birthdate || null,
                notes: formData.notes.trim() || null,
                is_active: formData.is_active
            },
            {
                scan_interval: settingsData.scan_interval,
                scan_columns: settingsData.scan_columns,
                voice_feedback: settingsData.voice_feedback,
                sound_enabled: settingsData.sound_enabled,
                sweep_enabled: settingsData.sweep_enabled,
                input_mode: settingsData.input_mode,
                font_size: settingsData.font_size,
                line_height: settingsData.line_height,
                bold_titles: settingsData.bold_titles,
                uppercase: settingsData.uppercase,
                voice_gender: settingsData.voice_gender,
                modules: settingsData.modules,
                book_story_size: settingsData.book_story_size,
                book_audience: settingsData.book_audience,
                book_reading_speed: settingsData.book_reading_speed
            }
        );
    };

    return (
        <div className="editor-shell min-h-[100dvh] bg-background-dark text-white p-6 flex flex-col">
            <div className="editor-container w-full max-w-4xl mx-auto flex flex-col flex-1 min-h-0 min-w-0">
                {/* Header */}
                <div className="editor-header flex items-center gap-4 mb-4">
                    <button
                        onClick={onCancel}
                        className="p-2 min-w-11 min-h-11 hover:bg-white/10 rounded-lg transition-colors"
                    >
                        <span className="material-symbols-outlined">arrow_back</span>
                    </button>
                    <h1 className="text-2xl font-black md:text-3xl break-words">
                        {student ? 'Editar Estudiante' : 'Nuevo Estudiante'}
                    </h1>
                </div>

                {/* Tabs */}
                <div className="tabs-scroll flex gap-4 mb-6 border-b border-white/10 overflow-x-auto">
                    <button
                        onClick={() => setActiveTab('profile')}
                        className={`px-4 py-3 font-bold border-b-2 transition-colors whitespace-nowrap ${activeTab === 'profile'
                            ? 'border-primary text-primary'
                            : 'border-transparent text-gray-400 hover:text-white'
                            }`}
                    >
                        Perfil General
                    </button>
                    <button
                        onClick={() => setActiveTab('config')}
                        className={`px-4 py-3 font-bold border-b-2 transition-colors whitespace-nowrap ${activeTab === 'config'
                            ? 'border-primary text-primary'
                            : 'border-transparent text-gray-400 hover:text-white'
                            }`}
                    >
                        Accesibilidad
                    </button>
                    {student && (
                        <button
                            onClick={() => setActiveTab('elements')}
                            className={`px-4 py-3 font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${activeTab === 'elements'
                                ? 'border-primary text-primary'
                                : 'border-transparent text-gray-400 hover:text-white'
                                }`}
                        >
                            <span className="material-symbols-outlined text-sm">auto_stories</span>
                            Elementos de Creación
                        </button>
                    )}
                    {student && (
                        <button
                            onClick={() => setActiveTab('contacts')}
                            className={`px-4 py-3 font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${activeTab === 'contacts'
                                ? 'border-primary text-primary'
                                : 'border-transparent text-gray-400 hover:text-white'
                                }`}
                        >
                            <span className="material-symbols-outlined text-sm">contacts</span>
                            {t('editor.contacts')}
                        </button>
                    )}
                    {student && (
                        <button
                            type="button"
                            onClick={() => setActiveTab('protagonist')}
                            aria-label={t('protagonist.tab')}
                            className={`min-h-11 px-4 py-3 font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${activeTab === 'protagonist'
                                ? 'border-primary text-primary'
                                : 'border-transparent text-gray-400 hover:text-white'
                                }`}
                        >
                            <span className="material-symbols-outlined text-sm" aria-hidden="true">photo_camera</span>
                            {t('protagonist.tab')}
                        </button>
                    )}
                </div>

                <form onSubmit={handleSubmit} className="editor-form bg-surface-dark rounded-2xl p-8 border border-border-accent flex-1 flex flex-col min-w-0">

                    {activeTab === 'profile' && (
                        <div className="animate-fade-in flex-1 overflow-y-auto">
                            {/* Selección de icono */}
                            <div className="mb-6">
                                <label className="block text-sm font-medium text-gray-400 mb-3">
                                    Icono del perfil
                                </label>
                                <div className="flex flex-wrap gap-3">
                                    {iconOptions.map(icon => (
                                        <button
                                            key={icon}
                                            type="button"
                                            onClick={() => setFormData(prev => ({ ...prev, avatar_icon: icon }))}
                                            className={`size-14 rounded-xl flex items-center justify-center transition-all ${formData.avatar_icon === icon
                                                ? 'bg-primary text-white scale-110 ring-2 ring-primary ring-offset-2 ring-offset-surface-dark'
                                                : 'bg-background-dark hover:bg-white/10'
                                                }`}
                                        >
                                            <span className="material-symbols-outlined text-2xl">{icon}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="editor-grid-2 grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                                {/* Nombre */}
                                <div>
                                    <label className="block text-sm font-medium text-gray-400 mb-2">
                                        Nombre del estudiante *
                                    </label>
                                    <input
                                        type="text"
                                        value={formData.name}
                                        onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                                        className="w-full bg-background-dark border border-border-accent rounded-xl px-4 py-3 text-white text-lg focus:border-primary focus:outline-none"
                                        placeholder="Ej: María García"
                                        required
                                    />
                                </div>

                                {/* Edad */}
                                <div>
                                    <label className="block text-sm font-medium text-gray-400 mb-2">
                                        Edad (opcional)
                                    </label>
                                    <input
                                        type="number"
                                        value={formData.age}
                                        onChange={(e) => setFormData(prev => ({ ...prev, age: e.target.value }))}
                                        className="w-full bg-background-dark border border-border-accent rounded-xl px-4 py-3 text-white focus:border-primary focus:outline-none"
                                        placeholder="Ej: 8"
                                        min="1"
                                        max="99"
                                    />
                                </div>

                                {/* Fecha de nacimiento */}
                                <div>
                                    <label className="block text-sm font-medium text-gray-400 mb-2">
                                        {t('editor.birthdate')}
                                    </label>
                                    <input
                                        type="date"
                                        value={formData.birthdate}
                                        onChange={(e) => setFormData(prev => ({ ...prev, birthdate: e.target.value }))}
                                        className="w-full bg-background-dark border border-border-accent rounded-xl px-4 py-3 text-white focus:border-primary focus:outline-none"
                                    />
                                </div>
                            </div>

                            {/* Notas */}
                            <div className="mb-6">
                                <label className="block text-sm font-medium text-gray-400 mb-2">
                                    Notas (opcional)
                                </label>
                                <textarea
                                    value={formData.notes}
                                    onChange={(e) => setFormData(prev => ({ ...prev, notes: e.target.value }))}
                                    className="w-full bg-background-dark border border-border-accent rounded-xl px-4 py-3 text-white focus:border-primary focus:outline-none resize-none"
                                    placeholder="Preferencias, necesidades especiales, observaciones..."
                                    rows={4}
                                />
                            </div>

                            {/* Estado activo */}
                            <div className="mb-8">
                                <label className="flex items-center justify-between cursor-pointer p-4 bg-background-dark rounded-xl border border-border-accent hover:border-gray-500 transition-colors">
                                    <div>
                                        <span className="font-medium">Estudiante activo</span>
                                        <p className="text-sm text-gray-400">
                                            Visible en la pantalla de inicio
                                        </p>
                                    </div>
                                    <div className="relative">
                                        <input
                                            type="checkbox"
                                            checked={formData.is_active}
                                            onChange={(e) => setFormData(prev => ({ ...prev, is_active: e.target.checked }))}
                                            className="sr-only peer"
                                        />
                                        <div className="w-14 h-8 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-6 peer-checked:after:border-white after:content-[''] after:absolute after:top-1 after:left-1 after:bg-white after:rounded-full after:h-6 after:w-6 after:transition-all peer-checked:bg-primary"></div>
                                    </div>
                                </label>
                            </div>
                        </div>
                    )}

                    {activeTab === 'config' && (
                        <div className="animate-fade-in space-y-6 flex-1 overflow-y-auto">
                            {/* Velocidad de barrido */}
                            <div className="p-4 bg-background-dark rounded-xl border border-border-accent">
                                <label className="block font-bold mb-4 flex items-center gap-2">
                                    <span className="material-symbols-outlined text-primary">speed</span>
                                    Velocidad de Barrido (Escaneo)
                                </label>
                                <div className="editor-grid-3 grid grid-cols-1 md:grid-cols-3 gap-4">
                                    {[
                                        { label: 'Lento (5s)', value: 5000 },
                                        { label: 'Normal (3s)', value: 3000 },
                                        { label: 'Rápido (1.5s)', value: 1500 }
                                    ].map(opt => (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => setSettingsData(prev => ({ ...prev, scan_interval: opt.value }))}
                                            className={`py-3 px-4 rounded-xl border-2 transition-all ${settingsData.scan_interval === opt.value
                                                ? 'border-primary bg-primary/20 text-white'
                                                : 'border-white/10 hover:border-white/30 text-gray-400'
                                                }`}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                                <p className="mt-3 text-sm text-gray-400">
                                    Tiempo que permanece seleccionada cada opción antes de pasar a la siguiente.
                                </p>
                            </div>

                            {/* Columnas Grid */}
                            <div className="p-4 bg-background-dark rounded-xl border border-border-accent">
                                <label className="block font-bold mb-4 flex items-center gap-2">
                                    <span className="material-symbols-outlined text-primary">grid_view</span>
                                    Distribución (Columnas)
                                </label>
                                <div className="flex gap-4">
                                    {[1, 2, 3, 4].map(cols => (
                                        <button
                                            key={cols}
                                            type="button"
                                            onClick={() => setSettingsData(prev => ({ ...prev, scan_columns: cols }))}
                                            className={`size-12 rounded-xl border-2 flex items-center justify-center text-lg font-bold transition-all ${settingsData.scan_columns === cols
                                                ? 'border-primary bg-primary/20 text-white'
                                                : 'border-white/10 hover:border-white/30 text-gray-400'
                                                }`}
                                        >
                                            {cols}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Asistente de Voz */}
                            <div className="p-4 bg-background-dark rounded-xl border border-border-accent">
                                <label className="flex items-center justify-between cursor-pointer">
                                    <div>
                                        <div className="flex items-center gap-2 mb-1">
                                            <span className="material-symbols-outlined text-primary">record_voice_over</span>
                                            <span className="font-bold">Asistente de Voz (TTS)</span>
                                        </div>
                                        <p className="text-sm text-gray-400">
                                            Leer en voz alta las opciones seleccionadas y los cuentos
                                        </p>
                                    </div>
                                    <div className="relative">
                                        <input
                                            type="checkbox"
                                            checked={settingsData.voice_feedback}
                                            onChange={(e) => setSettingsData(prev => ({ ...prev, voice_feedback: e.target.checked }))}
                                            className="sr-only peer"
                                        />
                                        <div className="w-14 h-8 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-6 peer-checked:after:border-white after:content-[''] after:absolute after:top-1 after:left-1 after:bg-white after:rounded-full after:h-6 after:w-6 after:transition-all peer-checked:bg-primary"></div>
                                    </div>
                                </label>
                            </div>

                            {/* Barrido automático */}
                            <div className="p-4 bg-background-dark rounded-xl border border-border-accent">
                                <label className="flex items-center justify-between cursor-pointer">
                                    <div>
                                        <div className="flex items-center gap-2 mb-1">
                                            <span className="material-symbols-outlined text-primary">motion_photos_on</span>
                                            <span className="font-bold">Barrido automático</span>
                                        </div>
                                        <p className="text-sm text-gray-400">
                                            Avanza solo por las opciones cada {settingsData.scan_interval / 1000} segundos
                                        </p>
                                    </div>
                                    <input
                                        type="checkbox"
                                        checked={settingsData.sweep_enabled}
                                        onChange={(e) => setSettingsData(prev => ({ ...prev, sweep_enabled: e.target.checked }))}
                                        className="size-6 accent-[#137fec]"
                                    />
                                </label>
                            </div>

                            {/* Modo de entrada */}
                            <div className="p-4 bg-background-dark rounded-xl border border-border-accent">
                                <label className="block font-bold mb-4 flex items-center gap-2">
                                    <span className="material-symbols-outlined text-primary">touch_app</span>
                                    Modo de entrada
                                </label>
                                <div className="editor-grid-4 grid grid-cols-2 md:grid-cols-4 gap-3">
                                    {[
                                        { value: 'scan', label: 'Barrido' },
                                        { value: 'switch', label: 'Pulsador' },
                                        { value: 'mouse', label: 'Mouse' },
                                        { value: 'touch', label: 'Táctil' }
                                    ].map(opt => (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => setSettingsData(prev => ({ ...prev, input_mode: opt.value }))}
                                            className={`py-3 px-2 rounded-xl border-2 font-bold transition-all ${settingsData.input_mode === opt.value
                                                ? 'border-primary bg-primary/20 text-white'
                                                : 'border-white/10 hover:border-white/30 text-gray-400'
                                                }`}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Texto */}
                            <div className="p-4 bg-background-dark rounded-xl border border-border-accent space-y-5">
                                <label className="block font-bold flex items-center gap-2">
                                    <span className="material-symbols-outlined text-primary">format_size</span>
                                    Texto
                                </label>

                                <div>
                                    <p className="text-sm text-gray-400 mb-2">Tamaño de letra</p>
                                    <div className="flex gap-3">
                                        {[
                                            { value: 'normal', label: '16' },
                                            { value: 'large', label: '19' },
                                            { value: 'xlarge', label: '22' }
                                        ].map(opt => (
                                            <button
                                                key={opt.value}
                                                type="button"
                                                onClick={() => setSettingsData(prev => ({ ...prev, font_size: opt.value }))}
                                                className={`size-12 rounded-xl border-2 flex items-center justify-center text-lg font-bold transition-all ${settingsData.font_size === opt.value
                                                    ? 'border-primary bg-primary/20 text-white'
                                                    : 'border-white/10 hover:border-white/30 text-gray-400'
                                                    }`}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div>
                                    <p className="text-sm text-gray-400 mb-2">Interlineado</p>
                                    <div className="flex flex-wrap gap-3">
                                        {[
                                            { value: 'normal', label: 'Normal' },
                                            { value: 'relaxed', label: 'Amplio' },
                                            { value: 'loose', label: 'Muy amplio' }
                                        ].map(opt => (
                                            <button
                                                key={opt.value}
                                                type="button"
                                                onClick={() => setSettingsData(prev => ({ ...prev, line_height: opt.value }))}
                                                className={`py-3 px-4 rounded-xl border-2 text-sm font-bold transition-all ${settingsData.line_height === opt.value
                                                    ? 'border-primary bg-primary/20 text-white'
                                                    : 'border-white/10 hover:border-white/30 text-gray-400'
                                                    }`}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <label className="flex items-center justify-between cursor-pointer">
                                    <span className="font-bold">Títulos en negrita</span>
                                    <input
                                        type="checkbox"
                                        checked={settingsData.bold_titles}
                                        onChange={(e) => setSettingsData(prev => ({ ...prev, bold_titles: e.target.checked }))}
                                        className="size-6 accent-[#137fec]"
                                    />
                                </label>

                                <label className="flex items-center justify-between cursor-pointer">
                                    <span className="font-bold">Mayúsculas en toda la plataforma</span>
                                    <input
                                        type="checkbox"
                                        checked={settingsData.uppercase}
                                        onChange={(e) => setSettingsData(prev => ({ ...prev, uppercase: e.target.checked }))}
                                        className="size-6 accent-[#137fec]"
                                    />
                                </label>
                            </div>

                            {/* Voz */}
                            <div className="p-4 bg-background-dark rounded-xl border border-border-accent">
                                <label className="block font-bold mb-4 flex items-center gap-2">
                                    <span className="material-symbols-outlined text-primary">record_voice_over</span>
                                    Tipo de voz
                                </label>
                                <div className="flex flex-wrap gap-3">
                                    {[
                                        { value: 'auto', label: 'Automática' },
                                        { value: 'female', label: 'Femenina' },
                                        { value: 'male', label: 'Masculina' }
                                    ].map(opt => (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => setSettingsData(prev => ({ ...prev, voice_gender: opt.value }))}
                                            className={`py-3 px-4 rounded-xl border-2 text-sm font-bold transition-all ${settingsData.voice_gender === opt.value
                                                ? 'border-primary bg-primary/20 text-white'
                                                : 'border-white/10 hover:border-white/30 text-gray-400'
                                                }`}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                                <p className="mt-3 text-xs text-gray-400">
                                    Si el dispositivo no tiene voz es-AR se usa es-US (limitación del sistema).
                                </p>
                            </div>

                            {/* Módulos */}
                            <div className="p-4 bg-background-dark rounded-xl border border-border-accent">
                                <label className="block font-bold mb-4 flex items-center gap-2">
                                    <span className="material-symbols-outlined text-primary">widgets</span>
                                    {t('editor.modules')}
                                </label>
                                <div className="space-y-3">
                                    {([
                                        { key: 'create', label: t('editor.moduleCreate') },
                                        { key: 'library', label: t('editor.moduleLibrary') },
                                        { key: 'design', label: t('editor.moduleDesign') },
                                        { key: 'presentation', label: t('editor.modulePresentation') },
                                        { key: 'communication', label: t('editor.moduleCommunication') }
                                    ] as const).map(module => (
                                        <label key={module.key} className="flex items-center justify-between cursor-pointer">
                                            <span className="font-bold">{module.label}</span>
                                            <input
                                                type="checkbox"
                                                checked={settingsData.modules[module.key]}
                                                onChange={(e) => setSettingsData(prev => ({
                                                    ...prev,
                                                    modules: { ...prev.modules, [module.key]: e.target.checked }
                                                }))}
                                                className="size-6 accent-[#137fec]"
                                            />
                                        </label>
                                    ))}
                                </div>
                            </div>

                            {/* Complejidad del cuento */}
                            <div className="p-4 bg-background-dark rounded-xl border border-border-accent">
                                <label className="block font-bold mb-4 flex items-center gap-2">
                                    <span className="material-symbols-outlined text-primary">auto_stories</span>
                                    {t('editor.bookComplexity')}
                                </label>
                                <div className="flex flex-wrap gap-3">
                                    {[
                                        { value: 'small', label: t('editor.bookShort') },
                                        { value: 'medium', label: t('editor.bookMedium') },
                                        { value: 'large', label: t('editor.bookLong') }
                                    ].map(opt => (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => setSettingsData(prev => ({ ...prev, book_story_size: opt.value }))}
                                            className={`py-3 px-4 rounded-xl border-2 text-sm font-bold transition-all ${settingsData.book_story_size === opt.value
                                                ? 'border-primary bg-primary/20 text-white'
                                                : 'border-white/10 hover:border-white/30 text-gray-400'
                                                }`}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Velocidad de lectura del cuento */}
                            <div className="p-4 bg-background-dark rounded-xl border border-border-accent">
                                <label className="block font-bold mb-4 flex items-center gap-2">
                                    <span className="material-symbols-outlined text-primary">record_voice_over</span>
                                    {t('editor.bookReadingSpeed')}
                                </label>
                                <div className="flex flex-wrap gap-3">
                                    {READING_SPEEDS.map((value) => ({
                                        value,
                                        label: t(READING_SPEED_LABEL_KEYS[value])
                                    })).map(opt => (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => setSettingsData(prev => ({ ...prev, book_reading_speed: opt.value }))}
                                            className={`py-3 px-4 rounded-xl border-2 text-sm font-bold transition-all ${settingsData.book_reading_speed === opt.value
                                                ? 'border-primary bg-primary/20 text-white'
                                                : 'border-white/10 hover:border-white/30 text-gray-400'
                                                }`}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Audiencia */}
                            <div className="p-4 bg-background-dark rounded-xl border border-border-accent">
                                <label className="block font-bold mb-4 flex items-center gap-2">
                                    <span className="material-symbols-outlined text-primary">groups</span>
                                    {t('editor.bookAudience')}
                                </label>
                                <div className="flex flex-wrap gap-3">
                                    {[
                                        { value: 'child', label: t('editor.audienceChild') },
                                        { value: 'teen', label: t('editor.audienceTeen') },
                                        { value: 'adult', label: t('editor.audienceAdult') }
                                    ].map(opt => (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => setSettingsData(prev => ({ ...prev, book_audience: opt.value }))}
                                            className={`py-3 px-4 rounded-xl border-2 text-sm font-bold transition-all ${settingsData.book_audience === opt.value
                                                ? 'border-primary bg-primary/20 text-white'
                                                : 'border-white/10 hover:border-white/30 text-gray-400'
                                                }`}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                        </div>
                    )}

                    {activeTab === 'elements' && student && (
                        <div className="animate-fade-in flex-1 overflow-y-auto">
                            {isLoadingElements ? (
                                <div className="flex items-center justify-center py-12">
                                    <span className="material-symbols-outlined text-4xl text-primary animate-spin">progress_activity</span>
                                </div>
                            ) : catalogOptions.length === 0 ? (
                                <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl">
                                    <p className="text-amber-400 text-sm flex items-center gap-2">
                                        <span className="material-symbols-outlined">info</span>
                                        {t('editor.catalogEmpty')}
                                    </p>
                                </div>
                            ) : (
                                <div className="space-y-6">
                                    <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl mb-6">
                                        <p className="text-amber-400 text-sm flex items-center gap-2">
                                            <span className="material-symbols-outlined">info</span>
                                            {t('editor.catalogHint')}
                                        </p>
                                    </div>

                                    {elementsMessage && (
                                        <div
                                            role="alert"
                                            className="p-4 bg-red-500/20 border border-red-500/50 rounded-xl mb-6 text-red-300 flex items-center gap-2"
                                        >
                                            <span className="material-symbols-outlined">error</span>
                                            {elementsMessage}
                                        </div>
                                    )}

                                    {catalogOptions.map((option) => (
                                        <ElementSection
                                            key={option.id}
                                            title={option.label}
                                            icon={option.icon}
                                            maxEnabled={option.maxEnabled}
                                            maxPerPage={option.maxPerPage}
                                            optionId={option.id}
                                            onSaveQuota={(id, patch) => void handleSaveQuota(id, patch)}
                                            elements={option.items.map((item) => ({
                                                id: item.id,
                                                label: item.label,
                                                icon: item.icon,
                                                level: item.level,
                                                isEnabled:
                                                    profileItems[item.id]?.isEnabled ??
                                                    item.isActive
                                            }))}
                                            onToggle={(id, enabled) => void handleToggleElement(id, enabled)}
                                            onDelete={(id) => void handleDeleteElement(id)}
                                            onAdd={(label) => void handleAddElement(option.id, label, option.code)}
                                        />
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === 'contacts' && student && (
                        <div className="animate-fade-in flex-1 overflow-y-auto">
                            <div className="p-4 bg-background-dark rounded-xl border border-border-accent mb-6">
                                <h3 className="font-bold text-lg flex items-center gap-2 mb-4">
                                    <span className="material-symbols-outlined text-primary">person_add</span>
                                    {editingContactId
                                        ? t('editor.contacts')
                                        : t('editor.contactAdd')}
                                </h3>
                                <div className="editor-grid-3 grid grid-cols-1 md:grid-cols-3 gap-4">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-400 mb-2">
                                            {t('editor.contactName')} *
                                        </label>
                                        <input
                                            type="text"
                                            value={contactForm.name}
                                            onChange={(e) => setContactForm(prev => ({ ...prev, name: e.target.value }))}
                                            maxLength={80}
                                            className="w-full min-h-11 bg-surface-dark border border-border-accent rounded-xl px-4 py-3 text-white focus:border-primary focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-400 mb-2">
                                            {t('editor.contactRelationship')} *
                                        </label>
                                        <input
                                            type="text"
                                            value={contactForm.relationship}
                                            onChange={(e) => setContactForm(prev => ({ ...prev, relationship: e.target.value }))}
                                            maxLength={40}
                                            className="w-full min-h-11 bg-surface-dark border border-border-accent rounded-xl px-4 py-3 text-white focus:border-primary focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-medium text-gray-400 mb-2">
                                            {t('editor.contactReason')}
                                        </label>
                                        <input
                                            type="text"
                                            value={contactForm.reason}
                                            onChange={(e) => setContactForm(prev => ({ ...prev, reason: e.target.value }))}
                                            maxLength={200}
                                            className="w-full min-h-11 bg-surface-dark border border-border-accent rounded-xl px-4 py-3 text-white focus:border-primary focus:outline-none"
                                        />
                                    </div>
                                </div>
                                <div className="flex gap-3 mt-4">
                                    <button
                                        type="button"
                                        onClick={() => void handleSaveContact()}
                                        disabled={!contactForm.name.trim() || !contactForm.relationship.trim()}
                                        className="min-h-11 px-6 py-3 bg-primary hover:bg-primary/80 rounded-xl font-bold disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                    >
                                        {t('editor.contactAdd')}
                                    </button>
                                    {editingContactId && (
                                        <button
                                            type="button"
                                            onClick={resetContactForm}
                                            className="min-h-11 px-6 py-3 bg-white/10 hover:bg-white/20 rounded-xl font-bold transition-colors"
                                        >
                                            Cancelar
                                        </button>
                                    )}
                                </div>
                                {contactMessage && (
                                    <p className="mt-3 text-sm text-primary font-bold" role="status">
                                        {contactMessage}
                                    </p>
                                )}
                            </div>

                            {isLoadingContacts ? (
                                <div className="flex items-center justify-center py-12">
                                    <span className="material-symbols-outlined text-4xl text-primary animate-spin">progress_activity</span>
                                </div>
                            ) : contacts.length === 0 ? (
                                <p className="text-center text-gray-400 py-8">
                                    {t('editor.contactsEmpty')}
                                </p>
                            ) : (
                                <ul className="space-y-3">
                                    {contacts.map((contact) => (
                                        <li
                                            key={contact.id}
                                            className="flex items-center justify-between gap-4 p-4 bg-background-dark rounded-xl border border-border-accent"
                                        >
                                            <div>
                                                <p className="font-bold">
                                                    {contact.name}
                                                    <span className="ml-2 text-sm text-gray-400">
                                                        {contact.relationship}
                                                    </span>
                                                </p>
                                                {contact.dedicationReason && (
                                                    <p className="text-sm text-gray-400">
                                                        {contact.dedicationReason}
                                                    </p>
                                                )}
                                            </div>
                                            <div className="flex gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => handleEditContact(contact)}
                                                    aria-label={`${t('editor.contacts')}: ${contact.name}`}
                                                    className="min-w-11 min-h-11 flex items-center justify-center bg-white/10 hover:bg-white/20 rounded-lg transition-colors"
                                                >
                                                    <span className="material-symbols-outlined">edit</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => void handleDeleteContact(contact.id)}
                                                    aria-label={`${t('editor.contactDelete')}: ${contact.name}`}
                                                    className="min-w-11 min-h-11 flex items-center justify-center bg-red-500/20 hover:bg-red-500/30 text-red-300 rounded-lg transition-colors"
                                                >
                                                    <span className="material-symbols-outlined">delete</span>
                                                </button>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    )}

                    {activeTab === 'protagonist' && student && (
                        <ProtagonistPanel profileId={student.id} />
                    )}

                    {/* Footer Actions */}
                    <div className="editor-actions flex gap-4 mt-8 pt-6 border-t border-border-accent">
                        <button
                            type="button"
                            onClick={onCancel}
                            className="flex-1 py-4 bg-white/10 hover:bg-white/20 rounded-xl font-bold transition-colors"
                        >
                            Cancelar
                        </button>
                        <button
                            type="submit"
                            className="flex-1 py-4 bg-primary hover:bg-primary/80 rounded-xl font-bold flex items-center justify-center gap-2 transition-colors"
                        >
                            <span className="material-symbols-outlined">save</span>
                            {student ? 'Guardar Cambios' : 'Crear Estudiante'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default StudentEditor;
