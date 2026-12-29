import { AiErrorException } from '../common/errors/ai-error.exception';
import type { ProtagonistPhotoStorage } from './protagonist-photo-storage.port';

export class DisabledProtagonistPhotoStorage
  implements ProtagonistPhotoStorage
{
  upload(): Promise<void> {
    return Promise.reject(disabledError());
  }

  signedUrl(): Promise<string> {
    return Promise.reject(disabledError());
  }

  download(): Promise<Buffer> {
    return Promise.reject(disabledError());
  }

  remove(): Promise<void> {
    return Promise.reject(disabledError());
  }

  uploadSheet(): Promise<void> {
    return Promise.reject(disabledError());
  }

  signedSheetUrl(): Promise<string> {
    return Promise.reject(disabledError());
  }

  downloadSheet(): Promise<Buffer> {
    return Promise.reject(disabledError());
  }

  removeSheet(): Promise<void> {
    return Promise.reject(disabledError());
  }
}

function disabledError(): AiErrorException {
  return new AiErrorException(
    503,
    'PROVIDER_UNAVAILABLE',
    'Protagonist photo storage is not configured',
  );
}
