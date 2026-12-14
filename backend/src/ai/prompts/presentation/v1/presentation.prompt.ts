import type {
  PresentationAudience,
  PresentationPurpose,
} from '../../../domain/presentation-generation.types';

export interface PresentationPromptParams {
  purpose: PresentationPurpose;
  topic: string;
  audience: PresentationAudience;
  slideCount: number;
  style: string;
  language: string;
}

const PURPOSE_GUIDANCE: Record<PresentationPurpose, string> = {
  school:
    'Uso escolar: una presentación para exponer en clase, con ideas ordenadas y fáciles de leer en voz alta.',
  birthday:
    'Uso de cumpleaños: una presentación festiva para compartir con familiares y amigos.',
  project:
    'Uso de proyecto: una presentación para contar un proyecto propio paso a paso.',
  other: 'Uso general: una presentación breve y clara sobre el tema pedido.',
};

const AUDIENCE_GUIDANCE: Record<PresentationAudience, string> = {
  child:
    'Audiencia: niñas y niños de 5 a 8 años. Vocabulario simple, frases cortas, una idea por viñeta; sin violencia, miedo intenso ni temas adultos.',
  teen: 'Audiencia: adolescentes de 9 a 14 años. Vocabulario más rico, ideas concretas; sin contenido sexual explícito ni violencia gráfica.',
  adult:
    'Audiencia: personas adultas. Tono claro y formal; sin contenido sexual explícito ni violencia gráfica innecesaria.',
};

export function buildPresentationSystemInstruction(
  params: PresentationPromptParams,
): string {
  return [
    'Sos una persona experta en armar presentaciones accesibles y fáciles de leer.',
    `Escribís en ${params.language}, en texto plano (sin markdown, sin HTML, sin emojis).`,
    'Nunca incluyas contenido sexual, violento o discriminatorio.',
    AUDIENCE_GUIDANCE[params.audience],
    'Respondés únicamente con JSON válido que cumpla el formato solicitado.',
  ].join(' ');
}

export function buildPresentationPrompt(
  params: PresentationPromptParams,
): string {
  return [
    'Armá una presentación de diapositivas con este encargo:',
    `- Motivo: ${params.purpose}`,
    PURPOSE_GUIDANCE[params.purpose],
    `- Tema: ${params.topic}`,
    `- Estilo: ${params.style}`,
    '',
    'Requisitos obligatorios:',
    `1. La presentación tiene exactamente ${params.slideCount} diapositivas.`,
    '2. La diapositiva 1 es la portada: título y entre 1 y 3 viñetas.',
    '3. El título general tiene como máximo 80 caracteres.',
    '4. Cada diapositiva lleva un título de máximo 60 caracteres y entre 1 y 5 viñetas.',
    '5. Cada viñeta tiene como máximo 120 caracteres.',
    '6. "slideNumber" empieza en 1 y es consecutivo, sin repetir ni saltear números.',
    '7. Sin markdown ni etiquetas: solo texto plano dentro de cada campo.',
    '',
    'Formato de respuesta (JSON, sin texto adicional):',
    '{"title": "...", "slides": [{"slideNumber": 1, "title": "...", "bullets": ["..."]}]}',
  ].join('\n');
}
