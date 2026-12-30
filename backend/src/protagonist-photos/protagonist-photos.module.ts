import { forwardRef, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { AiModule } from '../ai/ai.module';
import { ProfilesModule } from '../profiles/profiles.module';
import { SupabaseModule } from '../supabase/supabase.module';
import { SupabaseService } from '../supabase/supabase.service';
import { DisabledProtagonistPhotoStorage } from './disabled-protagonist-photo.storage';
import { InMemoryProtagonistPhotoRepository } from './in-memory-protagonist-photo.repository';
import { PROTAGONIST_PHOTO_CASCADE } from './protagonist-photo-cascade';
import {
  DEFAULT_CHARACTER_SHEET_BUCKET,
  DEFAULT_PROTAGONIST_PHOTO_BUCKET,
  DEFAULT_PROTAGONIST_PHOTO_MAX_BYTES,
} from './protagonist-photo.constants';
import { PROTAGONIST_PHOTO_REPOSITORY } from './protagonist-photo.repository';
import type { ProtagonistPhotoRepository } from './protagonist-photo.repository';
import { PROTAGONIST_PHOTO_STORAGE } from './protagonist-photo-storage.port';
import type { ProtagonistPhotoStorage } from './protagonist-photo-storage.port';
import { ProtagonistPhotoSweeper } from './protagonist-photo-sweeper';
import { ProtagonistPhotosController } from './protagonist-photos.controller';
import { ProtagonistPhotosService } from './protagonist-photos.service';
import { ProtagonistTraitsAnalyzer } from './protagonist-traits.analyzer';
import { SupabaseProtagonistPhotoStorage } from './supabase-protagonist-photo.storage';
import { SupabaseProtagonistPhotoRepository } from './supabase-protagonist-photo.repository';

@Module({
  imports: [
    SupabaseModule,
    forwardRef(() => ProfilesModule),
    forwardRef(() => AiModule),
    MulterModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const configured = configService.get<number | string>(
          'PROTAGONIST_PHOTO_MAX_BYTES',
        );
        const maxBytes =
          configured === undefined
            ? DEFAULT_PROTAGONIST_PHOTO_MAX_BYTES
            : Number(configured);

        return {
          // No storage/dest: multer defaults to in-memory storage.
          limits: { fileSize: maxBytes, files: 1 },
        };
      },
    }),
  ],
  controllers: [ProtagonistPhotosController],
  providers: [
    InMemoryProtagonistPhotoRepository,
    {
      provide: PROTAGONIST_PHOTO_REPOSITORY,
      useFactory: (
        supabaseService: SupabaseService,
        memory: InMemoryProtagonistPhotoRepository,
      ): ProtagonistPhotoRepository =>
        supabaseService.getClient()
          ? new SupabaseProtagonistPhotoRepository(supabaseService)
          : memory,
      inject: [SupabaseService, InMemoryProtagonistPhotoRepository],
    },
    {
      provide: PROTAGONIST_PHOTO_STORAGE,
      useFactory: (
        configService: ConfigService,
        supabaseService: SupabaseService,
      ): ProtagonistPhotoStorage => {
        if (!supabaseService.getClient()) {
          return new DisabledProtagonistPhotoStorage();
        }

        const photoBucket =
          configService.get<string>('PROTAGONIST_PHOTO_BUCKET') ??
          DEFAULT_PROTAGONIST_PHOTO_BUCKET;
        const sheetBucket =
          configService.get<string>('CHARACTER_SHEET_BUCKET') ??
          DEFAULT_CHARACTER_SHEET_BUCKET;

        return new SupabaseProtagonistPhotoStorage(
          supabaseService,
          photoBucket,
          sheetBucket,
        );
      },
      inject: [ConfigService, SupabaseService],
    },
    ProtagonistTraitsAnalyzer,
    ProtagonistPhotosService,
    ProtagonistPhotoSweeper,
    {
      provide: PROTAGONIST_PHOTO_CASCADE,
      useExisting: ProtagonistPhotosService,
    },
  ],
  exports: [
    PROTAGONIST_PHOTO_REPOSITORY,
    PROTAGONIST_PHOTO_STORAGE,
    ProtagonistPhotosService,
    ProtagonistPhotoSweeper,
    PROTAGONIST_PHOTO_CASCADE,
  ],
})
export class ProtagonistPhotosModule {}
