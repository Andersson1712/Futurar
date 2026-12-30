import {
  ApiError,
  NetworkError,
  apiFetch,
  getAccessToken,
  getApiUrl,
} from './backendApi';
import { supabase } from './supabase';
import { t } from '../utils/messages';

export const PROTAGONIST_CONSENT_VERSION = 'v1';
export const PROTAGONIST_TRAITS_MAX_LENGTH = 80;
export const PROTAGONIST_ASSISTIVE_DEVICES_MAX = 6;

export type AssistiveDevice =
  | 'wheelchair'
  | 'walker'
  | 'eyeglasses'
  | 'hearingAid'
  | 'other';

export const ASSISTIVE_DEVICES: readonly AssistiveDevice[] = [
  'wheelchair',
  'walker',
  'eyeglasses',
  'hearingAid',
  'other',
];

export interface ProtagonistTraitsDto {
  hairColor: string;
  hairStyle: string;
  skinTone: string;
  eyeColor: string;
  glasses: string;
  freckles: string;
  assistiveDevices: AssistiveDevice[];
  clothingHints: string;
  distinguishingFeatures: string;
}

export interface ProtagonistPhotoUploadInput {
  profileId: string;
  photo: File;
  consentAccepted: boolean;
  consentVersion?: string;
}

export interface ProtagonistPhotoUploadResponse {
  photoId: string;
  expiresAt: string;
  mimeType: string;
  sizeBytes: number;
}

export interface ProtagonistPhotoPayload {
  id: string;
  photoId: string;
  profileId?: string;
  status?: string;
  expiresAt: string;
  mimeType?: string;
  sizeBytes?: number;
  traits?: ProtagonistTraitsDto | null;
  sheetPath?: string | null;
  photoPreviewUrl?: string | null;
  sheetPreviewUrl?: string | null;
  previewUrl?: string | null;
  deletedAt?: string | null;
}

export interface CharacterSheetResponse {
  sheetPath: string;
  traits: ProtagonistTraitsDto;
  source: string;
}

export const EMPTY_PROTAGONIST_TRAITS: ProtagonistTraitsDto = {
  hairColor: '',
  hairStyle: '',
  skinTone: '',
  eyeColor: '',
  glasses: '',
  freckles: '',
  assistiveDevices: [],
  clothingHints: '',
  distinguishingFeatures: '',
};

const READY_SHEET_STATUSES = new Set([
  'ready',
  'sheet_ready',
  'sheet-created',
  'sheet_created',
  'completed',
  'generated',
]);

export function protagonistPhotoId(
  photo: Pick<ProtagonistPhotoPayload, 'id' | 'photoId'> | null | undefined,
): string {
  if (!photo) return '';
  return photo.photoId || photo.id || '';
}

export function hasReadySheet(
  photo: ProtagonistPhotoPayload | null | undefined,
): boolean {
  if (!photo) return false;
  if (typeof photo.sheetPath === 'string' && photo.sheetPath.trim().length > 0) {
    return true;
  }
  return Boolean(
    photo.status && READY_SHEET_STATUSES.has(photo.status.toLowerCase()),
  );
}

function normalizePhoto(raw: ProtagonistPhotoPayload): ProtagonistPhotoPayload {
  const id = raw.photoId || raw.id || '';
  return { ...raw, id, photoId: id };
}

export async function uploadProtagonistPhoto(
  input: ProtagonistPhotoUploadInput,
): Promise<ProtagonistPhotoUploadResponse> {
  const form = new FormData();
  form.append('photo', input.photo, input.photo.name);
  form.append('profileId', input.profileId);
  form.append(
    'consentVersion',
    input.consentVersion ?? PROTAGONIST_CONSENT_VERSION,
  );
  form.append('consentAccepted', String(input.consentAccepted));

  const response = await sendMultipart('/api/v1/protagonist-photos', form);
  return parseResponse<ProtagonistPhotoUploadResponse>(response);
}

export async function getProtagonistPhoto(
  photoId: string,
): Promise<ProtagonistPhotoPayload> {
  const photo = await apiFetch<ProtagonistPhotoPayload>(
    `/api/v1/protagonist-photos/${encodeURIComponent(photoId)}`,
  );
  return normalizePhoto(photo);
}

