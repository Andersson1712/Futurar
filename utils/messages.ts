/**
 * Centralized es-AR UI copy (temporary i18n layer).
 * SPEC-018: critical shared strings live here and are read through `t()`.
 * Full i18n (namespaces, locales, panel extraction) is a follow-up spec.
 */

export const LOCALE = 'es-AR';

export const TRANSLATIONS = {
  'controls.title': 'Controles',
  'controls.toggle': 'Controles de accesibilidad',
  'controls.speed': 'Velocidad',
  'controls.speedSpoken': 'Velocidad de barrido',
  'controls.voice': 'Asistente de Voz',
  'controls.voiceOn': 'Activado',
  'controls.voiceOff': 'Desactivado',
  'controls.pause': 'Tomar un Descanso',
  'controls.pauseHint': 'Pausar todo',
  'controls.resume': 'Continuar',
  'controls.resumeHint': 'Reanudar el barrido',
  'controls.menu': 'Menú Principal',
  'controls.menuHint': 'Regresar al inicio',
  'controls.close': 'Cerrar',
  'controls.closeHint': 'Seguir en esta pantalla',

  'scan.keyboardHint': 'Presiona Espacio o Enter para seleccionar',
  'scan.gridLabel': 'Opciones',

  'wizard.menuTitle': '¿Qué quieres hacer hoy?',
  'wizard.noModules':
    'No hay módulos habilitados para este estudiante. Pedile al docente que active alguno.',
  'wizard.protagonistTitle': 'Elige tu Protagonista',
  'wizard.sceneryTitle': 'Elige el Escenario',
  'wizard.missionTitle': 'Elige la Misión',
  'wizard.styleTitle': 'Elige el Estilo Visual',
  'wizard.bookOptionsTitle': 'Dedicatoria',
  'wizard.dedicationQuestion': '¿Este cuento lleva dedicatoria?',
  'wizard.dedicationYes': 'Sí, lleva dedicatoria',
  'wizard.dedicationNo': 'No, sin dedicatoria',
  'wizard.dedicationContactsTitle': 'Elegí a quién dedicárselo',
  'wizard.dedicationContactsLoading': 'Cargando tus contactos...',
  'wizard.dedicationContactsEmpty':
    'No tenés contactos guardados. Pedile a tu docente que los agregue.',
  'wizard.dedicationContactsError':
    'No pudimos cargar tus contactos. Intentá de nuevo.',
  'wizard.dedicationRetry': 'Intentar de nuevo',
  'wizard.storySizeSmall': 'Pequeño',
  'wizard.storySizeMedium': 'Mediano',
  'wizard.storySizeLarge': 'Grande',
  'wizard.storySizePages': '{pages} páginas',
  'wizard.audienceChild': 'Infantil',
  'wizard.audienceTeen': 'Juvenil',
  'wizard.audienceAdult': 'Adultos',
  'wizard.generatingTitle': 'Creando tu historia...',
  'wizard.backToMenu': 'Volver al Menú',
  'wizard.back': 'Atrás',
  'wizard.createStory': 'Crear Cuento',
  'wizard.library': 'Mi Biblioteca',
  'wizard.design': 'Diseñar',
  'wizard.retry': 'Intentar de nuevo',
  'wizard.moreOptions': 'Más opciones',
  'wizard.pageIndicator': 'Página {current} de {total}',
  'wizard.designOccasionTitle': 'Elegí el motivo',
  'wizard.designMessageTitle': 'Escribí tu mensaje',
  'wizard.designMessageLabel': 'Mensaje del diseño',
  'wizard.designMessagePlaceholder': 'Ej.: Fiesta de cumple el sábado a las 17',
  'wizard.designMessageHint': 'Hasta 140 caracteres',
  'wizard.designMessageCount': '{current} de {total} caracteres',
  'wizard.designMessageNext': 'Elegir estilo',
  'wizard.designStyleTitle': 'Elegí el estilo del diseño',
  'wizard.generatingDesignTitle': 'Creando tu diseño...',
  'wizard.designReady': 'Tu diseño {title} está listo',
  'wizard.designPreview': 'Motivo: {occasion} • Estilo: {style}',
  'wizard.designOccasionEvent': 'Evento',
  'wizard.designOccasionBirthday': 'Cumpleaños',
  'wizard.designOccasionAnnouncement': 'Anuncio',
  'wizard.designOccasionInvitation': 'Invitación',
  'wizard.designOccasionOther': 'Otro motivo',

  'wizard.presentation': 'Presentar',
  'wizard.presentationTopicTitle': 'Elegí el tema',
  'wizard.presentationTopicLabel': 'Tema de la presentación',
  'wizard.presentationTopicPlaceholder': 'Ej.: Los dinosaurios',
  'wizard.presentationTopicHint': 'Hasta 120 caracteres',
  'wizard.presentationTopicCount': '{current} de {total} caracteres',
  'wizard.presentationTopicNext': 'Elegir cantidad',
  'wizard.presentationSlideCountTitle': '¿Cuántas diapositivas?',
  'wizard.presentationSlideCount5': '5 diapositivas',
  'wizard.presentationSlideCount8': '8 diapositivas',
  'wizard.presentationSlideCount10': '10 diapositivas',
  'wizard.presentationStyleTitle': 'Elegí el estilo de la presentación',
  'wizard.generatingPresentationTitle': 'Creando tu presentación...',
  'wizard.presentationReady': 'Tu presentación {title} está lista',
  'wizard.presentationPreview': 'Tema: {topic} • {slideCount} diapositivas • Estilo: {style}',

  'wizard.communication': 'Comunicar',
  'wizard.communicationKindTitle': 'Elegí el tipo de tablero',
  'wizard.communicationKindFeelings': 'Cómo me siento',
  'wizard.communicationKindHelp': 'Pedir ayuda',
  'wizard.communicationKindCustom': 'Personalizado',
  'wizard.communicationTopicTitle': 'Elegí el tema',
  'wizard.communicationTopicLabel': 'Tema del tablero',
  'wizard.communicationTopicPlaceholder': 'Ej.: Cómo me siento hoy',
  'wizard.communicationTopicHint': 'Hasta 120 caracteres',
  'wizard.communicationTopicCount': '{current} de {total} caracteres',
  'wizard.communicationTopicNext': 'Elegir cantidad',
  'wizard.communicationCellCountTitle': '¿Cuántas celdas?',
  'wizard.communicationCellCount4': '4 celdas',
  'wizard.communicationCellCount6': '6 celdas',
  'wizard.communicationCellCount8': '8 celdas',
  'wizard.communicationStyleTitle': 'Elegí el estilo del tablero',
  'wizard.generatingCommunicationTitle': 'Creando tu tablero...',
  'wizard.communicationReady': 'Tu tablero {title} está listo',
  'wizard.communicationPreview': 'Tipo: {kind} • Tema: {topic} • {cellCount} celdas • Estilo: {style}',

  'library.loading': 'Cargando tu biblioteca...',
  'library.emptyTitle': 'Tu biblioteca está vacía',
  'library.emptyHint': '¡Crea tu primer cuento y aparecerá aquí!',
  'library.createFirst': 'Crear mi primer cuento',
  'library.backToMenu': 'Volver al Menú',
  'library.openStory': 'Abriendo tu cuento...',
  'library.openDesign': 'Abriendo tu diseño...',
  'library.designDescription': 'Diseño guardado',
  'library.openPresentation': 'Abriendo tu presentación...',
  'library.presentationDescription': 'Presentación guardada',
  'library.openCommunication': 'Abriendo tu tablero...',
  'library.communicationDescription': 'Tablero guardado',

  'reader.read': 'Leer cuento en voz alta',
  'reader.exit': 'Salir',
  'reader.pauseReading': 'Pausar lectura',
  'reader.resumeReading': 'Reanudar lectura',
  'reader.pausedStatus': 'Lectura en pausa',
  'reader.pausedHint':
    'Lectura en pausa. El asistente de voz sigue en silencio.',
  'reader.assistantSilenced':
    'Asistente de voz en silencio: la voz del cuento tiene el turno.',
  'reader.openBookDescription': 'Abrir el libro y pasar a la primera página',
  'reader.readBook': 'Leer Cuento',
  'reader.downloadPdf': 'Descargar PDF',
  'reader.backToLibrary': 'Volver a la Biblioteca',
  'reader.goMenu': 'Volver al Menú Principal',
  'reader.detailHint': 'Elegí una opción con el barrido o tocándola',
  'reader.pdfChoiceTitle': 'Descargar PDF',
  'reader.pdfChoiceQuestion': '¿Este cuento lleva dedicatoria?',
  'reader.pdfDedicatedOption': 'Con dedicatoria',
  'reader.pdfNoDedicationOption': 'Sin dedicatoria',
  'reader.openBook': 'Abrir libro',
  'reader.tapToOpen': 'Tocá para abrir el libro',
  'reader.openBookHint': 'Elegí "Abrir libro" para comenzar',
  'reader.prevPage': 'Página anterior',
  'reader.nextPage': 'Página siguiente',
  'reader.pageIndicator': 'Página {current} de {total}',
  'reader.narrationError':
    'No pudimos reproducir la narración. Leemos el cuento con la voz del dispositivo.',
  'reader.save': 'Guardar',
  'reader.pdf': 'PDF',
  'reader.epub': 'EPUB',
  'reader.epubDownload': 'Descargar EPUB',
  'reader.epubGenerating': 'Generando tu EPUB, por favor esperá un momento.',
  'reader.epubReady': 'Tu EPUB está listo y se descargó.',
  'reader.epubFailed': 'No pudimos generar el EPUB.',
  'reader.designPdfGenerating': 'Generando el PDF de tu diseño...',
  'reader.designPdfReady': 'Tu PDF está listo y se descargó.',
  'reader.designPdfFailed': 'No pudimos generar el PDF del diseño.',
  'reader.other': 'Otro',
  'reader.home': 'Volver al inicio',

  'login.title': 'Iniciar sesión',
  'login.signIn': 'Iniciar Sesión',
  'login.signUp': 'Crear Cuenta',
  'login.email': 'Correo electrónico',
  'login.password': 'Contraseña',

  'credentials.title': 'Claves de IA',
  'credentials.tab': 'Clave IA',
  'credentials.hint':
    'Se guardan cifradas en el servidor y nunca se muestran completas.',
  'credentials.loading': 'Cargando credenciales...',
  'credentials.status': 'Estado',
  'credentials.active': 'Activa',
  'credentials.hintLabel': 'Terminación',
  'credentials.updated': 'Actualizada',
  'credentials.none': 'Sin clave configurada',
  'credentials.gemini': 'Gemini',
  'credentials.openrouter': 'OpenRouter',
  'credentials.geminiHint':
    'Se usa para texto, imágenes y lectura en voz alta con Gemini.',
  'credentials.openrouterHint':
    'Se usa para texto e imágenes cuando elegís OpenRouter.',
  'credentials.geminiPlaceholder': 'Pegá la API key de Gemini',
  'credentials.openrouterPlaceholder': 'Pegá la API key de OpenRouter',
  'credentials.geminiInputLabel': 'Clave de API de Gemini',
  'credentials.openrouterInputLabel': 'Clave de API de OpenRouter',
  'credentials.geminiSave': 'Guardar clave de Gemini',
  'credentials.openrouterSave': 'Guardar clave de OpenRouter',
  'credentials.geminiRotate': 'Rotar clave de Gemini',
  'credentials.openrouterRotate': 'Rotar clave de OpenRouter',
  'credentials.geminiRevoke': 'Revocar clave de Gemini',
  'credentials.openrouterRevoke': 'Revocar clave de OpenRouter',
  'credentials.geminiSaved': 'Clave de Gemini guardada y activa',
  'credentials.openrouterSaved': 'Clave de OpenRouter guardada y activa',
  'credentials.geminiRevoked': 'Clave de Gemini revocada',
  'credentials.openrouterRevoked': 'Clave de OpenRouter revocada',
  'credentials.signInRequired': 'Iniciá sesión para gestionar las claves',
  'credentials.disabled':
    'La gestión de claves está deshabilitada en el servidor',

  'models.title': 'Modelos de IA',
  'models.tab': 'Modelos IA',
  'models.hint':
    'Elegí el proveedor y el modelo de texto, imagen y voz que usan tus creaciones.',
  'models.loading': 'Cargando modelos...',
  'models.textLabel': 'Modelo de texto',
  'models.imageLabel': 'Modelo de imagen',
  'models.providerLabel': 'Proveedor de {modality}',
  'models.textModality': 'texto',
  'models.imageModality': 'imagen',
  'models.providerGemini': 'Gemini',
  'models.providerOpenrouter': 'OpenRouter',
  'models.ttsModelLabel': 'Modelo de voz',
  'models.ttsVoiceLabel': 'Voz',
  'models.ttsLanguageLabel': 'Idioma',
  'models.save': 'Guardar modelos',
  'models.restoreDefaults': 'Restaurar predeterminados',
  'models.saved': 'Modelos guardados',
  'models.error': 'Hubo un problema con los modelos. Intentá de nuevo.',
  'models.invalidModel':
    'Uno de los modelos elegidos ya no está disponible. Elegí otro del catálogo.',
  'models.invalidProvider': 'El proveedor elegido no está disponible.',
  'models.providerDisabled': 'OpenRouter está deshabilitado en el servidor.',
  'models.catalogUnavailable':
    'No pudimos leer la lista de modelos de Gemini. Intentá de nuevo.',
  'models.signInRequired': 'Iniciá sesión para elegir los modelos',
  'models.retry': 'Reintentar',
  'models.geminiListFailed':
    'No pudimos obtener los modelos disponibles de Gemini.',
  'models.availability.missingKey': 'Falta la clave',
  'models.availability.unreadableKey': 'No se pudo leer la clave',
  'models.availability.flagDisabled': 'Deshabilitado en el servidor',
  'models.availability.listFailed': 'No se pudo obtener la lista de modelos',

  'editor.birthdate': 'Fecha de nacimiento (opcional)',
  'editor.modules': 'Módulos habilitados',
  'editor.moduleCreate': 'Crear cuentos',
  'editor.moduleLibrary': 'Biblioteca',
  'editor.moduleDesign': 'Diseñar',
  'editor.modulePresentation': 'Presentaciones',
  'editor.moduleCommunication': 'Comunicación',
  'editor.bookComplexity': 'Complejidad del cuento',
  'editor.bookShort': 'Corto',
  'editor.bookMedium': 'Mediano',
  'editor.bookLong': 'Largo',
  'editor.bookAudience': 'Audiencia',
  'editor.bookReadingSpeed': 'Velocidad de lectura del cuento',
  'editor.readingSpeedSlow': 'Lenta',
  'editor.readingSpeedNormal': 'Normal',
  'editor.readingSpeedFast': 'Rápida',
  'editor.audienceChild': 'Infantil',
  'editor.audienceTeen': 'Juvenil',
  'editor.audienceAdult': 'Adultos',

  'wizard.myProtagonist': 'Mi protagonista',

  'protagonist.tab': 'Foto del protagonista',
  'protagonist.title': 'Protagonista',
  'protagonist.description':
    'Subí una foto del estudiante para crear su hoja de personaje y usarla en sus cuentos.',
  'protagonist.loading': 'Cargando la foto del protagonista...',
  'protagonist.consentLabel':
    'Confirmo que soy madre, padre o tutor legal del estudiante y autorizo el uso de esta foto para crear su personaje del cuento. La foto original se guarda solo por 24 horas.',
  'protagonist.consentRequired':
    'Marcá la autorización del tutor para poder subir la foto.',
  'protagonist.fileLabel': 'Foto del estudiante (JPG o PNG)',
  'protagonist.fileHint':
    'La foto se borra automáticamente después de 24 horas o al generar la hoja de personaje.',
  'protagonist.fileSelected': 'Archivo elegido: {name}',
  'protagonist.upload': 'Subir foto',
  'protagonist.uploading': 'Subiendo foto...',
  'protagonist.uploadProgress': 'Progreso de subida de la foto',
  'protagonist.uploadSuccess':
    'Foto subida. Revisá los rasgos y generá la hoja de personaje.',
  'protagonist.previewAlt': 'Vista previa de la foto del estudiante',
  'protagonist.retentionNotice': 'La foto original se borra el {dateTime}.',
  'protagonist.traitsTitle': 'Rasgos del personaje',
  'protagonist.traitsOptionalHint':
    'La IA completa estos rasgos al analizar la foto. Podés ajustarlos si algo no coincide y volver a generar la hoja.',
  'protagonist.sheetPreviewAlt': 'Hoja de personaje generada',
  'protagonist.hairColor': 'Color de pelo',
  'protagonist.hairStyle': 'Peinado',
  'protagonist.skinTone': 'Tono de piel',
  'protagonist.eyeColor': 'Color de ojos',
  'protagonist.glasses': 'Anteojos (detalles)',
  'protagonist.freckles': 'Pecas (detalles)',
  'protagonist.assistiveDevices': 'Dispositivos de apoyo',
  'protagonist.deviceWheelchair': 'Silla de ruedas',
  'protagonist.deviceWalker': 'Andador',
  'protagonist.deviceEyeglasses': 'Anteojos',
  'protagonist.deviceHearingAid': 'Audífono',
  'protagonist.deviceOther': 'Otro',
  'protagonist.clothingHints': 'Ropa habitual',
  'protagonist.distinguishingFeatures': 'Rasgos distintivos',
  'protagonist.maxLengthHint': 'Hasta 80 caracteres',
  'protagonist.saveTraits': 'Guardar rasgos',
  'protagonist.traitsSaved': 'Rasgos guardados.',
  'protagonist.generateSheet': 'Analizar con IA y generar hoja de personaje',
  'protagonist.generatingSheet': 'Generando hoja de personaje...',
  'protagonist.analyzingSheet':
    'Analizando la foto con IA y generando la hoja de personaje...',
  'protagonist.sheetReady':
    'Hoja de personaje lista. La foto original ya se eliminó.',
  'protagonist.delete': 'Borrar foto ahora',
  'protagonist.deleteTitle': 'Borrar foto del protagonista',
  'protagonist.deleteQuestion':
    '¿Borrar la foto ahora? Esta acción no se puede deshacer.',
  'protagonist.deleteConfirm': 'Sí, borrar la foto',
  'protagonist.cancel': 'Cancelar',
  'protagonist.deleting': 'Borrando foto...',
  'protagonist.deleted': 'Foto borrada.',
  'protagonist.featureDisabled':
    'La función de protagonista con foto está deshabilitada por el servidor.',
  'protagonist.errorExpired':
    'La foto del protagonista ya venció. Subí una nueva foto.',
  'protagonist.errorNotFound':
    'No encontramos la foto del protagonista.',
  'protagonist.errorValidation':
    'Revisá los datos de la foto y los rasgos e intentá de nuevo.',
  'protagonist.errorNetwork':
    'No pudimos conectar con el servidor. Revisá la conexión e intentá de nuevo.',
  'protagonist.errorGeneric':
    'No pudimos completar la operación. Intentá de nuevo.',

  'editor.contacts': 'Contactos',
  'editor.catalogHint':
    'Las opciones se comparten entre perfiles. Habilitá las que use este estudiante; el icono se genera automáticamente según el nombre.',
  'editor.catalogEmpty': 'Todavía no hay opciones en el catálogo.',
  'editor.enable': 'habilitar',
  'editor.disable': 'deshabilitar',
  'editor.limitOption': 'Límite de elementos habilitados alcanzado.',
  'editor.limitPage': 'Límite de elementos por página alcanzado.',
  'editor.limitExceeded': 'Se superó un límite. Deshabilitá algunos elementos.',
  'editor.quotaMaxEnabled': 'Máx. habilitados',
  'editor.quotaMaxPerPage': 'Máx. por página',
  'editor.quotaSave': 'Guardar cupo',
  'editor.quotaError': 'No pudimos guardar el cupo',
  'editor.contactName': 'Nombre',
  'editor.contactRelationship': 'Relación',
  'editor.contactReason': 'Motivo de dedicatoria (opcional)',
  'editor.contactAdd': 'Agregar contacto',
  'editor.contactDelete': 'Eliminar contacto',
  'editor.contactsEmpty': 'Todavía no hay contactos',
  'editor.contactSaved': 'Contacto guardado',
  'editor.contactError': 'No pudimos guardar el contacto',
  'editor.contactRemoveError': 'No pudimos eliminar el contacto',

  'reader.dedication': 'Dedicatoria',
  'reader.dedicationTitle': 'Dedicatoria del cuento',
  'reader.dedicationHint': 'Elegí un contacto o escribí un nombre',
  'reader.dedicationName': 'Nombre',
  'reader.dedicationReason': 'Motivo (opcional)',
  'reader.dedicationPosition': 'Ubicación',
  'reader.dedicationStart': 'Al comienzo',
  'reader.dedicationEnd': 'Al final',
  'reader.dedicationSave': 'Guardar dedicatoria',
  'reader.dedicationClear': 'Quitar dedicatoria',
  'reader.dedicationClose': 'Cerrar',
  'reader.dedicationSaved': 'Dedicatoria guardada',
  'reader.dedicationRemoved': 'Dedicatoria quitada',
  'reader.dedicationError': 'No pudimos guardar la dedicatoria',
  'reader.dedicationPrivacy': 'Esta dedicatoria se guarda con el libro.',
  'reader.favorite': 'Favorito',
  'reader.favoriteAdd': 'Marcar como favorito',
  'reader.favoriteRemove': 'Quitar de favoritos',
  'reader.favoriteSaved': 'Favorito actualizado',
  'reader.favoriteError': 'No pudimos actualizar el favorito',
  'reader.bookSizeLabel': 'Tamaño: {size}',
  'reader.bookAudienceLabel': 'Audiencia: {audience}',
  'reader.customStructureLabel': 'Estructura: {structure}',

  'library.favorites': 'Favoritos',
  'library.all': 'Todos',

  'config.customStructurePrivacy': 'Lo que escribas acá viaja al generador de IA con tu pedido. Evitá nombres reales, escuelas, direcciones u otros datos personales.',
} as const;

