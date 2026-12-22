import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { listActiveProfiles, listProfileOptions, mapProfileSettings, mapProfileToStudent } from '../services/backendProfiles';
import FocusStage from './FocusStage';
import StoryReader from './StoryReader';
import StoryDetails from './StoryDetails';
import StudentLibrary from './StudentLibrary';
import FloatingControls from './FloatingControls';
import { ScanSettingsProvider, useScanSettings } from '../contexts/ScanSettingsContext';
import { useAccessibility } from '../contexts/AccessibilityContext';
import { fromStudentSettings } from '../utils/accessibility';
import { speak, stopSpeaking } from '../utils/speech';
import { MESSAGES, messageForErrorCode, t, type MessageKey } from '../utils/messages';
import { getRandomImage } from '../utils/images';
import {
    AUDIENCE_LABEL_KEYS,
    STORY_SIZE_LABEL_KEYS,
    STORY_SIZE_PAGES,
    STORY_SIZES,
    AUDIENCES,
    initialBookPreferences,
    normalizeAudience,
    normalizeStorySize,
    resolveBookPreferences,
    type Audience,
    type BookPreferences,
    type DedicationPosition,
    type StorySize,
} from '../utils/storySettings';
import {
    clearProgress,
    loadProgress,
    saveProgress,
    type ViewerProgress,
} from '../utils/progressStore';
import { ApiError, NetworkError } from '../services/backendApi';
import { followJob, requestBookGeneration } from '../services/bookGeneration';
import { bookToStory } from '../services/bookMappers';
import {
    DESIGN_MESSAGE_MAX_LENGTH,
    designDetailToStory,
    getStudentDesign,
    requestDesignGeneration,
    type DesignOccasion,
} from '../services/backendDesigns';
import {
    PRESENTATION_TOPIC_MAX_LENGTH,
    presentationDetailToStory,
    getStudentPresentation,
    requestPresentationGeneration,
    type PresentationSlideCount,
} from '../services/backendPresentations';
import {
    COMMUNICATION_TOPIC_MAX_LENGTH,
    communicationDetailToStory,
    getStudentCommunication,
    requestCommunicationGeneration,
    type CommunicationCellCount,
    type CommunicationDetailPayload,
    type CommunicationKind,
} from '../services/backendCommunications';
import { buildOptionPages, nextPageIndex } from '../utils/optionPages';
import type { Student, StudentSettings, Story } from '../types/database';
import type { ScanOption, StoryPage } from '../types';

// SPEC-023B: synthetic scan target that advances to the next options page.
const MORE_OPTIONS_ID = '__more_options__';
// Synthetic scan target that returns to the previous book wizard step.
const WIZARD_BACK_ID = '__wizard_back__';
const BOOK_WIZARD_BACK: Partial<Record<AppStep, AppStep>> = {
    SELECT_PROTAGONIST: 'MENU',
    SELECT_SCENERY: 'SELECT_PROTAGONIST',
    SELECT_MISSION: 'SELECT_SCENERY',
    SELECT_STYLE: 'SELECT_MISSION',
    BOOK_OPTIONS: 'SELECT_STYLE',
};

/** SPEC-011: direct pointerdown acts immediately; keyboard click still works. */
function activateProps(action: () => void) {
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

// Tipos locales
interface StoryConfig {
    id?: string;
    protagonist: string;
    scenery: string;
    mission: string;
    style: string;
    title?: string;
    content?: string;
    imageUrl?: string;
    pages?: StoryPage[];
    type: 'story' | 'design' | 'presentation' | 'communication';
    dedication?: string;
    dedicationPosition?: 'start' | 'end';
    storySize?: StorySize;
    audience?: Audience;
    customStructure?: string;
    isFavorite?: boolean;
}

type AppStep =
    | 'PROFILE'
    | 'MENU'
    | 'LIBRARY'
    | 'SELECT_PROTAGONIST'
    | 'SELECT_SCENERY'
    | 'SELECT_MISSION'
    | 'SELECT_STYLE'
    | 'BOOK_OPTIONS'
    | 'GENERATING'
    | 'SELECT_DESIGN_OCCASION'
    | 'SELECT_DESIGN_MESSAGE'
    | 'SELECT_DESIGN_STYLE'
    | 'GENERATING_DESIGN'
    | 'SELECT_PRESENTATION_TOPIC'
    | 'SELECT_PRESENTATION_SLIDE_COUNT'
    | 'SELECT_PRESENTATION_STYLE'
    | 'GENERATING_PRESENTATION'
    | 'SELECT_COMMUNICATION_KIND'
    | 'SELECT_COMMUNICATION_TOPIC'
    | 'SELECT_COMMUNICATION_CELL_COUNT'
    | 'SELECT_COMMUNICATION_STYLE'
    | 'GENERATING_COMMUNICATION'
    | 'BOARD_USE'
    | 'RESULT_VIEW'
    | 'STORY_DETAILS';

interface StudentWithSettings extends Student {
    student_settings: StudentSettings | null;
}

type ModuleKey = 'create' | 'library' | 'design' | 'presentation' | 'communication';
type StudentModules = Record<ModuleKey, boolean>;

const DEFAULT_STUDENT_MODULES: StudentModules = {
    create: true,
    library: true,
    design: true,
    presentation: true,
    communication: true,
};

function modulesFromStudent(student: StudentWithSettings | null): StudentModules {
    const raw = student?.student_settings?.modules;

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return DEFAULT_STUDENT_MODULES;
    }

    const values = raw as Record<string, unknown>;

    return {
        create: values.create !== false,
        library: values.library !== false,
        design: values.design !== false,
        presentation: values.presentation !== false,
        communication: values.communication !== false,
    };
}

function moduleKeyForStep(step: AppStep): ModuleKey | null {
    if (step === 'LIBRARY') return 'library';
    if (
        step === 'SELECT_PROTAGONIST' ||
        step === 'SELECT_SCENERY' ||
        step === 'SELECT_MISSION' ||
        step === 'SELECT_STYLE' ||
        step === 'BOOK_OPTIONS' ||
        step === 'GENERATING'
    ) {
        return 'create';
    }
    if (
        step === 'SELECT_DESIGN_OCCASION' ||
        step === 'SELECT_DESIGN_MESSAGE' ||
        step === 'SELECT_DESIGN_STYLE' ||
        step === 'GENERATING_DESIGN'
    ) {
        return 'design';
    }
    if (
        step === 'SELECT_PRESENTATION_TOPIC' ||
        step === 'SELECT_PRESENTATION_SLIDE_COUNT' ||
        step === 'SELECT_PRESENTATION_STYLE' ||
        step === 'GENERATING_PRESENTATION'
    ) {
        return 'presentation';
    }
    if (
        step === 'SELECT_COMMUNICATION_KIND' ||
        step === 'SELECT_COMMUNICATION_TOPIC' ||
        step === 'SELECT_COMMUNICATION_CELL_COUNT' ||
        step === 'SELECT_COMMUNICATION_STYLE' ||
        step === 'GENERATING_COMMUNICATION' ||
        step === 'BOARD_USE'
    ) {
        return 'communication';
    }

    return null;
}

interface StudentAppProps {
    onSwitchToTeacher: () => void;
}

// Localized copy for entry failures (SPEC-024): never surface raw backend text.
function profileListErrorMessage(err: unknown): string {
    if (err instanceof ApiError) {
        return messageForErrorCode(err.code);
    }
    if (err instanceof NetworkError) {
        return MESSAGES.errors.network;
    }
    return MESSAGES.errors.generic;
}

