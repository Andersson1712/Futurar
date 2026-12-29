import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEFAULT_PROTAGONIST_PHOTO_SWEEP_INTERVAL_SECONDS } from './protagonist-photo.constants';
import { PROTAGONIST_PHOTO_REPOSITORY } from './protagonist-photo.repository';
import type { ProtagonistPhotoRepository } from './protagonist-photo.repository';
import { PROTAGONIST_PHOTO_STORAGE } from './protagonist-photo-storage.port';
import type { ProtagonistPhotoStorage } from './protagonist-photo-storage.port';

export interface SweepResult {
  deleted: number;
  failed: number;
}

@Injectable()
export class ProtagonistPhotoSweeper
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ProtagonistPhotoSweeper.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(PROTAGONIST_PHOTO_REPOSITORY)
    private readonly photos: ProtagonistPhotoRepository,
    @Inject(PROTAGONIST_PHOTO_STORAGE)
    private readonly storage: ProtagonistPhotoStorage,
    private readonly configService: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    const enabled = this.configService.get<unknown>(
      'PERSONALIZED_PROTAGONIST_ENABLED',
    );

    if (!(enabled === true || enabled === 'true' || enabled === '1')) {
      return;
    }

    const configured = this.configService.get<number | string>(
      'PROTAGONIST_PHOTO_SWEEP_INTERVAL_SECONDS',
    );
    const intervalSeconds =
      configured === undefined
        ? DEFAULT_PROTAGONIST_PHOTO_SWEEP_INTERVAL_SECONDS
        : Number(configured);

    this.timer = setInterval(() => {
      void this.runSweep(new Date()).catch((error: unknown) => {
        this.logger.warn(
          `Protagonist photo sweep failed: ${
            error instanceof Error ? error.message : 'unknown error'
          }`,
        );
      });
    }, intervalSeconds * 1000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  async runSweep(now: Date = new Date()): Promise<SweepResult> {
    const claimed = await this.photos.claimExpired(now);
    let deleted = 0;
    let failed = 0;

    for (const photo of claimed) {
      try {
        await this.storage.remove(photo.storagePath);
      } catch {
        await this.photos.recordDeletionFailure(
          photo.id,
          photo.deletionAttempts + 1,
          now,
        );
        failed += 1;
        continue;
      }

      const marked = await this.photos.markDeleted(photo.id, 'expired', now);
      if (marked) {
        deleted += 1;
      }
    }

    return { deleted, failed };
  }
}
