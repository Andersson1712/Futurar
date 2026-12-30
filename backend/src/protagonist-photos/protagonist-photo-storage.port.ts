export const PROTAGONIST_PHOTO_STORAGE = Symbol('PROTAGONIST_PHOTO_STORAGE');

export interface ProtagonistPhotoStorage {
  upload(path: string, data: Buffer, mimeType: string): Promise<void>;
  signedUrl(path: string, ttlSeconds: number): Promise<string>;
  download(path: string): Promise<Buffer>;
  remove(path: string): Promise<void>;
  uploadSheet(path: string, data: Buffer, mimeType: string): Promise<void>;
  signedSheetUrl(path: string, ttlSeconds: number): Promise<string>;
  downloadSheet(path: string): Promise<Buffer>;
  removeSheet(path: string): Promise<void>;
}
