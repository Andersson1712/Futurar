import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  validateSync,
} from 'class-validator';
import { parseMasterKey } from '../ai/secrets/crypto.service';
import { CREDENTIAL_PROVIDERS } from '../ai/secrets/credential.repository';
import {
  DEFAULT_CHARACTER_SHEET_BUCKET,
  DEFAULT_PROTAGONIST_PHOTO_BUCKET,
  DEFAULT_PROTAGONIST_PHOTO_MAX_BYTES,
  DEFAULT_PROTAGONIST_PHOTO_RETENTION_HOURS,
  DEFAULT_PROTAGONIST_PHOTO_SWEEP_INTERVAL_SECONDS,
  PROTAGONIST_PHOTO_MAX_RETENTION_HOURS,
  PROTAGONIST_PHOTO_MIN_RETENTION_HOURS,
} from '../protagonist-photos/protagonist-photo.constants';

export const AI_PROVIDERS = CREDENTIAL_PROVIDERS;
export type AiProvider = (typeof AI_PROVIDERS)[number];

const NODE_ENVS = ['development', 'production', 'test'] as const;

export const QUEUE_DRIVERS = ['inline', 'bullmq'] as const;
export type QueueDriverOption = (typeof QUEUE_DRIVERS)[number];

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevelOption = (typeof LOG_LEVELS)[number];

const toBoolean = ({ value }: { value: unknown }): unknown => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  return value === 'true' || value === '1';
};

const toNumber = ({ value }: { value: unknown }): unknown => {
  if (value === undefined || value === null || value === '') return undefined;
  return Number(value);
};

export class EnvironmentVariables {
  @IsOptional()
  @IsIn([...NODE_ENVS])
  NODE_ENV?: string;

  @IsOptional()
  @IsIn([...LOG_LEVELS])
  LOG_LEVEL?: LogLevelOption;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  AI_ENDPOINTS_ENABLED?: boolean;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  SWAGGER_ENABLED?: boolean;

  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1000)
  THROTTLE_TTL_MS?: number;

  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  THROTTLE_LIMIT?: number;

  @IsOptional()
  @IsIn([...QUEUE_DRIVERS])
  QUEUE_DRIVER?: QueueDriverOption;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  REDIS_URL?: string;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  BOOK_IMAGES_ENABLED?: boolean;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  DESIGN_ENDPOINTS_ENABLED?: boolean;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  DESIGN_IMAGES_ENABLED?: boolean;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  PRESENTATION_ENDPOINTS_ENABLED?: boolean;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  PRESENTATION_IMAGES_ENABLED?: boolean;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  COMMUNICATION_ENDPOINTS_ENABLED?: boolean;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  COMMUNICATION_IMAGES_ENABLED?: boolean;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  EXPORTS_ENABLED?: boolean;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  AI_CREDENTIALS_ENABLED?: boolean;

  @IsOptional()
  @IsString()
  AI_SECRETS_MASTER_KEY?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  BOOK_IMAGE_BUCKET?: string;

  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(60)
  BOOK_IMAGE_SIGNED_URL_TTL_SECONDS?: number;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  PERSONALIZED_PROTAGONIST_ENABLED?: boolean;

  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  PROTAGONIST_PHOTO_MAX_BYTES?: number;

  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(PROTAGONIST_PHOTO_MIN_RETENTION_HOURS)
  @Max(PROTAGONIST_PHOTO_MAX_RETENTION_HOURS)
  PROTAGONIST_PHOTO_RETENTION_HOURS?: number;

  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  PROTAGONIST_PHOTO_SWEEP_INTERVAL_SECONDS?: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  PROTAGONIST_PHOTO_BUCKET?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  CHARACTER_SHEET_BUCKET?: string;

  @IsOptional()
  @IsIn([...AI_PROVIDERS])
  AI_PROVIDER?: AiProvider;

  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(0)
  @Max(65535)
  PORT?: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  AI_MODEL_TEXT?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  AI_MODEL_IMAGE?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  AI_MODEL_TTS?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  AI_TTS_VOICE?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  AI_TTS_LANGUAGE?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  GEMINI_API_KEY?: string;

  // Privacy gate (owner review, blocks activation): children's content flows
  // through an aggregator with third-party retention policies. Keep
  // OPENROUTER_ENABLED=true to dev until that review is documented.
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  OPENROUTER_ENABLED?: boolean;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  OPENROUTER_API_KEY?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  OPENROUTER_API_BASE_URL?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  OPENROUTER_BOOK_TEXT_MODEL?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  OPENROUTER_BOOK_IMAGE_MODEL?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  OPENROUTER_DESIGN_TEXT_MODEL?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  OPENROUTER_DESIGN_IMAGE_MODEL?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  SUPABASE_URL?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  SUPABASE_SERVICE_KEY?: string;
}

