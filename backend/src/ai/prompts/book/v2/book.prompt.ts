import type {
  Audience,
  StorySize,
} from '../../../domain/book-generation.types';

export interface BookDedicationParams {
  to: string;
  reason?: string;
  position: 'start' | 'end';
}

export interface BookPromptParams {
  protagonist: string;
  scenery: string;
  mission: string;
  style: string;
  storySize: StorySize;
  customStructure?: string;
  dedication?: BookDedicationParams;
  audience: Audience;
  language: string;
  imagesEnabled?: boolean;
}

export interface BookPageSpec {
  pages: number;
  minWords: number;
  maxWords: number;
}

export const BOOK_PAGE_SPECS: Record<StorySize, BookPageSpec> = {
  small: { pages: 5, minWords: 60, maxWords: 90 },
  medium: { pages: 10, minWords: 70, maxWords: 110 },
  large: { pages: 15, minWords: 80, maxWords: 130 },
};

const AUDIENCE_GUIDANCE: Record<Audience, string> = {
  child:
    'Audiencia: niñas y niños de 5 a 8 años. Vocabulario simple y cálido, frases cortas para leer en voz alta, ritmo musical y luminoso; sin violencia, miedo intenso ni temas adultos.',
  teen: 'Audiencia: adolescentes de 9 a 14 años. Vocabulario más rico, aventura y emociones con matices; sin contenido sexual explícito ni violencia gráfica.',
  adult:
    'Audiencia: personas adultas. Tono literario y reflexivo; sin contenido sexual explícito ni violencia gráfica innecesaria.',
};

export function buildBookSystemInstruction(params: BookPromptParams): string {
  return [
    'Sos un autor galardonado de cuentos infantiles y juveniles y un director de arte de libros álbum.',
    `Escribís en ${params.language}, en texto plano (sin markdown).`,
    'Nunca incluyas contenido sexual, violento o discriminatorio.',
    AUDIENCE_GUIDANCE[params.audience],
    'Cada página es una escena ilustrada de un libro álbum: cuidás el arco narrativo, la voz para leer en voz alta, la coherencia del personaje y la continuidad visual entre ilustraciones.',
    'Respondés únicamente con JSON válido que cumpla el formato solicitado.',
  ].join(' ');
}

export function buildBookPrompt(params: BookPromptParams): string {
  const spec = BOOK_PAGE_SPECS[params.storySize];
  const lines: string[] = [
    'Escribí un cuento completo con esta sinopsis:',
    `- Protagonista: ${params.protagonist}`,
    `- Escenario: ${params.scenery}`,
    `- Misión u objetivo: ${params.mission}`,
    `- Estilo visual: ${params.style}`,
    '',
    'Requisitos obligatorios de escritura:',
    `1. Exactamente ${spec.pages} páginas.`,
    `2. Cada página debe tener entre ${spec.minWords} y ${spec.maxWords} palabras, en 2 o 3 párrafos breves.`,
    `3. El contenido de las páginas debe incluir explícitamente al protagonista ("${params.protagonist}"), el escenario ("${params.scenery}") y la misión ("${params.mission}"), y construir un arco completo a lo largo de las páginas: presentación del protagonista y su mundo, llamado a la aventura, intentos y obstáculos con humor o ternura, momento culminante y resolución que complete la misión con una moraleja positiva.`,
    '4. Mantené una biblia de personaje y escenario constante: rasgos distintivos del protagonista (color, tamaño, accesorio o gesto), detalles del escenario y nombres propios siempre iguales en todas las páginas.',
    '5. Escribí pensando en leer en voz alta: frases cortas, diálogos naturales, onomatopeyas, repeticiones rítmicas y descripciones sensoriales (colores, sonidos, olores, texturas). Usá preguntas o pequeños ganchos al final de algunas páginas para invitar a pasar la hoja.',
    '6. La misión debe completarse con éxito y el final debe dejar una lección amable y comprensible para la audiencia.',
    '7. Sin markdown ni etiquetas: solo texto plano dentro de cada campo.',
    '8. Para cada página, un "imagePrompt" OBLIGATORIO en inglés (máximo 500 caracteres) que describa la ilustración completa de esa escena:',
    '   - Empezá siempre con la misma frase de dirección de arte derivada del estilo visual elegido (por ejemplo, "Warm watercolor children\'s picture book illustration in the style of ...").',
    '   - Incluí la descripción visual constante del protagonista y el escenario de fondo detallado (arquitectura, vegetación, cielo, objetos, colores).',
    '   - Indicá composición, plano, iluminación y emoción de la escena, distinta en cada página pero coherente con el estilo.',
    '   - Sin texto, letras, marcas de agua ni bordes; seguro y amable para niñas y niños.',
  ];

  if (params.imagesEnabled) {
    lines.push(
      `9. En cada imagePrompt incluí explícitamente el estilo visual elegido ("${params.style}") dentro de la frase de dirección de arte, además de la escena de la página.`,
    );
  }

  if (params.customStructure?.trim()) {
    lines.push(
      '',
      'Estructura adicional solicitada:',
      params.customStructure,
    );
  }

  if (params.dedication) {
    const when =
      params.dedication.position === 'start' ? 'al comienzo' : 'al final';
    const reason = params.dedication.reason?.trim();
    const because = reason ? ` porque "${reason}"` : '';

    lines.push(
      '',
      `Incluí una dedicatoria breve (máximo 200 caracteres) que se ubicará ${when} del libro, dedicada a "${params.dedication.to}"${because}. Devolvela en el campo "dedication".`,
    );
  }

  lines.push(
    '',
    'Formato de respuesta (JSON, sin texto adicional):',
    '{"title": "...", "dedication": "...", "pages": [{"pageNumber": 1, "content": "...", "imagePrompt": "..."}]}',
  );

  return lines.join('\n');
}
