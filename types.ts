export interface ScanOption {
  id: string;
  label: string;
  icon: string;
  image?: string;
  description?: string;
  /** SPEC-023B: scan page (level) this option belongs to. */
  level?: number;
}

/** SPEC-037: one storybook page with its optional illustration. */
export interface StoryPage {
  pageNumber: number;
  content: string;
  imagePrompt?: string;
  imageUrl?: string;
}

export enum AppStep {
  PROFILE = 'PROFILE',
  MENU = 'MENU',
  SELECT_PROTAGONIST = 'SELECT_PROTAGONIST',
  SELECT_SCENERY = 'SELECT_SCENERY',
  SELECT_MISSION = 'SELECT_MISSION',
  SELECT_STYLE = 'SELECT_STYLE',
  GENERATING = 'GENERATING',
  RESULT_VIEW = 'RESULT_VIEW',
  LIBRARY = 'LIBRARY',
  LIBRARY_ITEM_OPTIONS = 'LIBRARY_ITEM_OPTIONS',
  READ_STORY = 'READ_STORY',
  DEDICATE_RECIPIENT = 'DEDICATE_RECIPIENT',
  DEDICATE_REASON = 'DEDICATE_REASON',
  DEDICATE_POSITION = 'DEDICATE_POSITION',
  SETTINGS = 'SETTINGS',
  TEACHER_PANEL = 'TEACHER_PANEL'
}

export interface StoryConfig {
  id?: string;
  title?: string;
  protagonist: string;
  /** SPEC-040: opaque protagonist photo id for a ready character sheet. */
  protagonistPhotoId?: string;
  scenery: string;
  mission: string;
  style: string;
  content?: string;
  imageUrl?: string;
  type: 'story' | 'design' | 'presentation' | 'communication';
  date?: string;
  studentId?: string;
}

export interface DedicationConfig {
  to: string;
  reason: string;
  position: 'start' | 'end';
}

// Configuración de accesibilidad para escaneo
export interface ScanConfig {
  interval: number;       // Intervalo de escaneo en ms
  columns: number;        // Columnas en la grilla
  soundEnabled: boolean;  // Sonido al seleccionar
  voiceFeedback: boolean; // Lectura en voz alta
}

// Tema visual
export type ThemeMode = 'dark' | 'light' | 'high_contrast';
export type FontSize = 'normal' | 'large' | 'extra_large';
