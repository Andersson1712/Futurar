import { AiErrorException } from '../common/errors/ai-error.exception';
import type { SupabaseService } from '../supabase/supabase.service';
import type { ProtagonistPhotoStorage } from './protagonist-photo-storage.port';

interface ErrorResponse {
  error: unknown;
}

interface SignedUrlResponse {
  data: { signedUrl: string } | null;
  error: unknown;
}

interface DownloadResponse {
  data: Blob | null;
  error: unknown;
}

export class SupabaseProtagonistPhotoStorage
  implements ProtagonistPhotoStorage
{
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly photoBucket: string,
    private readonly sheetBucket: string,
  ) {}

  async upload(path: string, data: Buffer, mimeType: string): Promise<void> {
    const response = (await this.client()
      .storage.from(this.photoBucket)
      .upload(path, data, { contentType: mimeType, upsert: true })) as
      unknown as ErrorResponse;

    if (response.error) {
      throw storageUnavailable();
    }
  }

  async signedUrl(path: string, ttlSeconds: number): Promise<string> {
    const response = (await this.client()
      .storage.from(this.photoBucket)
      .createSignedUrl(path, ttlSeconds)) as unknown as SignedUrlResponse;

    if (response.error || !response.data) {
      throw storageUnavailable();
    }

    return response.data.signedUrl;
  }

  async download(path: string): Promise<Buffer> {
    const response = (await this.client()
      .storage.from(this.photoBucket)
      .download(path)) as unknown as DownloadResponse;

    if (response.error || !response.data) {
      throw storageUnavailable();
    }

    return Buffer.from(await response.data.arrayBuffer());
  }

  async remove(path: string): Promise<void> {
    const response = (await this.client()
      .storage.from(this.photoBucket)
      .remove([path])) as unknown as ErrorResponse;

    if (response.error) {
      throw storageUnavailable();
    }
  }

  async uploadSheet(
    path: string,
    data: Buffer,
    mimeType: string,
  ): Promise<void> {
    const response = (await this.client()
      .storage.from(this.sheetBucket)
      .upload(path, data, { contentType: mimeType, upsert: true })) as
      unknown as ErrorResponse;

    if (response.error) {
      throw storageUnavailable();
    }
  }

  async signedSheetUrl(path: string, ttlSeconds: number): Promise<string> {
    const response = (await this.client()
      .storage.from(this.sheetBucket)
      .createSignedUrl(path, ttlSeconds)) as unknown as SignedUrlResponse;

    if (response.error || !response.data) {
      throw storageUnavailable();
    }

    return response.data.signedUrl;
  }

  async downloadSheet(path: string): Promise<Buffer> {
    const response = (await this.client()
      .storage.from(this.sheetBucket)
      .download(path)) as unknown as DownloadResponse;

    if (response.error || !response.data) {
      throw storageUnavailable();
    }

    return Buffer.from(await response.data.arrayBuffer());
  }

  async removeSheet(path: string): Promise<void> {
    const response = (await this.client()
      .storage.from(this.sheetBucket)
      .remove([path])) as unknown as ErrorResponse;

    if (response.error) {
      throw storageUnavailable();
    }
  }

  private client() {
    const client = this.supabaseService.getClient();

    if (!client) {
      throw storageUnavailable();
    }

    return client;
  }
}

function storageUnavailable(): AiErrorException {
  return new AiErrorException(
    503,
    'PROVIDER_UNAVAILABLE',
    'Protagonist photo storage is unavailable',
  );
}