export type MessageKey = keyof typeof TRANSLATIONS;

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const value = TRANSLATIONS[key];

  if (!value) {
    throw new Error(`Missing translation for key: ${key}`);
  }

  if (!params) return value;

  return Object.entries(params).reduce<string>(
    (text, [name, param]) => text.replaceAll(`{${name}}`, String(param)),
    value,
  );
}

const ERROR_MESSAGES: Record<string, string> = {
  INVALID_REQUEST:
    'Algo de lo que elegiste no está permitido. Probá con otras opciones.',
  INVALID_OUTPUT:
    'La historia no se generó correctamente. Podés intentarlo otra vez.',
  CONTENT_BLOCKED:
    'La historia generada no es apropiada para esta audiencia. Probá con otras opciones.',
  RATE_LIMITED: 'Hay mucha demanda ahora. Esperá un momento y volvé a intentar.',
  PROVIDER_UNAVAILABLE:
    'El servicio de creación no está disponible en este momento. Intentá más tarde.',
  TIMEOUT: 'La creación tardó demasiado. Podés intentarlo de nuevo.',
  UNAUTHORIZED: 'Tu sesión expiró. Volvé a iniciar sesión.',
  FORBIDDEN: 'No tenés permiso para hacer esto.',
  NOT_FOUND: 'No encontramos lo que buscabas.',
  AI_ENDPOINTS_DISABLED:
    'La creación con IA está deshabilitada por ahora. Probá más tarde.',
  IDEMPOTENCY_KEY_REQUIRED:
    'Hubo un problema al enviar la solicitud. Probá de nuevo.',
  IDEMPOTENCY_KEY_REUSED:
    'La solicitud ya se había enviado. Esperá a que termine la creación.',
  NOT_IMPLEMENTED: 'Esta función estará disponible pronto.',
  VALIDATION_FAILED: 'Revisá los datos ingresados y volvé a intentar.',
  INTERNAL: 'Ocurrió un error inesperado. Podés intentarlo otra vez.',
  UNKNOWN: 'Ocurrió un error inesperado. Podés intentarlo otra vez.',
};