// Inner component that uses the context
const StudentAppInner: React.FC<StudentAppProps> = ({ onSwitchToTeacher }) => {
    const [step, setStep] = useState<AppStep>('PROFILE');
    const [students, setStudents] = useState<StudentWithSettings[]>([]);
    const [currentStudent, setCurrentStudent] = useState<StudentWithSettings | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [generationProgress, setGenerationProgress] = useState({ status: '', progress: 0 });
    const [config, setConfig] = useState<StoryConfig>({
        protagonist: '',
        scenery: '',
        mission: '',
        style: '',
        type: 'story'
    });
    const [isSpeaking, setIsSpeaking] = useState(false);
    const [designInput, setDesignInput] = useState({
        occasion: '' as DesignOccasion | '',
        occasionLabel: '',
        message: '',
        style: '',
    });
    const [presentationInput, setPresentationInput] = useState({
        topic: '',
        slideCount: 0 as PresentationSlideCount | 0,
        slideCountLabel: '',
        style: '',
    });
    const [communicationInput, setCommunicationInput] = useState({
        kind: '' as CommunicationKind | '',
        kindLabel: '',
        topic: '',
        cellCount: 0 as CommunicationCellCount | 0,
        cellCountLabel: '',
        style: '',
    });
    const [boardDetail, setBoardDetail] = useState<CommunicationDetailPayload | null>(null);
    const [lastSpokenCell, setLastSpokenCell] = useState('');
    const [isRestored, setIsRestored] = useState(false);
    const [initialScrollTop, setInitialScrollTop] = useState(0);
    const [bookPreferences, setBookPreferences] = useState<BookPreferences>(() =>
        initialBookPreferences(null),
    );
    const newGenerationRequestedRef = useRef(true);
    const viewerProgressRef = useRef<ViewerProgress | undefined>(undefined);

    // Get ONLY pause state from context (for FloatingControls)
    // DO NOT sync student settings to context - this causes infinite render loops
    const {
        isPaused,
        isModalOpen,
        scanInterval,
        voiceEnabled,
        soundEnabled,
        applyProfileSettings,
    } = useScanSettings();

    // The scan pauses while the controls menu (modal) is open (SPEC-013)
    const scanningPaused = isPaused || isModalOpen;

    // Profile accessibility settings applied app-wide (SPEC-015)
    const accessibility = useMemo(
        () => fromStudentSettings(currentStudent?.student_settings),
        [currentStudent?.student_settings]
    );
    const activeModules = useMemo(
        () => modulesFromStudent(currentStudent),
        [currentStudent]
    );

    useAccessibility(currentStudent ? accessibility : null);

    // SPEC-035: never stay on a step whose module is disabled for the student.
    useEffect(() => {
        if (!currentStudent) return;

        const requiredModule = moduleKeyForStep(step);

        if (requiredModule && !activeModules[requiredModule]) {
            setStep('MENU');
        }
    }, [currentStudent, step, activeModules]);

    useEffect(() => {
        if (!currentStudent) return;

        applyProfileSettings({
            scanInterval: accessibility.scanInterval,
            scanColumns: accessibility.scanColumns,
            voiceEnabled: accessibility.voiceFeedback,
            soundEnabled: accessibility.soundEnabled,
            sweepEnabled: accessibility.sweepEnabled,
            inputMode: accessibility.inputMode,
        });
    }, [currentStudent, accessibility, applyProfileSettings]);

    // Cargar estudiantes (SPEC-024: entrada pública del quiosco, sin login)
    useEffect(() => {
        const controller = new AbortController();
        let cancelled = false;

        const loadStudents = async () => {
            try {
                const profiles = await listActiveProfiles(controller.signal);

                if (cancelled) return;

                const processedData = profiles.map(profile => ({
                    ...mapProfileToStudent(profile),
                    student_settings: mapProfileSettings(profile.settings),
                })) as StudentWithSettings[];

                setStudents(processedData);
            } catch (err) {
                if (cancelled) return;
                if (err instanceof DOMException && err.name === 'AbortError') {
                    return;
                }
                console.error('Error cargando estudiantes:', err);
                setError(profileListErrorMessage(err));
            } finally {
                if (!cancelled) {
                    setIsLoading(false);
                }
            }
        };
        loadStudents();

        return () => {
            cancelled = true;
            controller.abort();
        };
    }, []);

    // Restore wizard/viewer progress (SPEC-014)
    useEffect(() => {
        if (isRestored || isLoading || students.length === 0) return;

        const progress = loadProgress();

        if (progress) {
            const student = students.find((item) => item.id === progress.studentId);

            if (student) {
                const restoredConfig: StoryConfig = {
                    id: progress.config.id,
                    protagonist: progress.config.protagonist,
                    scenery: progress.config.scenery,
                    mission: progress.config.mission,
                    style: progress.config.style,
                    title: progress.config.title,
                    content: progress.config.content,
                    imageUrl: progress.config.imageUrl,
                    pages: progress.config.pages,
                    type: progress.config.type,
                    storySize: normalizeStorySize(progress.config.storySize),
                    audience: normalizeAudience(progress.config.audience),
                    customStructure: progress.config.customStructure,
                };

                setCurrentStudent(student);
                setConfig(restoredConfig);

                const defaults = initialBookPreferences(student.student_settings);
                setBookPreferences({
                    ...defaults,
                    ...(restoredConfig.storySize
                        ? { storySize: restoredConfig.storySize, storySizeTouched: true }
                        : {}),
                    ...(restoredConfig.audience
                        ? { audience: restoredConfig.audience, audienceTouched: true }
                        : {}),
                    customStructure: progress.config.customStructure ?? '',
                    dedicationTo: progress.config.dedicationTo ?? '',
                    dedicationReason: progress.config.dedicationReason ?? '',
                    dedicationPosition: progress.config.dedicationPosition ?? 'start',
                });

                const needsContent =
                    progress.step === 'STORY_DETAILS' ||
                    progress.step === 'RESULT_VIEW';

                if (!needsContent || restoredConfig.content) {
                    setStep(progress.step as AppStep);
                }

                if (progress.viewer && progress.viewer.storyId === restoredConfig.id) {
                    setInitialScrollTop(progress.viewer.scrollTop);
                    viewerProgressRef.current = progress.viewer;
                }
            }
        }

        setIsRestored(true);
    }, [isRestored, isLoading, students]);

    // Autosave progress (SPEC-014): debounced on state changes and on exit
    const persistProgress = useCallback(() => {
        if (
            !currentStudent ||
            step === 'PROFILE' ||
            step === 'GENERATING' ||
            step === 'GENERATING_DESIGN'
        ) {
            return;
        }

        saveProgress({
            studentId: currentStudent.id,
            step,
            config: {
                ...config,
                storySize: bookPreferences.storySize,
                audience: bookPreferences.audience,
                customStructure: bookPreferences.customStructure,
                dedicationTo: bookPreferences.dedicationTo,
                dedicationReason: bookPreferences.dedicationReason,
                dedicationPosition: bookPreferences.dedicationPosition,
            },
            viewer: viewerProgressRef.current,
            updatedAt: new Date().toISOString(),
        });
    }, [currentStudent, step, config, bookPreferences]);

    useEffect(() => {
        if (!isRestored) return;

        const timeout = setTimeout(persistProgress, 300);
        return () => clearTimeout(timeout);
    }, [isRestored, persistProgress]);

    useEffect(() => {
        const handlePageHide = () => persistProgress();
        const handleVisibility = () => {
            if (document.visibilityState === 'hidden') persistProgress();
        };

        window.addEventListener('pagehide', handlePageHide);
        document.addEventListener('visibilitychange', handleVisibility);

        return () => {
            window.removeEventListener('pagehide', handlePageHide);
            document.removeEventListener('visibilitychange', handleVisibility);
        };
    }, [persistProgress]);

    const handleViewerScroll = useCallback(
        (scrollTop: number) => {
            if (!config.id) return;

            viewerProgressRef.current = { storyId: config.id, scrollTop };
            persistProgress();
        },
        [config.id, persistProgress]
    );

    // TTS Helper - uses shared utility with callbacks for isSpeaking state
    const speakWithState = (text: string) => {
        if (!voiceEnabled || isPaused) return;
        speak(text, {
            onStart: () => setIsSpeaking(true),
            onEnd: () => setIsSpeaking(false),
        });
    };

    const handleStopSpeaking = () => {
        stopSpeaking();
        setIsSpeaking(false);
    };

    // Opciones de selección mejoradas
    const profileOptions: ScanOption[] = useMemo(() => {
        if (students.length > 0) {
            return students.map(s => ({
                id: s.id,
                label: s.name,
                icon: s.avatar_icon || 'face'
            }));
        }
        return [];
    }, [students]);

    const menuOptions: ScanOption[] = [
        { id: 'story', label: t('wizard.createStory'), icon: 'auto_stories' },
        { id: 'library', label: t('wizard.library'), icon: 'collections_bookmark' },
        { id: 'design', label: t('wizard.design'), icon: 'brush' },
        { id: 'presentation', label: t('wizard.presentation'), icon: 'slideshow' },
        { id: 'communication', label: t('wizard.communication'), icon: 'forum' }
    ];
    const visibleMenuOptions: ScanOption[] = useMemo(
        () =>
            menuOptions.filter((opt) => {
                if (opt.id === 'story') return activeModules.create;
                if (opt.id === 'library') return activeModules.library;
                if (opt.id === 'design') return activeModules.design;
                if (opt.id === 'presentation') return activeModules.presentation;
                if (opt.id === 'communication') return activeModules.communication;
                return false;
            }),
        [activeModules]
    );

    // SPEC-029: fixed flyer occasions (backend enum) as scan options.
    const designOccasionOptions: ScanOption[] = useMemo(() => {
        const occasions: Array<{
            value: DesignOccasion;
            labelKey: MessageKey;
            icon: string;
        }> = [
            { value: 'event', labelKey: 'wizard.designOccasionEvent', icon: 'celebration' },
            { value: 'birthday', labelKey: 'wizard.designOccasionBirthday', icon: 'cake' },
            { value: 'announcement', labelKey: 'wizard.designOccasionAnnouncement', icon: 'campaign' },
            { value: 'invitation', labelKey: 'wizard.designOccasionInvitation', icon: 'mail' },
            { value: 'other', labelKey: 'wizard.designOccasionOther', icon: 'more_horiz' },
        ];

        return occasions.map((item) => ({
            id: item.value,
            label: t(item.labelKey),
            icon: item.icon,
        }));
    }, []);

    // SPEC-029B: fixed slide counts (backend enum) as scan options.
    const presentationSlideCountOptions: ScanOption[] = useMemo(() => {
        const counts: Array<{
            value: PresentationSlideCount;
            labelKey: MessageKey;
            icon: string;
        }> = [
            { value: 5, labelKey: 'wizard.presentationSlideCount5', icon: 'filter_5' },
            { value: 8, labelKey: 'wizard.presentationSlideCount8', icon: 'filter_8' },
            { value: 10, labelKey: 'wizard.presentationSlideCount10', icon: 'filter_10' },
        ];

        return counts.map((item) => ({
            id: String(item.value),
            label: t(item.labelKey),
            icon: item.icon,
        }));
    }, []);

    // SPEC-029C: fixed board kinds (backend enum) as scan options.
    const communicationKindOptions: ScanOption[] = useMemo(() => {
        const kinds: Array<{
            value: CommunicationKind;
            labelKey: MessageKey;
            icon: string;
        }> = [
            { value: 'feelings', labelKey: 'wizard.communicationKindFeelings', icon: 'mood' },
            { value: 'help', labelKey: 'wizard.communicationKindHelp', icon: 'help' },
            { value: 'custom', labelKey: 'wizard.communicationKindCustom', icon: 'edit' },
        ];

        return kinds.map((item) => ({
            id: item.value,
            label: t(item.labelKey),
            icon: item.icon,
        }));
    }, []);

    // SPEC-029C: fixed cell counts (backend enum) as scan options.
    const communicationCellCountOptions: ScanOption[] = useMemo(() => {
        const counts: Array<{
            value: CommunicationCellCount;
            labelKey: MessageKey;
            icon: string;
        }> = [
            { value: 4, labelKey: 'wizard.communicationCellCount4', icon: 'filter_4' },
            { value: 6, labelKey: 'wizard.communicationCellCount6', icon: 'filter_6' },
            { value: 8, labelKey: 'wizard.communicationCellCount8', icon: 'filter_8' },
        ];

        return counts.map((item) => ({
            id: String(item.value),
            label: t(item.labelKey),
            icon: item.icon,
        }));
    }, []);

    // State for student-specific elements (loaded from database)
    const [studentProtagonists, setStudentProtagonists] = useState<ScanOption[]>([]);
    const [studentScenarios, setStudentScenarios] = useState<ScanOption[]>([]);
    const [studentMissions, setStudentMissions] = useState<ScanOption[]>([]);
    const [studentStyles, setStudentStyles] = useState<ScanOption[]>([]);
    const [elementsLoaded, setElementsLoaded] = useState(false);

    // Load student elements when student changes
    useEffect(() => {
        const loadStudentElements = async () => {
            if (!currentStudent?.id) {
                setElementsLoaded(false);
                return;
            }

            try {
                const options = await listProfileOptions(currentStudent.id);

                setStudentProtagonists(options.protagonists.map(p => ({ id: p.id, label: p.label, icon: p.icon, level: p.level })));
                setStudentScenarios(options.scenarios.map(s => ({ id: s.id, label: s.label, icon: s.icon, level: s.level })));
                setStudentMissions(options.missions.map(m => ({ id: m.id, label: m.label, icon: m.icon, level: m.level })));
                setStudentStyles(options.styles.map(st => ({ id: st.id, label: st.label, icon: st.icon, level: st.level })));
                setElementsLoaded(true);
            } catch (err) {
                console.error('Error loading student elements:', err);
                // Fallback to defaults if database fails
                setStudentProtagonists([
                    { id: 'animales', label: 'Animales', icon: 'pets' },
                    { id: 'personas', label: 'Personas', icon: 'face_6' },
                    { id: 'robots', label: 'Robots', icon: 'smart_toy' },
                    { id: 'fantasia', label: 'Fantasía', icon: 'auto_fix' }
                ]);
                setStudentScenarios([
                    { id: 'selva', label: 'Selva', icon: 'forest' },
                    { id: 'espacio', label: 'Espacio', icon: 'rocket_launch' },
                    { id: 'castillo', label: 'Castillo', icon: 'castle' },
                    { id: 'mar', label: 'Bajo el Mar', icon: 'water' }
                ]);
                setStudentMissions([
                    { id: 'explorar', label: 'Explorar', icon: 'explore' },
                    { id: 'rescatar', label: 'Rescatar', icon: 'volunteer_activism' },
                    { id: 'descubrir', label: 'Descubrir', icon: 'search' },
                    { id: 'proteger', label: 'Proteger', icon: 'shield' }
                ]);
                setStudentStyles([
                    { id: 'acuarela', label: 'Acuarela', icon: 'water_drop' },
                    { id: 'cartoon', label: 'Cartoon', icon: 'animation' },
                    { id: 'realista', label: 'Realista', icon: 'camera' },
                    { id: 'pixel', label: 'Pixel Art', icon: 'grid_on' }
                ]);
                setElementsLoaded(true);
            }
        };

        loadStudentElements();
    }, [currentStudent?.id]);

    const protagonistOptions: ScanOption[] = studentProtagonists;
    const sceneryOptions: ScanOption[] = studentScenarios;
    const missionOptions: ScanOption[] = studentMissions;
    const styleOptions: ScanOption[] = studentStyles;

    // SPEC-023B: split the wizard options into scan pages by level.
    const [optionPage, setOptionPage] = useState(0);
    const wizardRawOptions: ScanOption[] =
        step === 'MENU' ? visibleMenuOptions :
            step === 'SELECT_PROTAGONIST' ? protagonistOptions :
                step === 'SELECT_SCENERY' ? sceneryOptions :
                    step === 'SELECT_MISSION' ? missionOptions :
                        step === 'SELECT_STYLE' ? styleOptions :
                            step === 'SELECT_DESIGN_OCCASION' ? designOccasionOptions :
                                step === 'SELECT_DESIGN_STYLE' ? styleOptions :
                                    step === 'SELECT_PRESENTATION_SLIDE_COUNT' ? presentationSlideCountOptions :
                                        step === 'SELECT_PRESENTATION_STYLE' ? styleOptions :
                                            step === 'SELECT_COMMUNICATION_KIND' ? communicationKindOptions :
                                                step === 'SELECT_COMMUNICATION_CELL_COUNT' ? communicationCellCountOptions :
                                                    step === 'SELECT_COMMUNICATION_STYLE' ? styleOptions :
                                                        [];
    const wizardPages = buildOptionPages(wizardRawOptions);
    const pageCount = wizardPages.length;
    const safePage = pageCount === 0 ? 0 : Math.min(optionPage, pageCount - 1);
    const currentPageOptions = wizardPages[safePage]?.options ?? [];
    const pageOptions: ScanOption[] = [
        ...currentPageOptions,
        ...(pageCount > 1 ? [{ id: MORE_OPTIONS_ID, label: t('wizard.moreOptions'), icon: 'more_horiz' }] : []),
        ...(BOOK_WIZARD_BACK[step] ? [{ id: WIZARD_BACK_ID, label: t('wizard.back'), icon: 'arrow_back' }] : []),
    ];

    useEffect(() => {
        setOptionPage(0);
    }, [step, currentStudent?.id]);

    // Handlers
    const handleProfileSelect = (opt: ScanOption) => {
        const selectedStudent = students.find(s => s.id === opt.id);
        if (selectedStudent) {
            setCurrentStudent(selectedStudent);
            setBookPreferences(initialBookPreferences(selectedStudent.student_settings));
            newGenerationRequestedRef.current = true;
            setStep('MENU');
            speakWithState(`Hola ${selectedStudent.name}, ¿qué quieres hacer hoy?`);
        }
    };

    const handleMenuSelect = (opt: ScanOption) => {
        if (opt.id === 'library') {
            speakWithState("Tu biblioteca de cuentos");
            setStep('LIBRARY');
            return;
        }
        if (opt.id === 'design') {
            setConfig(prev => ({ ...prev, type: 'design' }));
            speakWithState(t('wizard.designOccasionTitle'));
            setStep('SELECT_DESIGN_OCCASION');
            return;
        }
        if (opt.id === 'presentation') {
            setConfig(prev => ({ ...prev, type: 'presentation' }));
            speakWithState(t('wizard.presentationTopicTitle'));
            setStep('SELECT_PRESENTATION_TOPIC');
            return;
        }
        if (opt.id === 'communication') {
            setConfig(prev => ({ ...prev, type: 'communication' }));
            speakWithState(t('wizard.communicationKindTitle'));
            setStep('SELECT_COMMUNICATION_KIND');
            return;
        }
        setConfig(prev => ({ ...prev, type: opt.id as 'story' | 'design' | 'presentation' | 'communication' }));
        if (opt.id === 'story') {
            setBookPreferences(initialBookPreferences(currentStudent?.student_settings));
            newGenerationRequestedRef.current = true;
            speakWithState("Elige tu protagonista");
            setStep('SELECT_PROTAGONIST');
        }
    };

    const handleProtagonistSelect = (opt: ScanOption) => {
        setConfig(prev => ({ ...prev, protagonist: opt.label }));
        speakWithState("Elige el escenario");
        setStep('SELECT_SCENERY');
    };

    const handleScenerySelect = (opt: ScanOption) => {
        setConfig(prev => ({ ...prev, scenery: opt.label }));
        speakWithState("Elige la misión");
        setStep('SELECT_MISSION');
    };

    const handleMissionSelect = (opt: ScanOption) => {
        setConfig(prev => ({ ...prev, mission: opt.label }));
        speakWithState("Elige el estilo");
        setStep('SELECT_STYLE');
    };

    const handleStyleSelect = (opt: ScanOption) => {
        setConfig(prev => ({ ...prev, style: opt.label }));
        speakWithState(t('wizard.bookOptionsTitle'));
        setStep('BOOK_OPTIONS');
    };

    const handleBookOptionsSubmit = () => {
        setStep('GENERATING');
    };

    const handleDesignOccasionSelect = (opt: ScanOption) => {
        setDesignInput((prev) => ({
            ...prev,
            occasion: opt.id as DesignOccasion,
            occasionLabel: opt.label,
        }));
        speakWithState(t('wizard.designMessageTitle'));
        setStep('SELECT_DESIGN_MESSAGE');
    };

    const handleDesignStyleSelect = (opt: ScanOption) => {
        setDesignInput((prev) => ({ ...prev, style: opt.label }));
        setStep('GENERATING_DESIGN');
    };

    const handleDesignMessageNext = () => {
        if (!designInput.message.trim()) return;
        speakWithState(t('wizard.designStyleTitle'));
        setStep('SELECT_DESIGN_STYLE');
    };

    const handlePresentationTopicNext = () => {
        if (!presentationInput.topic.trim()) return;
        speakWithState(t('wizard.presentationSlideCountTitle'));
        setStep('SELECT_PRESENTATION_SLIDE_COUNT');
    };

    const handlePresentationSlideCountSelect = (opt: ScanOption) => {
        const slideCount = Number(opt.id) as PresentationSlideCount;
        if (slideCount !== 5 && slideCount !== 8 && slideCount !== 10) return;
        setPresentationInput((prev) => ({
            ...prev,
            slideCount,
            slideCountLabel: opt.label,
        }));
        speakWithState(t('wizard.presentationStyleTitle'));
        setStep('SELECT_PRESENTATION_STYLE');
    };

    const handlePresentationStyleSelect = (opt: ScanOption) => {
        setPresentationInput((prev) => ({ ...prev, style: opt.label }));
        setStep('GENERATING_PRESENTATION');
    };

    const handleCommunicationKindSelect = (opt: ScanOption) => {
        const kind = opt.id as CommunicationKind;
        if (kind !== 'feelings' && kind !== 'help' && kind !== 'custom') return;
        setCommunicationInput((prev) => ({
            ...prev,
            kind,
            kindLabel: opt.label,
        }));
        speakWithState(t('wizard.communicationTopicTitle'));
        setStep('SELECT_COMMUNICATION_TOPIC');
    };

    const handleCommunicationTopicNext = () => {
        if (!communicationInput.topic.trim()) return;
        speakWithState(t('wizard.communicationCellCountTitle'));
        setStep('SELECT_COMMUNICATION_CELL_COUNT');
    };

    const handleCommunicationCellCountSelect = (opt: ScanOption) => {
        const cellCount = Number(opt.id) as CommunicationCellCount;
        if (cellCount !== 4 && cellCount !== 6 && cellCount !== 8) return;
        setCommunicationInput((prev) => ({
            ...prev,
            cellCount,
            cellCountLabel: opt.label,
        }));
        speakWithState(t('wizard.communicationStyleTitle'));
        setStep('SELECT_COMMUNICATION_STYLE');
    };

    const handleCommunicationStyleSelect = (opt: ScanOption) => {
        setCommunicationInput((prev) => ({ ...prev, style: opt.label }));
        setStep('GENERATING_COMMUNICATION');
    };

    const handleBoardCellSelect = (opt: ScanOption) => {
        setLastSpokenCell(opt.label);
        speakWithState(opt.label);
    };

    const handleWizardBack = () => {
        const target = BOOK_WIZARD_BACK[step];
        if (!target) return;
        speakWithState(stepTitles[target] ?? '');
        setStep(target);
    };

    const handleWizardSelect = (opt: ScanOption) => {
        if (opt.id === WIZARD_BACK_ID) {
            handleWizardBack();
            return;
        }
        if (opt.id === MORE_OPTIONS_ID) {
            const next = nextPageIndex(safePage, pageCount);
            setOptionPage(next);
            speakWithState(t('wizard.pageIndicator', { current: next + 1, total: pageCount }));
            return;
        }

        if (step === 'MENU') handleMenuSelect(opt);
        else if (step === 'SELECT_PROTAGONIST') handleProtagonistSelect(opt);
        else if (step === 'SELECT_SCENERY') handleScenerySelect(opt);
        else if (step === 'SELECT_MISSION') handleMissionSelect(opt);
        else if (step === 'SELECT_STYLE') handleStyleSelect(opt);
        else if (step === 'SELECT_DESIGN_OCCASION') handleDesignOccasionSelect(opt);
        else if (step === 'SELECT_DESIGN_STYLE') handleDesignStyleSelect(opt);
        else if (step === 'SELECT_PRESENTATION_SLIDE_COUNT') handlePresentationSlideCountSelect(opt);
        else if (step === 'SELECT_PRESENTATION_STYLE') handlePresentationStyleSelect(opt);
        else if (step === 'SELECT_COMMUNICATION_KIND') handleCommunicationKindSelect(opt);
        else if (step === 'SELECT_COMMUNICATION_CELL_COUNT') handleCommunicationCellCountSelect(opt);
        else if (step === 'SELECT_COMMUNICATION_STYLE') handleCommunicationStyleSelect(opt);
    };

    const handleBackToProfile = () => {
        console.log('🚪 handleBackToProfile called - setting step to PROFILE');
        handleStopSpeaking();
        clearProgress();
        viewerProgressRef.current = undefined;
        setInitialScrollTop(0);
        setStep('PROFILE');
        setCurrentStudent(null);
        setConfig({ protagonist: '', scenery: '', mission: '', style: '', type: 'story', pages: undefined });
        setBookPreferences(initialBookPreferences(null));
        newGenerationRequestedRef.current = true;
        setDesignInput({ occasion: '', occasionLabel: '', message: '', style: '' });
        setPresentationInput({ topic: '', slideCount: 0, slideCountLabel: '', style: '' });
        setCommunicationInput({ kind: '', kindLabel: '', topic: '', cellCount: 0, cellCountLabel: '', style: '' });
        setBoardDetail(null);
        setLastSpokenCell('');
        setElementsLoaded(false);
        setStudentProtagonists([]);
        setStudentScenarios([]);
        setStudentMissions([]);
        setStudentStyles([]);
    };

    const handleBackToMenu = () => {
        handleStopSpeaking();
        setStep('MENU');
        setConfig({ protagonist: '', scenery: '', mission: '', style: '', type: 'story', pages: undefined });
        setBookPreferences(initialBookPreferences(currentStudent?.student_settings));
        setDesignInput({ occasion: '', occasionLabel: '', message: '', style: '' });
        setPresentationInput({ topic: '', slideCount: 0, slideCountLabel: '', style: '' });
        setCommunicationInput({ kind: '', kindLabel: '', topic: '', cellCount: 0, cellCountLabel: '', style: '' });
        setBoardDetail(null);
        setLastSpokenCell('');
    };

    const handleBackToLibrary = () => {
        handleStopSpeaking();
        setBoardDetail(null);
        setLastSpokenCell('');
        setStep('LIBRARY');
    };

    const handleCreateAnother = () => {
        handleStopSpeaking();
        clearProgress();
        viewerProgressRef.current = undefined;
        setInitialScrollTop(0);
        setBookPreferences(initialBookPreferences(currentStudent?.student_settings));
        newGenerationRequestedRef.current = true;
        setStep('SELECT_PROTAGONIST');
        setConfig(prev => ({ ...prev, id: undefined, protagonist: '', scenery: '', mission: '', style: '', content: '', title: '', pages: undefined, imageUrl: undefined, dedication: undefined, dedicationPosition: undefined, storySize: undefined, audience: undefined, customStructure: undefined }));
    };

    // Real generation through the Nest backend (SPEC-009).
    useEffect(() => {
        if (step !== 'GENERATING' || !currentStudent) return;

        const controller = new AbortController();
        setError(null);
        setGenerationProgress({ status: MESSAGES.generation.queued, progress: 10 });

        const run = async () => {
            const preferences = resolveBookPreferences(bookPreferences);
            const request = {
                protagonist: config.protagonist,
                scenery: config.scenery,
                mission: config.mission,
                style: config.style,
                ...preferences,
                profileId: currentStudent.id,
            };
            const startNewGeneration = newGenerationRequestedRef.current;
            newGenerationRequestedRef.current = false;

            try {
                const job = await requestBookGeneration(request, {
                    newGeneration: startNewGeneration,
                });
                const finalStatus = await followJob(job.jobId, {
                    signal: controller.signal,
                    onStatus: (status) => {
                        setGenerationProgress({
                            status:
                                status.status === 'completed'
                                    ? MESSAGES.generation.completed
                                    : MESSAGES.generation.processing,
                            progress:
                                status.progress ??
                                (status.status === 'queued' ? 15 : 60),
                        });
                    },
                });

                if (finalStatus.status === 'failed' || !finalStatus.book) {
                    throw new ApiError({
                        statusCode: 502,
                        code: finalStatus.error?.code ?? 'INTERNAL',
                        message:
                            finalStatus.error?.message ?? 'generation failed',
                    });
                }

                const story = bookToStory(finalStatus.book, {
                    protagonist: request.protagonist,
                    scenery: request.scenery,
                    mission: request.mission,
                    style: request.style,
                    storySize: request.storySize,
                    audience: request.audience,
                    customStructure: request.customStructure,
                    studentId: currentStudent.id,
                });

                setConfig({
                    id: story.id,
                    protagonist: story.protagonist,
                    scenery: story.scenery,
                    mission: story.mission,
                    style: story.style,
                    title: story.title,
                    content: story.content ?? '',
                    imageUrl: story.image_url ?? undefined,
                    pages: story.pages,
                    type: 'story',
                    storySize: normalizeStorySize(story.storySize) ?? bookPreferences.storySize,
                    audience: normalizeAudience(story.audience) ?? bookPreferences.audience,
                    customStructure: story.customStructure,
                    dedication: story.dedication_to ?? undefined,
                    dedicationPosition:
                        story.dedication_position === 'end'
                            ? 'end'
                            : story.dedication_position === 'start'
                              ? 'start'
                              : undefined,
                });
                setGenerationProgress({
                    status: MESSAGES.generation.completed,
                    progress: 100,
                });
                speakWithState(`Tu cuento ${story.title} está listo`);
                setStep('STORY_DETAILS');
            } catch (err) {
                if (err instanceof DOMException && err.name === 'AbortError') {
                    return;
                }

                const message =
                    err instanceof ApiError
                        ? messageForErrorCode(err.code)
                        : err instanceof NetworkError
                          ? MESSAGES.errors.network
                          : MESSAGES.errors.generic;

                setGenerationProgress({
                    status: MESSAGES.generation.failed,
                    progress: 0,
                });
                setError(message);
                speakWithState(message);
                // SPEC-024: never park the UI on the GENERATING spinner.
                // Back to style selection so the student can retry.
                setStep('SELECT_STYLE');
            }
        };

        void run();

        return () => controller.abort();
    }, [step, currentStudent]);

    // Design generation through the Nest backend (SPEC-029).
    useEffect(() => {
        if (step !== 'GENERATING_DESIGN' || !currentStudent) return;

        const controller = new AbortController();
        setError(null);
        setGenerationProgress({ status: MESSAGES.designGeneration.queued, progress: 10 });

        const occasion = designInput.occasion;
        const message = designInput.message.trim();
        const style = designInput.style;

        const run = async () => {
            if (!occasion || !message) {
                setError(MESSAGES.errors.generic);
                setStep('SELECT_DESIGN_OCCASION');
                return;
            }

            try {
                const job = await requestDesignGeneration({
                    occasion,
                    message,
                    style,
                    audience: 'child',
                    profileId: currentStudent.id,
                });
                const finalStatus = await followJob(job.jobId, {
                    signal: controller.signal,
                    onStatus: (status) => {
                        setGenerationProgress({
                            status:
                                status.status === 'completed'
                                    ? MESSAGES.designGeneration.completed
                                    : MESSAGES.designGeneration.processing,
                            progress:
                                status.progress ??
                                (status.status === 'queued' ? 15 : 60),
                        });
                    },
                });

                const designId = finalStatus.bookId ?? finalStatus.book?.id;

                if (finalStatus.status === 'failed' || !designId) {
                    throw new ApiError({
                        statusCode: 502,
                        code: finalStatus.error?.code ?? 'INTERNAL',
                        message:
                            finalStatus.error?.message ?? 'generation failed',
                    });
                }

                const detail = await getStudentDesign(designId);
                const story = designDetailToStory(detail, currentStudent.id);

                setConfig({
                    id: story.id,
                    protagonist: '',
                    scenery: '',
                    mission: '',
                    style: story.style,
                    title: story.title,
                    content: story.content ?? '',
                    imageUrl: story.image_url ?? undefined,
                    type: 'design',
                });
                setGenerationProgress({
                    status: MESSAGES.designGeneration.completed,
                    progress: 100,
                });
                speakWithState(t('wizard.designReady', { title: story.title }));
                setStep('STORY_DETAILS');
            } catch (err) {
                if (err instanceof DOMException && err.name === 'AbortError') {
                    return;
                }

                const failureMessage =
                    err instanceof ApiError
                        ? messageForErrorCode(err.code)
                        : err instanceof NetworkError
                          ? MESSAGES.errors.network
                          : MESSAGES.errors.generic;

                setGenerationProgress({
                    status: MESSAGES.designGeneration.failed,
                    progress: 0,
                });
                setError(failureMessage);
                speakWithState(failureMessage);
                // Never park the UI on the spinner: back to style selection.
                setStep('SELECT_DESIGN_STYLE');
            }
        };

        void run();

        return () => controller.abort();
    }, [step, currentStudent]);

    // Presentation generation through the Nest backend (SPEC-029B).
    useEffect(() => {
        if (step !== 'GENERATING_PRESENTATION' || !currentStudent) return;

        const controller = new AbortController();
        setError(null);
        setGenerationProgress({ status: MESSAGES.presentationGeneration.queued, progress: 10 });

        const topic = presentationInput.topic.trim();
        const style = presentationInput.style;
        const slideCount = presentationInput.slideCount;

        const run = async () => {
            if (!topic || slideCount === 0) {
                setError(MESSAGES.errors.generic);
                setStep('SELECT_PRESENTATION_TOPIC');
                return;
            }

            try {
                const job = await requestPresentationGeneration({
                    topic,
                    style,
                    slideCount,
                    audience: 'child',
                    profileId: currentStudent.id,
                });
                const finalStatus = await followJob(job.jobId, {
                    signal: controller.signal,
                    onStatus: (status) => {
                        setGenerationProgress({
                            status:
                                status.status === 'completed'
                                    ? MESSAGES.presentationGeneration.completed
                                    : MESSAGES.presentationGeneration.processing,
                            progress:
                                status.progress ??
                                (status.status === 'queued' ? 15 : 60),
                        });
                    },
                });

                const presentationId = finalStatus.bookId ?? finalStatus.book?.id;

                if (finalStatus.status === 'failed' || !presentationId) {
                    throw new ApiError({
                        statusCode: 502,
                        code: finalStatus.error?.code ?? 'INTERNAL',
                        message:
                            finalStatus.error?.message ?? 'generation failed',
                    });
                }

                const detail = await getStudentPresentation(presentationId);
                const story = presentationDetailToStory(detail, currentStudent.id);

                setConfig({
                    id: story.id,
                    protagonist: '',
                    scenery: '',
                    mission: '',
                    style: story.style,
                    title: story.title,
                    content: story.content ?? '',
                    imageUrl: story.image_url ?? undefined,
                    type: 'presentation',
                });
                setGenerationProgress({
                    status: MESSAGES.presentationGeneration.completed,
                    progress: 100,
                });
                speakWithState(t('wizard.presentationReady', { title: story.title }));
                setStep('STORY_DETAILS');
            } catch (err) {
                if (err instanceof DOMException && err.name === 'AbortError') {
                    return;
                }

                const failureMessage =
                    err instanceof ApiError
                        ? messageForErrorCode(err.code)
                        : err instanceof NetworkError
                          ? MESSAGES.errors.network
                          : MESSAGES.errors.generic;

                setGenerationProgress({
                    status: MESSAGES.presentationGeneration.failed,
                    progress: 0,
                });
                setError(failureMessage);
                speakWithState(failureMessage);
                // Never park the UI on the spinner: back to style selection.
                setStep('SELECT_PRESENTATION_STYLE');
            }
        };

        void run();

        return () => controller.abort();
    }, [step, currentStudent]);

    // Board generation through the Nest backend (SPEC-029C).
    useEffect(() => {
        if (step !== 'GENERATING_COMMUNICATION' || !currentStudent) return;

        const controller = new AbortController();
        setError(null);
        setGenerationProgress({ status: MESSAGES.communicationGeneration.queued, progress: 10 });

        const kind = communicationInput.kind;
        const topic = communicationInput.topic.trim();
        const style = communicationInput.style;
        const cellCount = communicationInput.cellCount;

        const run = async () => {
            if (!kind || !topic || cellCount === 0) {
                setError(MESSAGES.errors.generic);
                setStep('SELECT_COMMUNICATION_KIND');
                return;
            }

            try {
                const job = await requestCommunicationGeneration({
                    kind,
                    topic,
                    style,
                    cellCount,
                    audience: 'child',
                    profileId: currentStudent.id,
                });
                const finalStatus = await followJob(job.jobId, {
                    signal: controller.signal,
                    onStatus: (status) => {
                        setGenerationProgress({
                            status:
                                status.status === 'completed'
                                    ? MESSAGES.communicationGeneration.completed
                                    : MESSAGES.communicationGeneration.processing,
                            progress:
                                status.progress ??
                                (status.status === 'queued' ? 15 : 60),
                        });
                    },
                });

                const boardId = finalStatus.bookId ?? finalStatus.book?.id;

                if (finalStatus.status === 'failed' || !boardId) {
                    throw new ApiError({
                        statusCode: 502,
                        code: finalStatus.error?.code ?? 'INTERNAL',
                        message:
                            finalStatus.error?.message ?? 'generation failed',
                    });
                }

                const detail = await getStudentCommunication(boardId);
                setBoardDetail(detail);
                setLastSpokenCell('');
                setConfig({
                    id: detail.id,
                    protagonist: '',
                    scenery: '',
                    mission: '',
                    style: detail.style,
                    title: detail.title,
                    content: '',
                    imageUrl: undefined,
                    type: 'communication',
                });
                setGenerationProgress({
                    status: MESSAGES.communicationGeneration.completed,
                    progress: 100,
                });
                speakWithState(t('wizard.communicationReady', { title: detail.title }));
                setStep('BOARD_USE');
            } catch (err) {
                if (err instanceof DOMException && err.name === 'AbortError') {
                    return;
                }

                const failureMessage =
                    err instanceof ApiError
                        ? messageForErrorCode(err.code)
                        : err instanceof NetworkError
                          ? MESSAGES.errors.network
                          : MESSAGES.errors.generic;

                setGenerationProgress({
                    status: MESSAGES.communicationGeneration.failed,
                    progress: 0,
                });
                setError(failureMessage);
                speakWithState(failureMessage);
                // Never park the UI on the spinner: back to style selection.
                setStep('SELECT_COMMUNICATION_STYLE');
            }
        };

        void run();

        return () => controller.abort();
    }, [step, currentStudent]);
    if (isLoading) {
        return (
            <div className="min-h-[100dvh] flex items-center justify-center bg-gradient-to-br from-slate-900 to-slate-950">
                <div className="text-center">
                    <span className="material-symbols-outlined text-6xl text-primary animate-spin">progress_activity</span>
                    <p className="mt-4 text-lg text-gray-400">Cargando...</p>
                </div>
            </div>
        );
    }

    const isGenerating =
        step === 'GENERATING' ||
        step === 'GENERATING_DESIGN' ||
        step === 'GENERATING_PRESENTATION' ||
        step === 'GENERATING_COMMUNICATION';

    const textSteps: AppStep[] = [
        'SELECT_DESIGN_MESSAGE',
        'SELECT_PRESENTATION_TOPIC',
        'SELECT_COMMUNICATION_TOPIC',
    ];

    const columnsCount = accessibility.scanColumns;
    const columnsNote = currentStudent
        ? `${currentStudent.name} · ${columnsCount} ${columnsCount === 1 ? 'columna' : 'columnas'}`
        : 'Futurar';

    const kioskRail = (
        <aside
            aria-label="Navegación"
            className="kiosk-rail flex w-[84px] flex-none flex-col items-center gap-3 border-r border-white/10 bg-black/25 py-[18px] print:hidden"
        >
            <span
                className="mb-2.5 flex size-[46px] items-center justify-center rounded-xl bg-primary/20 text-primary"
                title="Futurar"
            >
                <span className="material-symbols-outlined text-2xl" aria-hidden="true">rocket</span>
            </span>
            {currentStudent && step !== 'MENU' && (
                <button
                    type="button"
                    onClick={handleBackToMenu}
                    aria-label="Menú principal"
                    title="Menú principal"
                    className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white transition-colors hover:bg-white/10"
                >
                    <span className="material-symbols-outlined" aria-hidden="true">home</span>
                </button>
            )}
            <span className="flex-1" />
            {!currentStudent && step === 'PROFILE' && (
                <button
                    type="button"
                    onClick={onSwitchToTeacher}
                    aria-label="Panel Docente"
                    title="Panel Docente"
                    className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10"
                >
                    <span className="material-symbols-outlined" aria-hidden="true">settings</span>
                </button>
            )}
            <span
                className={`size-3 rounded-full ${isSpeaking ? 'bg-primary' : 'bg-green-400'}`}
                aria-hidden="true"
            />
            {currentStudent && (
                <button
                    type="button"
                    onClick={handleBackToProfile}
                    aria-label="Salir"
                    title="Salir"
                    className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-red-400 transition-colors hover:bg-white/10"
                >
                    <span className="material-symbols-outlined" aria-hidden="true">logout</span>
                </button>
            )}
        </aside>
    );

    const pauseOverlay = isPaused ? (
        <div className="pause-overlay fixed inset-0 z-40 flex flex-col items-center justify-center bg-black/70 p-4 text-center backdrop-blur-sm print:hidden">
            <span className="material-symbols-outlined text-9xl text-amber-400 animate-pulse" aria-hidden="true">
                pause_circle
            </span>
            <h2 className="mt-6 text-3xl font-bold text-white">En Pausa</h2>
            <p className="mt-2 text-gray-400">Toma un descanso</p>
            <p className="mt-6 text-sm text-gray-400">Presiona el botón flotante para continuar</p>
        </div>
    ) : null;

    const kioskFrame = (content: React.ReactNode) => (
        <div className="app-shell flex min-h-[100dvh] bg-gradient-to-br from-slate-900 via-background-dark to-slate-950 text-white font-display">
            {kioskRail}
            <div className="kiosk-content flex min-w-0 flex-1 flex-col">
                <div className="kiosk-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">{content}</div>
                <footer className="app-footer flex items-center justify-between gap-4 border-t border-white/10 bg-black/25 px-6 py-2.5 text-[13px] text-slate-400 print:hidden">
                    <span className="inline-flex items-center gap-2 font-bold uppercase tracking-[0.05em]">
                        {isSpeaking ? 'Leyendo…' : isPaused ? 'En pausa' : 'Listo'}
                    </span>
                    <span>{columnsNote}</span>
                </footer>
            </div>
            {pauseOverlay}
            {currentStudent && !isGenerating && (
                <FloatingControls onGoToMenu={handleBackToMenu} />
            )}
        </div>
    );

    // Vista de detalles del cuento (Previa a la lectura)
    if (step === 'STORY_DETAILS' && config.content) {
        // Reconstruct Story object from config
        const currentStory: any = {
            id: config.id ?? 'temp',
            title: config.title || '',
            content: config.content,
            protagonist: config.protagonist,
            scenery: config.scenery,
            mission: config.mission,
            style: config.style,
            image_url: config.imageUrl || null,
            pages: config.pages,
            student_id: currentStudent?.id || '',
            type: config.type,
            dedication_to: config.dedication ?? null,
            dedication_reason: null,
            dedication_position: config.dedicationPosition ?? null,
            storySize: config.storySize,
            audience: config.audience,
            customStructure: config.customStructure,
            is_favorite: config.isFavorite ?? false
        };

        return kioskFrame(
            <StoryDetails
                story={currentStory}
                persisted={Boolean(config.id)}
                bookId={config.type === 'story' ? config.id : undefined}
                designId={config.type === 'design' ? config.id : undefined}
                studentId={currentStudent?.id}
                onBack={() => {
                    setStep('LIBRARY');
                    speakWithState("Volviendo a la biblioteca");
                }}
                onRead={() => {
                    setStep('RESULT_VIEW');
                    speakWithState("Disfruta tu lectura");
                }}
                onGoMenu={() => {
                    setStep('MENU');
                    speakWithState("Menú principal");
                }}
                voiceEnabled={voiceEnabled}
                scanInterval={scanInterval}
                soundEnabled={soundEnabled}
                isPaused={scanningPaused}
                columns={columnsCount}
                studentName={currentStudent?.name}
                studentIcon={currentStudent?.avatar_icon || 'person'}
            />,
        );
    }

    // Vista de lectura del cuento
    if (step === 'RESULT_VIEW' && config.content) {
        return kioskFrame(
            <div className="reader-view flex min-w-0 flex-1 flex-col">
                <StoryReader
                    title={config.title || `Las Aventuras de ${config.protagonist}`}
                    content={config.content}
                    pages={config.pages}
                    protagonist={config.protagonist}
                    scenery={config.scenery}
                    mission={config.mission}
                    style={config.style}
                    storySize={config.storySize}
                    audience={config.audience}
                    customStructure={config.customStructure}
                    studentId={currentStudent?.id}
                    // Tableros y diseños/presentaciones are already persisted
                    // server-side: keep the legacy auto-save off and skip
                    // book-only mutations.
                    persisted={config.type === 'design' || config.type === 'presentation' || config.type === 'communication' ? true : Boolean(config.id)}
                    bookId={config.type === 'design' || config.type === 'presentation' || config.type === 'communication' ? undefined : config.id}
                    dedication={config.dedication}
                    dedicationPosition={config.dedicationPosition}
                    isFavorite={config.isFavorite}
                    onDedicationChange={(entry) =>
                        setConfig((prev) => ({
                            ...prev,
                            dedication: entry?.text || undefined,
                            dedicationPosition: entry?.position,
                        }))
                    }
                    onFavoriteChange={(isFavorite) =>
                        setConfig((prev) => ({ ...prev, isFavorite }))
                    }
                    initialScrollTop={initialScrollTop}
                    onScrollProgress={handleViewerScroll}
                    onClose={() => setStep('STORY_DETAILS')}
                    onRead={speakWithState}
                    onCreateAnother={handleCreateAnother}
                    scanInterval={scanInterval}
                    voiceEnabled={voiceEnabled}
                />
            </div>,
        );
    }

    // Vista de biblioteca del estudiante
    if (step === 'LIBRARY' && currentStudent) {
        const handleSelectStory = (story: Story) => {
            if (story.type === 'communication') {
                // Boards open in the use view: fetch cells, then speak.
                const openBoard = async () => {
                    try {
                        const detail = await getStudentCommunication(story.id);
                        setBoardDetail(detail);
                        setLastSpokenCell('');
                        setStep('BOARD_USE');
                        speakWithState(`Has seleccionado ${detail.title}`);
                    } catch {
                        setError(MESSAGES.errors.libraryUnavailable);
                    }
                };
                void openBoard();
                return;
            }
            // Load story into config and show it
            setConfig({
                id: story.id,
                protagonist: story.protagonist,
                scenery: story.scenery,
                mission: story.mission,
                style: story.style,
                title: story.title,
                content: story.content || '',
                imageUrl: story.image_url || undefined,
                pages: story.pages,
                type: (story.type as 'story' | 'design' | 'presentation' | 'communication') || 'story',
                dedication: story.dedication_to ?? undefined,
                dedicationPosition:
                    (story.dedication_position as 'start' | 'end') ??
                    undefined,
                storySize: normalizeStorySize(story.storySize),
                audience: normalizeAudience(story.audience),
                customStructure: story.customStructure,
                isFavorite: story.is_favorite ?? false,
            });
            setStep('STORY_DETAILS');
            speakWithState(`Has seleccionado ${story.title}`);
        };

        return kioskFrame(
            <StudentLibrary
                studentId={currentStudent.id}
                studentName={currentStudent.name}
                scanInterval={scanInterval}
                scanColumns={columnsCount}
                voiceEnabled={voiceEnabled}
                soundEnabled={soundEnabled}
                isPaused={scanningPaused}
                onSelectStory={handleSelectStory}
                onBack={handleBackToMenu}
            />,
        );
    }

    // Vista de uso del tablero (SPEC-029C): celdas grandes, elegir habla.
    if (step === 'BOARD_USE' && currentStudent && boardDetail) {
        const cellOptions: ScanOption[] = boardDetail.cells.map((cell, index) => ({
            id: String(index),
            label: cell.label,
            icon: 'forum',
            image: cell.imageUrl ?? undefined,
        }));

        return kioskFrame(
            <FocusStage
                options={cellOptions}
                onSelect={handleBoardCellSelect}
                mapTitle={boardDetail.title}
                stepLabel="Tablero"
                studentName={currentStudent.name}
                studentIcon={currentStudent.avatar_icon || 'person'}
                columns={columnsCount}
                scanInterval={scanInterval}
                soundEnabled={soundEnabled}
                voiceEnabled={voiceEnabled}
                isPaused={scanningPaused}
                stageTop={
                    <p aria-live="polite" className="mb-2 min-h-8 text-lg font-bold text-slate-200">
                        {lastSpokenCell || boardDetail.topic}
                    </p>
                }
            />,
        );
    }

    const stepTitles: Partial<Record<AppStep, string>> = {
        MENU: t('wizard.menuTitle'),
        SELECT_PROTAGONIST: t('wizard.protagonistTitle'),
        SELECT_SCENERY: t('wizard.sceneryTitle'),
        SELECT_MISSION: t('wizard.missionTitle'),
        SELECT_STYLE: t('wizard.styleTitle'),
        BOOK_OPTIONS: t('wizard.bookOptionsTitle'),
        SELECT_DESIGN_OCCASION: t('wizard.designOccasionTitle'),
        SELECT_DESIGN_MESSAGE: t('wizard.designMessageTitle'),
        SELECT_DESIGN_STYLE: t('wizard.designStyleTitle'),
        SELECT_PRESENTATION_TOPIC: t('wizard.presentationTopicTitle'),
        SELECT_PRESENTATION_SLIDE_COUNT: t('wizard.presentationSlideCountTitle'),
        SELECT_PRESENTATION_STYLE: t('wizard.presentationStyleTitle'),
        SELECT_COMMUNICATION_KIND: t('wizard.communicationKindTitle'),
        SELECT_COMMUNICATION_TOPIC: t('wizard.communicationTopicTitle'),
        SELECT_COMMUNICATION_CELL_COUNT: t('wizard.communicationCellCountTitle'),
        SELECT_COMMUNICATION_STYLE: t('wizard.communicationStyleTitle'),
    };

    const stepLabels: Partial<Record<AppStep, string>> = {
        PROFILE: 'Elegí tu perfil',
        MENU: 'Menú principal',
        SELECT_PROTAGONIST: 'Crear cuento · paso 1 de 5',
        SELECT_SCENERY: 'Crear cuento · paso 2 de 5',
        SELECT_MISSION: 'Crear cuento · paso 3 de 5',
        SELECT_STYLE: 'Crear cuento · paso 4 de 5',
        BOOK_OPTIONS: 'Crear cuento · paso 5 de 5',
        SELECT_DESIGN_OCCASION: 'Diseñar',
        SELECT_DESIGN_MESSAGE: 'Diseñar',
        SELECT_DESIGN_STYLE: 'Diseñar',
        SELECT_PRESENTATION_TOPIC: 'Presentar',
        SELECT_PRESENTATION_SLIDE_COUNT: 'Presentar',
        SELECT_PRESENTATION_STYLE: 'Presentar',
        SELECT_COMMUNICATION_KIND: 'Tablero',
        SELECT_COMMUNICATION_TOPIC: 'Tablero',
        SELECT_COMMUNICATION_CELL_COUNT: 'Tablero',
        SELECT_COMMUNICATION_STYLE: 'Tablero',
    };

    const profileDescription = (opt: ScanOption): string | undefined => {
        const st = students.find((s) => s.id === opt.id);
        if (!st) return undefined;
        const mods = modulesFromStudent(st);
        const labels: string[] = [];
        if (mods.create) labels.push(t('wizard.createStory'));
        if (mods.library) labels.push(t('wizard.library'));
        if (mods.design) labels.push(t('wizard.design'));
        if (mods.presentation) labels.push(t('wizard.presentation'));
        if (mods.communication) labels.push(t('wizard.communication'));
        const cols = fromStudentSettings(st.student_settings).scanColumns;
        return `${cols} ${cols === 1 ? 'columna' : 'columnas'} · módulos: ${labels.join(' y ')}`;
    };

    const selectionChips = (
        <>
            {step !== 'MENU' && (config.protagonist || config.scenery || config.mission) && (
                <div className="mb-3 flex flex-wrap items-center justify-center gap-2">
                    {config.protagonist && (
                        <span className="rounded-full bg-primary/20 px-3 py-1 text-sm font-bold text-primary">
                            {config.protagonist}
                        </span>
                    )}
                    {config.scenery && (
                        <span className="rounded-full bg-blue-500/20 px-3 py-1 text-sm font-bold text-blue-400">
                            {config.scenery}
                        </span>
                    )}
                    {config.mission && (
                        <span className="rounded-full bg-green-500/20 px-3 py-1 text-sm font-bold text-green-400">
                            {config.mission}
                        </span>
                    )}
                </div>
            )}
            {step.startsWith('SELECT_DESIGN') && (designInput.occasionLabel || designInput.style) && (
                <div className="mb-3 flex flex-wrap items-center justify-center gap-2">
                    {designInput.occasionLabel && (
                        <span className="rounded-full bg-primary/20 px-3 py-1 text-sm font-bold text-primary">
                            {designInput.occasionLabel}
                        </span>
                    )}
                    {designInput.style && (
                        <span className="rounded-full bg-blue-500/20 px-3 py-1 text-sm font-bold text-blue-400">
                            {designInput.style}
                        </span>
                    )}
                </div>
            )}
            {step.startsWith('SELECT_PRESENTATION') && (presentationInput.topic || presentationInput.slideCountLabel || presentationInput.style) && (
                <div className="mb-3 flex flex-wrap items-center justify-center gap-2">
                    {presentationInput.topic && (
                        <span className="rounded-full bg-primary/20 px-3 py-1 text-sm font-bold text-primary">
                            {presentationInput.topic}
                        </span>
                    )}
                    {presentationInput.slideCountLabel && (
                        <span className="rounded-full bg-green-500/20 px-3 py-1 text-sm font-bold text-green-400">
                            {presentationInput.slideCountLabel}
                        </span>
                    )}
                    {presentationInput.style && (
                        <span className="rounded-full bg-blue-500/20 px-3 py-1 text-sm font-bold text-blue-400">
                            {presentationInput.style}
                        </span>
                    )}
                </div>
            )}
            {step.startsWith('SELECT_COMMUNICATION') && (communicationInput.kindLabel || communicationInput.topic || communicationInput.cellCountLabel || communicationInput.style) && (
                <div className="mb-3 flex flex-wrap items-center justify-center gap-2">
                    {communicationInput.kindLabel && (
                        <span className="rounded-full bg-primary/20 px-3 py-1 text-sm font-bold text-primary">
                            {communicationInput.kindLabel}
                        </span>
                    )}
                    {communicationInput.topic && (
                        <span className="rounded-full bg-teal-500/20 px-3 py-1 text-sm font-bold text-teal-300">
                            {communicationInput.topic}
                        </span>
                    )}
                    {communicationInput.cellCountLabel && (
                        <span className="rounded-full bg-green-500/20 px-3 py-1 text-sm font-bold text-green-400">
                            {communicationInput.cellCountLabel}
                        </span>
                    )}
                    {communicationInput.style && (
                        <span className="rounded-full bg-blue-500/20 px-3 py-1 text-sm font-bold text-blue-400">
                            {communicationInput.style}
                        </span>
                    )}
                </div>
            )}
        </>
    );

    const bookProgressDots = [
        'SELECT_PROTAGONIST',
        'SELECT_SCENERY',
        'SELECT_MISSION',
        'SELECT_STYLE',
        'BOOK_OPTIONS',
    ].includes(step) && (
        <div className="book-progress-dots mb-3 flex items-center justify-center gap-2" aria-hidden="true">
            <div className={`h-2 w-16 rounded-full transition-all ${step === 'SELECT_PROTAGONIST' || step === 'SELECT_SCENERY' || step === 'SELECT_MISSION' || step === 'SELECT_STYLE' || step === 'BOOK_OPTIONS' ? 'bg-primary' : 'bg-slate-700'}`} />
            <div className={`h-2 w-16 rounded-full transition-all ${step === 'SELECT_SCENERY' || step === 'SELECT_MISSION' || step === 'SELECT_STYLE' || step === 'BOOK_OPTIONS' ? 'bg-primary' : 'bg-slate-700'}`} />
            <div className={`h-2 w-16 rounded-full transition-all ${step === 'SELECT_MISSION' || step === 'SELECT_STYLE' || step === 'BOOK_OPTIONS' ? 'bg-primary' : 'bg-slate-700'}`} />
            <div className={`h-2 w-16 rounded-full transition-all ${step === 'SELECT_STYLE' || step === 'BOOK_OPTIONS' ? 'bg-primary' : 'bg-slate-700'}`} />
            <div className={`h-2 w-16 rounded-full transition-all ${step === 'BOOK_OPTIONS' ? 'bg-primary' : 'bg-slate-700'}`} />
        </div>
    );

    const errorBanner = error ? (
        <div className="px-4 pt-4 md:px-6">
            <div className="flex items-center gap-3 rounded-2xl border border-red-500/50 bg-red-500/20 p-4 text-red-300">
                <span className="material-symbols-outlined" aria-hidden="true">error</span>
                <span>{error}</span>
            </div>
        </div>
    ) : null;

    let content: React.ReactNode = null;

    if (step === 'PROFILE') {
        content = (
            <FocusStage
                options={profileOptions}
                onSelect={handleProfileSelect}
                mapTitle="¿Quién eres?"
                stepLabel="Elegí tu perfil"
                columns={Math.min(2, Math.max(1, profileOptions.length))}
                scanInterval={scanInterval}
                soundEnabled
                voiceEnabled={voiceEnabled}
                isPaused={scanningPaused}
                descriptionFor={profileDescription}
                emptyTitle="No hay estudiantes registrados"
                emptyHint="Agrega estudiantes desde el Panel Docente"
            />
        );
    } else if (isGenerating) {
        content = (
            <div className="generation-shell grid min-h-0 flex-1 grid-cols-1 grid-rows-1 gap-5 p-5 md:p-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(300px,0.95fr)]">
                <section className="generation-spotlight relative flex flex-col items-center justify-center overflow-hidden rounded-3xl border border-border-accent bg-gradient-to-br from-surface-dark/95 to-slate-950/85 px-7 py-10 text-center">
                    {currentStudent && (
                        <div className="wizard-top absolute top-[18px] left-6 flex items-center gap-2.5 text-[13px] font-bold text-slate-400">
                            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold uppercase tracking-[0.04em] text-slate-300">
                                <span className="material-symbols-outlined text-base text-primary" aria-hidden="true">
                                    {currentStudent.avatar_icon || 'person'}
                                </span>
                                {currentStudent.name}
                            </span>
                            <span>{stepLabels[step] ?? 'Crear'}</span>
                        </div>
                    )}
                    <div className="relative mb-8">
                        <span className="material-symbols-outlined text-8xl text-primary animate-pulse" aria-hidden="true">auto_fix</span>
                        <div className="absolute -bottom-2 left-1/2 flex -translate-x-1/2 gap-1">
                            <span className="size-2 animate-bounce rounded-full bg-primary" style={{ animationDelay: '0ms' }} />
                            <span className="size-2 animate-bounce rounded-full bg-primary" style={{ animationDelay: '150ms' }} />
                            <span className="size-2 animate-bounce rounded-full bg-primary" style={{ animationDelay: '300ms' }} />
                        </div>
                    </div>

                    <h1 className="mb-4 text-3xl font-black md:text-4xl">
                        {step === 'GENERATING_DESIGN'
                            ? t('wizard.generatingDesignTitle')
                            : step === 'GENERATING_PRESENTATION'
                              ? t('wizard.generatingPresentationTitle')
                              : step === 'GENERATING_COMMUNICATION'
                                ? t('wizard.generatingCommunicationTitle')
                                : t('wizard.generatingTitle')}
                    </h1>

                    <p className="mb-6 text-lg text-slate-400">
                        {generationProgress.status || 'La IA está escribiendo tu aventura única'}
                    </p>

                    <div className="h-3 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                            className="progress-fill h-full rounded-full bg-gradient-to-r from-primary to-blue-500"
                            style={{
                                transform: `scaleX(${Math.max(0, Math.min(100, generationProgress.progress)) / 100})`,
                            }}
                        />
                    </div>

                    {error && (
                        <div
                            role="alert"
                            className="mt-6 w-full rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-left"
                        >
                            <p className="font-medium text-red-300">{error}</p>
                            <button
                                onClick={() =>
                                    setStep(
                                        step === 'GENERATING_DESIGN'
                                            ? 'SELECT_DESIGN_STYLE'
                                            : step === 'GENERATING_PRESENTATION'
                                              ? 'SELECT_PRESENTATION_STYLE'
                                              : step === 'GENERATING_COMMUNICATION'
                                                ? 'SELECT_COMMUNICATION_STYLE'
                                                : 'SELECT_STYLE',
                                    )
                                }
                                className="mt-4 min-h-11 rounded-xl bg-primary px-6 py-3 font-bold transition-colors hover:bg-primary/80"
                            >
                                {t('wizard.retry')}
                            </button>
                        </div>
                    )}

                    {step === 'GENERATING_DESIGN' ? (
                        <div className="mt-8 rounded-2xl border border-slate-700 bg-slate-800/50 p-4">
                            <p className="text-sm text-slate-400">
                                {t('wizard.designPreview', {
                                    occasion: designInput.occasionLabel,
                                    style: designInput.style,
                                })}
                            </p>
                        </div>
                    ) : step === 'GENERATING_PRESENTATION' ? (
                        <div className="mt-8 rounded-2xl border border-slate-700 bg-slate-800/50 p-4">
                            <p className="text-sm text-slate-400">
                                {t('wizard.presentationPreview', {
                                    topic: presentationInput.topic,
                                    slideCount: presentationInput.slideCount,
                                    style: presentationInput.style,
                                })}
                            </p>
                        </div>
                    ) : step === 'GENERATING_COMMUNICATION' ? (
                        <div className="mt-8 rounded-2xl border border-slate-700 bg-slate-800/50 p-4">
                            <p className="text-sm text-slate-400">
                                {t('wizard.communicationPreview', {
                                    kind: communicationInput.kindLabel,
                                    topic: communicationInput.topic,
                                    cellCount: communicationInput.cellCount,
                                    style: communicationInput.style,
                                })}
                            </p>
                        </div>
                    ) : (
                        <div className="mt-8 rounded-2xl border border-slate-700 bg-slate-800/50 p-4">
                            <p className="text-sm text-slate-400">
                                Protagonista: <span className="font-bold text-primary">{config.protagonist}</span> •
                                Escenario: <span className="font-bold text-blue-400">{config.scenery}</span> •
                                Misión: <span className="font-bold text-green-400">{config.mission}</span>
                            </p>
                        </div>
                    )}
                </section>

                <section className="flex min-h-0 flex-col rounded-3xl border border-border-accent bg-surface-dark/60 p-4">
                    <h2 className="mb-3 text-sm font-extrabold uppercase tracking-[0.08em] text-slate-300">Generando</h2>
                    <p className="p-4 text-center text-sm text-slate-400">
                        La generación está en curso. Escuchá las indicaciones.
                    </p>
                </section>
            </div>
        );
    } else if (step === 'BOOK_OPTIONS') {
        const selectedSizeLabel = t(STORY_SIZE_LABEL_KEYS[bookPreferences.storySize]);
        const selectedAudienceLabel = t(
            AUDIENCE_LABEL_KEYS[bookPreferences.audience],
        );

        content = (
            <div className="wizard-shell p-5 md:p-6">
                <section className="wizard-panel relative mx-auto max-w-2xl rounded-3xl border border-border-accent bg-gradient-to-br from-surface-dark/95 to-slate-950/85 px-7 pt-10 pb-12">
                    {currentStudent && (
                        <div className="wizard-top absolute top-[18px] left-6 flex items-center gap-2.5 text-[13px] font-bold text-slate-400">
                            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold uppercase tracking-[0.04em] text-slate-300">
                                <span className="material-symbols-outlined text-base text-primary" aria-hidden="true">
                                    {currentStudent.avatar_icon || 'person'}
                                </span>
                                {currentStudent.name}
                            </span>
                            <span>{stepLabels[step]}</span>
                        </div>
                    )}
                    <h2 className="mb-2 mt-6 text-center text-2xl font-black md:text-4xl">
                        {t('wizard.bookOptionsTitle')}
                    </h2>
                    <p className="mb-6 text-center text-base text-slate-400">
                        {t('wizard.bookOptionsIntro')}
                    </p>

                    <form
                        className="mx-auto flex max-w-xl flex-col gap-6 text-left"
                        onSubmit={(event) => {
                            event.preventDefault();
                            handleBookOptionsSubmit();
                        }}
                    >
                        <fieldset>
                            <legend className="mb-2 text-base font-bold text-gray-200 md:text-lg">
                                {t('wizard.storySizeLabel')}
                            </legend>
                            <div className="wizard-choice-grid grid gap-3" role="group" aria-label={t('wizard.storySizeLabel')}>
                                {STORY_SIZES.map((size) => (
                                    <button
                                        key={size}
                                        type="button"
                                        aria-pressed={bookPreferences.storySize === size}
                                        {...activateProps(() =>
                                            setBookPreferences((prev) => ({
                                                ...prev,
                                                storySize: size,
                                                storySizeTouched: true,
                                            })),
                                        )}
                                        className={`min-h-11 rounded-xl border-2 p-4 text-center transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                                            bookPreferences.storySize === size
                                                ? 'border-primary bg-primary/10'
                                                : 'border-border-accent bg-background-dark/50 hover:border-gray-500'
                                        }`}
                                    >
                                        <span className="block text-lg font-bold text-white">
                                            {t(STORY_SIZE_LABEL_KEYS[size])}
                                        </span>
                                        <span className="block text-sm text-slate-400">
                                            {t('wizard.storySizePages', {
                                                pages: STORY_SIZE_PAGES[size],
                                            })}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </fieldset>

                        <fieldset>
                            <legend className="mb-2 text-base font-bold text-gray-200 md:text-lg">
                                {t('wizard.audienceLabel')}
                            </legend>
                            <div className="wizard-choice-grid grid gap-3" role="group" aria-label={t('wizard.audienceLabel')}>
                                {AUDIENCES.map((audience) => (
                                    <button
                                        key={audience}
                                        type="button"
                                        aria-pressed={bookPreferences.audience === audience}
                                        {...activateProps(() =>
                                            setBookPreferences((prev) => ({
                                                ...prev,
                                                audience,
                                                audienceTouched: true,
                                            })),
                                        )}
                                        className={`min-h-11 rounded-xl border-2 px-4 py-3 text-center text-base font-bold transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                                            bookPreferences.audience === audience
                                                ? 'border-primary bg-primary/10 text-white'
                                                : 'border-border-accent bg-background-dark/50 text-slate-300 hover:border-gray-500'
                                        }`}
                                    >
                                        {t(AUDIENCE_LABEL_KEYS[audience])}
                                    </button>
                                ))}
                            </div>
                        </fieldset>

                        <div>
                            <label
                                htmlFor="book-custom-structure"
                                className="mb-1 block text-base font-bold text-gray-200 md:text-lg"
                            >
                                {t('wizard.customStructureLabel')}
                            </label>
                            <textarea
                                id="book-custom-structure"
                                value={bookPreferences.customStructure}
                                maxLength={500}
                                rows={4}
                                placeholder={t('wizard.customStructurePlaceholder')}
                                onChange={(event) =>
                                    setBookPreferences((prev) => ({
                                        ...prev,
                                        customStructure: event.target.value,
                                    }))
                                }
                                className="min-h-11 w-full rounded-2xl border-2 border-white/10 bg-slate-800/80 p-4 text-lg text-white placeholder:text-gray-500 focus:border-primary focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                            />
                            <p className="mt-1 text-sm text-gray-400">
                                {t('wizard.customStructureHint')}
                            </p>
                            <p aria-live="polite" className="mt-1 text-sm font-bold text-gray-300">
                                {t('wizard.customStructureCount', {
                                    current: bookPreferences.customStructure.length,
                                    total: 500,
                                })}
                            </p>
                            <p className="mt-2 text-xs text-amber-400/90">
                                {t('config.customStructurePrivacy')}
                            </p>
                        </div>

                        <fieldset>
                            <legend className="mb-2 text-base font-bold text-gray-200 md:text-lg">
                                {t('wizard.dedicationLabel')}
                            </legend>
                            <label
                                htmlFor="book-dedication-to"
                                className="mb-1 block text-sm font-bold text-gray-200"
                            >
                                {t('wizard.dedicationToLabel')}
                            </label>
                            <input
                                id="book-dedication-to"
                                type="text"
                                value={bookPreferences.dedicationTo}
                                maxLength={80}
                                placeholder={t('wizard.dedicationToPlaceholder')}
                                onChange={(event) =>
                                    setBookPreferences((prev) => ({
                                        ...prev,
                                        dedicationTo: event.target.value,
                                    }))
                                }
                                className="mb-4 min-h-11 w-full rounded-2xl border-2 border-white/10 bg-slate-800/80 px-4 py-3 text-lg text-white placeholder:text-gray-500 focus:border-primary focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                            />

                            <label
                                htmlFor="book-dedication-reason"
                                className="mb-1 block text-sm font-bold text-gray-200"
                            >
                                {t('wizard.dedicationReasonLabel')}
                            </label>
                            <input
                                id="book-dedication-reason"
                                type="text"
                                value={bookPreferences.dedicationReason}
                                maxLength={200}
                                placeholder={t('wizard.dedicationReasonPlaceholder')}
                                onChange={(event) =>
                                    setBookPreferences((prev) => ({
                                        ...prev,
                                        dedicationReason: event.target.value,
                                    }))
                                }
                                className="min-h-11 w-full rounded-2xl border-2 border-white/10 bg-slate-800/80 px-4 py-3 text-lg text-white placeholder:text-gray-500 focus:border-primary focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                            />
                            <p className="mt-1 text-sm text-gray-400">
                                {t('wizard.dedicationReasonHint')}
                            </p>
                            <p aria-live="polite" className="mt-1 text-sm font-bold text-gray-300">
                                {t('wizard.dedicationReasonCount', {
                                    current: bookPreferences.dedicationReason.length,
                                    total: 200,
                                })}
                            </p>

                            <p
                                id="book-dedication-position-label"
                                className="mt-4 mb-2 text-sm font-bold text-gray-200"
                            >
                                {t('wizard.dedicationPositionLabel')}
                            </p>
                            <div
                                role="group"
                                aria-labelledby="book-dedication-position-label"
                                className="flex gap-3"
                            >
                                {([
                                    { value: 'start' as const, labelKey: 'wizard.dedicationStart' as const },
                                    { value: 'end' as const, labelKey: 'wizard.dedicationEnd' as const },
                                ]).map((option) => (
                                    <button
                                        key={option.value}
                                        type="button"
                                        aria-pressed={bookPreferences.dedicationPosition === option.value}
                                        {...activateProps(() =>
                                            setBookPreferences((prev) => ({
                                                ...prev,
                                                dedicationPosition: option.value,
                                            })),
                                        )}
                                        className={`min-h-11 flex-1 rounded-xl border-2 px-4 py-3 font-bold transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                                            bookPreferences.dedicationPosition === option.value
                                                ? 'border-primary bg-primary/20 text-white'
                                                : 'border-white/10 text-gray-400 hover:border-white/30'
                                        }`}
                                    >
                                        {t(option.labelKey)}
                                    </button>
                                ))}
                            </div>
                        </fieldset>

                        <p className="text-sm text-slate-400">
                            {t('wizard.storySizeLabel')}:{' '}
                            <span className="font-bold text-white">{selectedSizeLabel}</span>{' '}
                            • {t('wizard.audienceLabel')}:{' '}
                            <span className="font-bold text-white">{selectedAudienceLabel}</span>
                        </p>

                        <div className="flex flex-col gap-3 sm:flex-row-reverse">
                            <button
                                type="button"
                                {...activateProps(handleBookOptionsSubmit)}
                                className="min-h-11 flex-1 rounded-2xl bg-primary px-8 py-4 text-lg font-bold transition-all hover:bg-primary/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                            >
                                {t('wizard.createBook')}
                            </button>
                            <button
                                type="button"
                                {...activateProps(() => {
                                    speakWithState(stepTitles.SELECT_STYLE ?? '');
                                    setStep('SELECT_STYLE');
                                })}
                                className="min-h-11 rounded-2xl border border-white/10 bg-white/5 px-8 py-4 text-lg font-bold text-slate-200 transition-all hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                            >
                                {t('wizard.back')}
                            </button>
                        </div>
                    </form>
                </section>
            </div>
        );
    } else if (textSteps.includes(step)) {
        content = (
            <div className="wizard-shell p-5 md:p-6">
                <section className="wizard-panel relative mx-auto max-w-2xl rounded-3xl border border-border-accent bg-gradient-to-br from-surface-dark/95 to-slate-950/85 px-7 pt-10 pb-12">
                    {currentStudent && (
                        <div className="wizard-top absolute top-[18px] left-6 flex items-center gap-2.5 text-[13px] font-bold text-slate-400">
                            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold uppercase tracking-[0.04em] text-slate-300">
                                <span className="material-symbols-outlined text-base text-primary" aria-hidden="true">
                                    {currentStudent.avatar_icon || 'person'}
                                </span>
                                {currentStudent.name}
                            </span>
                            <span>{stepLabels[step]}</span>
                        </div>
                    )}
                    <h2 className="mb-6 mt-6 text-center text-2xl font-black md:text-4xl">
                        {stepTitles[step]}
                    </h2>
                    {step === 'SELECT_COMMUNICATION_TOPIC' ? (
                        <form
                            className="mx-auto flex max-w-xl flex-col gap-4 text-left"
                            onSubmit={(event) => {
                                event.preventDefault();
                                handleCommunicationTopicNext();
                            }}
                        >
                            <label
                                htmlFor="communication-topic"
                                className="text-base font-bold text-gray-200 md:text-lg"
                            >
                                {t('wizard.communicationTopicLabel')}
                            </label>
                            <textarea
                                id="communication-topic"
                                value={communicationInput.topic}
                                maxLength={COMMUNICATION_TOPIC_MAX_LENGTH}
                                rows={3}
                                placeholder={t('wizard.communicationTopicPlaceholder')}
                                onChange={(event) =>
                                    setCommunicationInput((prev) => ({
                                        ...prev,
                                        topic: event.target.value,
                                    }))
                                }
                                className="min-h-11 w-full rounded-2xl border-2 border-white/10 bg-slate-800/80 p-4 text-lg text-white placeholder:text-gray-500 focus:border-primary focus:outline-none"
                            />
                            <p className="text-sm text-gray-400">
                                {t('wizard.communicationTopicHint')}
                            </p>
                            <p aria-live="polite" className="text-sm font-bold text-gray-300">
                                {t('wizard.communicationTopicCount', {
                                    current: communicationInput.topic.length,
                                    total: COMMUNICATION_TOPIC_MAX_LENGTH,
                                })}
                            </p>
                            <button
                                type="submit"
                                disabled={!communicationInput.topic.trim()}
                                className="min-h-11 rounded-2xl bg-primary px-8 py-4 text-lg font-bold transition-all hover:bg-primary/80 disabled:opacity-40"
                            >
                                {t('wizard.communicationTopicNext')}
                            </button>
                        </form>
                    ) : step === 'SELECT_PRESENTATION_TOPIC' ? (
                        <form
                            className="mx-auto flex max-w-xl flex-col gap-4 text-left"
                            onSubmit={(event) => {
                                event.preventDefault();
                                handlePresentationTopicNext();
                            }}
                        >
                            <label
                                htmlFor="presentation-topic"
                                className="text-base font-bold text-gray-200 md:text-lg"
                            >
                                {t('wizard.presentationTopicLabel')}
                            </label>
                            <textarea
                                id="presentation-topic"
                                value={presentationInput.topic}
                                maxLength={PRESENTATION_TOPIC_MAX_LENGTH}
                                rows={3}
                                placeholder={t('wizard.presentationTopicPlaceholder')}
                                onChange={(event) =>
                                    setPresentationInput((prev) => ({
                                        ...prev,
                                        topic: event.target.value,
                                    }))
                                }
                                className="min-h-11 w-full rounded-2xl border-2 border-white/10 bg-slate-800/80 p-4 text-lg text-white placeholder:text-gray-500 focus:border-primary focus:outline-none"
                            />
                            <p className="text-sm text-gray-400">
                                {t('wizard.presentationTopicHint')}
                            </p>
                            <p aria-live="polite" className="text-sm font-bold text-gray-300">
                                {t('wizard.presentationTopicCount', {
                                    current: presentationInput.topic.length,
                                    total: PRESENTATION_TOPIC_MAX_LENGTH,
                                })}
                            </p>
                            <button
                                type="submit"
                                disabled={!presentationInput.topic.trim()}
                                className="min-h-11 rounded-2xl bg-primary px-8 py-4 text-lg font-bold transition-all hover:bg-primary/80 disabled:opacity-40"
                            >
                                {t('wizard.presentationTopicNext')}
                            </button>
                        </form>
                    ) : (
                        <form
                            className="mx-auto flex max-w-xl flex-col gap-4 text-left"
                            onSubmit={(event) => {
                                event.preventDefault();
                                handleDesignMessageNext();
                            }}
                        >
                            <label
                                htmlFor="design-message"
                                className="text-base font-bold text-gray-200 md:text-lg"
                            >
                                {t('wizard.designMessageLabel')}
                            </label>
                            <textarea
                                id="design-message"
                                value={designInput.message}
                                maxLength={DESIGN_MESSAGE_MAX_LENGTH}
                                rows={3}
                                placeholder={t('wizard.designMessagePlaceholder')}
                                onChange={(event) =>
                                    setDesignInput((prev) => ({
                                        ...prev,
                                        message: event.target.value,
                                    }))
                                }
                                className="min-h-11 w-full rounded-2xl border-2 border-white/10 bg-slate-800/80 p-4 text-lg text-white placeholder:text-gray-500 focus:border-primary focus:outline-none"
                            />
                            <p className="text-sm text-gray-400">
                                {t('wizard.designMessageHint')}
                            </p>
                            <p aria-live="polite" className="text-sm font-bold text-gray-300">
                                {t('wizard.designMessageCount', {
                                    current: designInput.message.length,
                                    total: DESIGN_MESSAGE_MAX_LENGTH,
                                })}
                            </p>
                            <button
                                type="submit"
                                disabled={!designInput.message.trim()}
                                className="min-h-11 rounded-2xl bg-primary px-8 py-4 text-lg font-bold transition-all hover:bg-primary/80 disabled:opacity-40"
                            >
                                {t('wizard.designMessageNext')}
                            </button>
                        </form>
                    )}
                </section>
            </div>
        );
    } else if (stepTitles[step] || step === 'MENU') {
        content = (
            <FocusStage
                options={pageOptions}
                onSelect={handleWizardSelect}
                mapTitle={stepTitles[step] ?? ''}
                stepLabel={stepLabels[step] ?? ''}
                studentName={currentStudent?.name}
                studentIcon={currentStudent?.avatar_icon || 'person'}
                columns={columnsCount}
                scanInterval={scanInterval}
                soundEnabled={soundEnabled}
                voiceEnabled={voiceEnabled}
                isPaused={scanningPaused}
                descriptionFor={(opt) => opt.description}
                stageTop={
                    <div className="flex flex-col items-center">
                        {bookProgressDots}
                        {selectionChips}
                    </div>
                }
                mapExtra={
                    pageCount > 1 ? (
                        <p aria-live="polite" className="mb-2 text-xs font-bold text-slate-300">
                            {t('wizard.pageIndicator', { current: safePage + 1, total: pageCount })}
                        </p>
                    ) : undefined
                }
                emptyTitle={t('wizard.noModules')}
            />
        );
    } else if ((step === 'RESULT_VIEW' || step === 'STORY_DETAILS') && !config.content) {
        content = (
            <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
                <span className="material-symbols-outlined mb-4 animate-bounce text-6xl text-red-400" aria-hidden="true">error_outline</span>
                <h3 className="mb-2 text-2xl font-bold text-white">Error al cargar el contenido</h3>
                <p className="mb-6 text-gray-400">No se pudo recuperar la historia.</p>
                <button
                    onClick={handleBackToMenu}
                    className="rounded-full bg-primary px-8 py-3 font-bold text-white transition-all hover:bg-primary/80"
                >
                    {t('wizard.backToMenu')}
                </button>
            </div>
        );
    }

    return kioskFrame(
        <>
            {errorBanner}
            {content}
        </>,
    );
};

// Wrapper component that provides the context
const StudentApp: React.FC<StudentAppProps> = (props) => {
    return (
        <ScanSettingsProvider>
            <StudentAppInner {...props} />
        </ScanSettingsProvider>
    );
};

export default StudentApp;