export function validateEnv(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const validated = plainToInstance(EnvironmentVariables, config);

  const errors = validateSync(validated, { skipMissingProperties: false });

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration: ${errors.toString()}`);
  }

  if (validated.AI_ENDPOINTS_ENABLED === true) {
    const missing = (
      ['GEMINI_API_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY'] as const
    ).filter((name) => !validated[name]?.trim());

    if (missing.length > 0) {
      throw new Error(
        `AI_ENDPOINTS_ENABLED=true requires: ${missing.join(', ')}`,
      );
    }
  }

  if (validated.QUEUE_DRIVER === 'bullmq' && !validated.REDIS_URL?.trim()) {
    throw new Error('QUEUE_DRIVER=bullmq requires: REDIS_URL');
  }

  if (
    validated.PERSONALIZED_PROTAGONIST_ENABLED === true &&
    (!validated.SUPABASE_URL?.trim() || !validated.SUPABASE_SERVICE_KEY?.trim())
  ) {
    throw new Error(
      'PERSONALIZED_PROTAGONIST_ENABLED=true requires: SUPABASE_URL, SUPABASE_SERVICE_KEY',
    );
  }

  validated.PROTAGONIST_PHOTO_MAX_BYTES ??=
    DEFAULT_PROTAGONIST_PHOTO_MAX_BYTES;
  validated.PROTAGONIST_PHOTO_RETENTION_HOURS ??=
    DEFAULT_PROTAGONIST_PHOTO_RETENTION_HOURS;
  validated.PROTAGONIST_PHOTO_SWEEP_INTERVAL_SECONDS ??=
    DEFAULT_PROTAGONIST_PHOTO_SWEEP_INTERVAL_SECONDS;
  validated.PROTAGONIST_PHOTO_BUCKET ??= DEFAULT_PROTAGONIST_PHOTO_BUCKET;
  validated.CHARACTER_SHEET_BUCKET ??= DEFAULT_CHARACTER_SHEET_BUCKET;

  if (
    validated.BOOK_IMAGES_ENABLED === true &&
    (!validated.SUPABASE_URL?.trim() || !validated.SUPABASE_SERVICE_KEY?.trim())
  ) {
    throw new Error(
      'BOOK_IMAGES_ENABLED=true requires: SUPABASE_URL, SUPABASE_SERVICE_KEY',
    );
  }

  if (validated.DESIGN_ENDPOINTS_ENABLED === true) {
    const missing = (
      ['GEMINI_API_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY'] as const
    ).filter((name) => !validated[name]?.trim());

    if (missing.length > 0) {
      throw new Error(
        `DESIGN_ENDPOINTS_ENABLED=true requires: ${missing.join(', ')}`,
      );
    }
  }

  if (
    validated.DESIGN_IMAGES_ENABLED === true &&
    (!validated.SUPABASE_URL?.trim() || !validated.SUPABASE_SERVICE_KEY?.trim())
  ) {
    throw new Error(
      'DESIGN_IMAGES_ENABLED=true requires: SUPABASE_URL, SUPABASE_SERVICE_KEY',
    );
  }

  if (validated.PRESENTATION_ENDPOINTS_ENABLED === true) {
    const missing = (
      ['GEMINI_API_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY'] as const
    ).filter((name) => !validated[name]?.trim());

    if (missing.length > 0) {
      throw new Error(
        `PRESENTATION_ENDPOINTS_ENABLED=true requires: ${missing.join(', ')}`,
      );
    }
  }

  if (
    validated.PRESENTATION_IMAGES_ENABLED === true &&
    (!validated.SUPABASE_URL?.trim() || !validated.SUPABASE_SERVICE_KEY?.trim())
  ) {
    throw new Error(
      'PRESENTATION_IMAGES_ENABLED=true requires: SUPABASE_URL, SUPABASE_SERVICE_KEY',
    );
  }

  if (validated.COMMUNICATION_ENDPOINTS_ENABLED === true) {
    const missing = (
      ['GEMINI_API_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY'] as const
    ).filter((name) => !validated[name]?.trim());

    if (missing.length > 0) {
      throw new Error(
        `COMMUNICATION_ENDPOINTS_ENABLED=true requires: ${missing.join(', ')}`,
      );
    }
  }

  if (
    validated.COMMUNICATION_IMAGES_ENABLED === true &&
    (!validated.SUPABASE_URL?.trim() || !validated.SUPABASE_SERVICE_KEY?.trim())
  ) {
    throw new Error(
      'COMMUNICATION_IMAGES_ENABLED=true requires: SUPABASE_URL, SUPABASE_SERVICE_KEY',
    );
  }

  if (
    validated.EXPORTS_ENABLED === true &&
    (!validated.SUPABASE_URL?.trim() || !validated.SUPABASE_SERVICE_KEY?.trim())
  ) {
    throw new Error(
      'EXPORTS_ENABLED=true requires: SUPABASE_URL, SUPABASE_SERVICE_KEY',
    );
  }

  if (validated.AI_CREDENTIALS_ENABLED === true) {
    const missing = (['SUPABASE_URL', 'SUPABASE_SERVICE_KEY'] as const).filter(
      (name) => !validated[name]?.trim(),
    );

    if (missing.length > 0) {
      throw new Error(
        `AI_CREDENTIALS_ENABLED=true requires: ${missing.join(', ')}`,
      );
    }

    if (!parseMasterKey(validated.AI_SECRETS_MASTER_KEY)) {
      throw new Error(
        'AI_CREDENTIALS_ENABLED=true requires a base64 32-byte AI_SECRETS_MASTER_KEY',
      );
    }
  }

  return validated;
}