export const MESSAGES = {
  errors: {
    aiUnavailable:
      'La creación de cuentos con IA estará disponible nuevamente muy pronto. Mientras tanto puedes leer, escuchar y dedicar tus cuentos guardados.',
    generic: 'No pudimos crear tu cuento. Podés intentarlo otra vez.',
    network:
      'No pudimos conectar con el servidor. Revisá la conexión e intentá de nuevo.',
    libraryUnavailable:
      'No pudimos cargar tus cuentos nuevos. Podés seguir leyendo los guardados.',
  },
  generation: {
    unavailable: 'Generación con IA temporalmente deshabilitada',
    queued: 'Preparando la magia...',
    processing: 'La IA está escribiendo tu aventura única',
    completed: '¡Tu cuento está listo!',
    failed: 'No pudimos terminar el cuento',
  },
  designGeneration: {
    queued: 'Preparando los colores...',
    processing: 'La IA está creando tu diseño único',
    completed: '¡Tu diseño está listo!',
    failed: 'No pudimos terminar el diseño',
  },
  presentationGeneration: {
    queued: 'Preparando las diapositivas...',
    processing: 'La IA está creando tu presentación única',
    completed: '¡Tu presentación está lista!',
    failed: 'No pudimos terminar la presentación',
  },
  communicationGeneration: {
    queued: 'Preparando las celdas...',
    processing: 'La IA está creando tu tablero único',
    completed: '¡Tu tablero está listo!',
    failed: 'No pudimos terminar el tablero',
  },
} as const;

const PROTAGONIST_ERROR_KEYS: Record<string, MessageKey> = {
  PROTAGONIST_FEATURE_DISABLED: 'protagonist.featureDisabled',
  PROTAGONIST_PHOTO_EXPIRED: 'protagonist.errorExpired',
  PROTAGONIST_PHOTO_NOT_FOUND: 'protagonist.errorNotFound',
  VALIDATION_ERROR: 'protagonist.errorValidation',
};

export function messageForErrorCode(code?: string): string {
  if (code && PROTAGONIST_ERROR_KEYS[code]) {
    return t(PROTAGONIST_ERROR_KEYS[code]);
  }

  if (code && ERROR_MESSAGES[code]) {
    return ERROR_MESSAGES[code];
  }

  return MESSAGES.errors.generic;
}