export async function listProfileProtagonistPhotos(
  profileId: string,
): Promise<ProtagonistPhotoPayload[]> {
  const data = await apiFetch<
    | ProtagonistPhotoPayload[]
    | {
        photos?: ProtagonistPhotoPayload[];
        items?: ProtagonistPhotoPayload[];
      }
  >(
    `/api/v1/protagonist-photos?profileId=${encodeURIComponent(profileId)}`,
  );

  if (Array.isArray(data)) {
    return data.map(normalizePhoto);
  }

  const list = data?.photos ?? data?.items ?? [];
  return list.map(normalizePhoto);
}

/**
 * Latest usable photo for a profile: a ready character sheet wins over a
 * pending original photo. The backend remains the data owner; failures are
 * handled by callers without breaking the text-only flow.
 */
export async function getCurrentProfileProtagonistPhoto(
  profileId: string,
): Promise<ProtagonistPhotoPayload | null> {
  const photos = (await listProfileProtagonistPhotos(profileId)).filter(
    (photo) => !photo.deletedAt,
  );

  if (photos.length === 0) return null;

  const withSheet = photos.find((photo) => hasReadySheet(photo));
  if (withSheet) return withSheet;

  const sorted = [...photos].sort((a, b) =>
    b.expiresAt.localeCompare(a.expiresAt),
  );
  return sorted[0] ?? null;
}

export async function updateProtagonistTraits(
  photoId: string,
  traits: ProtagonistTraitsDto,
): Promise<ProtagonistPhotoPayload> {
  const photo = await apiFetch<ProtagonistPhotoPayload>(
    `/api/v1/protagonist-photos/${encodeURIComponent(photoId)}/traits`,
    { method: 'PUT', body: JSON.stringify(traits) },
  );
  return normalizePhoto(photo);
}

export async function generateCharacterSheet(
  photoId: string,
): Promise<CharacterSheetResponse> {
  return apiFetch<CharacterSheetResponse>(
    `/api/v1/protagonist-photos/${encodeURIComponent(photoId)}/character-sheet`,
    { method: 'POST' },
  );
}

export async function deleteProtagonistPhoto(photoId: string): Promise<void> {
  return apiFetch<void>(
    `/api/v1/protagonist-photos/${encodeURIComponent(photoId)}`,
    { method: 'DELETE' },
  );
}

export function protagonistErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'PROTAGONIST_FEATURE_DISABLED':
        return t('protagonist.featureDisabled');
      case 'PROTAGONIST_PHOTO_EXPIRED':
        return t('protagonist.errorExpired');
      case 'PROTAGONIST_PHOTO_NOT_FOUND':
        return t('protagonist.errorNotFound');
      case 'VALIDATION_ERROR':
      case 'VALIDATION_FAILED':
        return t('protagonist.errorValidation');
      default:
        return t('protagonist.errorGeneric');
    }
  }

  if (error instanceof NetworkError) {
    return t('protagonist.errorNetwork');
  }

  return t('protagonist.errorGeneric');
}

export function isFeatureDisabledError(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'PROTAGONIST_FEATURE_DISABLED';
}

async function sendMultipart(
  path: string,
  form: FormData,
): Promise<Response> {
  const token = await getAccessToken();
  const send = (accessToken?: string) =>
    fetch(`${getApiUrl()}${path}`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: form,
    });

  try {
    let response = await send(token);

    if (response.status === 401) {
      const { data } = await supabase.auth.refreshSession();

      if (data.session) {
        response = await send(data.session.access_token);
      }
    }

    return response;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }

    throw new NetworkError();
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let body: unknown;

  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = undefined;
  }

  if (!response.ok) {
    if (isApiErrorBody(body)) {
      throw new ApiError(body);
    }

    throw new ApiError({
      statusCode: response.status,
      code: 'INTERNAL',
      message: 'Error inesperado del servidor',
    });
  }

  return body as T;
}

function isApiErrorBody(body: unknown): body is {
  statusCode: number;
  code: string;
  message: string;
  details?: string[];
} {
  return (
    typeof body === 'object' &&
    body !== null &&
    'statusCode' in body &&
    'code' in body &&
    'message' in body
  );
}
