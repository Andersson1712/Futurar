import type { SupabaseClient } from '@supabase/supabase-js';
import type { GeneratedPresentationSlide } from '../ai/domain/presentation-generation.types';
import { AiErrorException } from '../common/errors/ai-error.exception';
import type { SupabaseService } from '../supabase/supabase.service';
import type {
  PresentationRepository,
  SavePresentationInput,
  StoredPresentation,
  StoredPresentationSummary,
} from './presentation.repository';

export const PRESENTATIONS_TABLE = 'presentations';
export const PRESENTATION_VERSIONS_TABLE = 'presentation_versions';

interface PresentationRow {
  id: string;
  user_id: string;
  profile_id: string | null;
  title: string;
  purpose: string;
  topic: string;
  audience: string | null;
  slide_count: number;
  style: string;
  is_favorite: boolean;
  current_version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface PresentationContent {
  title: string;
  slides: GeneratedPresentationSlide[];
}

interface PresentationVersionRow {
  presentation_id: string;
  version: number;
  content: PresentationContent;
  purpose: string;
  topic: string;
  audience: string | null;
  slide_count: number;
  style: string;
  prompt_version: string;
  model: string;
  cost_usd?: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  generation_job_id: string | null;
  created_by: string;
  created_at: string;
}

interface RowResponse<T> {
  data: T | null;
  error: unknown;
}

type PresentationsClient = SupabaseClient;

export class SupabasePresentationRepository implements PresentationRepository {
  constructor(private readonly supabaseService: SupabaseService) {}

  async save(input: SavePresentationInput): Promise<StoredPresentation> {
    const jobId = input.audit.generationJobId;

    if (jobId) {
      const existing = await this.findByGenerationJob(jobId);

      if (existing) return existing;
    }

    const client = this.requireClient();
    const presentationResponse = (await client
      .from(PRESENTATIONS_TABLE)
      .insert({
        user_id: input.userId,
        profile_id: input.profileId ?? null,
        title: input.snapshot.title,
        purpose: input.snapshot.purpose,
        topic: input.snapshot.topic,
        audience: input.snapshot.audience ?? null,
        slide_count: input.snapshot.slideCount,
        style: input.snapshot.style,
        is_favorite: false,
        current_version: 1,
      })
      .select()
      .single()) as unknown as RowResponse<PresentationRow>;

    if (presentationResponse.error || !presentationResponse.data) {
      throw persistenceUnavailable();
    }

    const versionResponse = (await client
      .from(PRESENTATION_VERSIONS_TABLE)
      .insert({
        presentation_id: presentationResponse.data.id,
        version: 1,
        content: {
          title: input.snapshot.title,
          slides: input.snapshot.slides,
        },
        purpose: input.snapshot.purpose,
        topic: input.snapshot.topic,
        audience: input.snapshot.audience ?? null,
        slide_count: input.snapshot.slideCount,
        style: input.snapshot.style,
        prompt_version: input.audit.promptVersion,
        model: input.audit.model,
        cost_usd: input.audit.costUsd ?? null,
        input_tokens: input.audit.inputTokens ?? null,
        output_tokens: input.audit.outputTokens ?? null,
        generation_job_id: input.audit.generationJobId ?? null,
        created_by: input.audit.createdBy,
      })
      .select()
      .single()) as unknown as RowResponse<PresentationVersionRow>;

    if (versionResponse.error || !versionResponse.data) {
      throw persistenceUnavailable();
    }

    return toStored(presentationResponse.data, versionResponse.data);
  }

  async findById(
    presentationId: string,
    userId: string,
  ): Promise<StoredPresentation | undefined> {
    const client = this.requireClient();
    const presentationResponse = (await client
      .from(PRESENTATIONS_TABLE)
      .select('*')
      .eq('id', presentationId)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .maybeSingle()) as unknown as RowResponse<PresentationRow>;

    if (presentationResponse.error) {
      throw persistenceUnavailable();
    }

    if (!presentationResponse.data) return undefined;

    const version = await this.findVersion(
      client,
      presentationId,
      presentationResponse.data.current_version,
    );

    if (!version) return undefined;

    return toStored(presentationResponse.data, version);
  }

  async listByUser(
    userId: string,
    profileId?: string,
  ): Promise<StoredPresentationSummary[]> {
    const client = this.requireClient();
    let query = client
      .from(PRESENTATIONS_TABLE)
      .select('*')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (profileId) {
      query = query.eq('profile_id', profileId);
    }

    const response = (await query) as unknown as RowResponse<
      PresentationRow[]
    >;

    if (response.error) {
      throw persistenceUnavailable();
    }

    return (response.data ?? []).map(toSummary);
  }

  async softDelete(presentationId: string, userId: string): Promise<boolean> {
    const client = this.requireClient();
    const response = (await client
      .from(PRESENTATIONS_TABLE)
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', presentationId)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .select('id')) as unknown as RowResponse<{ id: string }[]>;

    if (response.error) {
      throw persistenceUnavailable();
    }

    return (response.data ?? []).length > 0;
  }

  private async findByGenerationJob(
    generationJobId: string,
  ): Promise<StoredPresentation | undefined> {
    const client = this.requireClient();
    const versionResponse = (await client
      .from(PRESENTATION_VERSIONS_TABLE)
      .select('*')
      .eq('generation_job_id', generationJobId)
      .maybeSingle()) as unknown as RowResponse<PresentationVersionRow>;

    if (versionResponse.error) {
      throw persistenceUnavailable();
    }

    if (!versionResponse.data) return undefined;

    const presentationResponse = (await client
      .from(PRESENTATIONS_TABLE)
      .select('*')
      .eq('id', versionResponse.data.presentation_id)
      .maybeSingle()) as unknown as RowResponse<PresentationRow>;

    if (presentationResponse.error || !presentationResponse.data) {
      throw persistenceUnavailable();
    }

    return toStored(presentationResponse.data, versionResponse.data);
  }

  private async findVersion(
    client: PresentationsClient,
    presentationId: string,
    version: number,
  ): Promise<PresentationVersionRow | undefined> {
    const response = (await client
      .from(PRESENTATION_VERSIONS_TABLE)
      .select('*')
      .eq('presentation_id', presentationId)
      .eq('version', version)
      .maybeSingle()) as unknown as RowResponse<PresentationVersionRow>;

    if (response.error) {
      throw persistenceUnavailable();
    }

    return response.data ?? undefined;
  }

  private requireClient(): PresentationsClient {
    const client = this.supabaseService.getClient();

    if (!client) {
      throw persistenceUnavailable();
    }

    return client;
  }
}

function toSummary(row: PresentationRow): StoredPresentationSummary {
  return {
    id: row.id,
    userId: row.user_id,
    profileId: row.profile_id ?? undefined,
    title: row.title,
    purpose: row.purpose,
    slideCount: row.slide_count,
    currentVersion: row.current_version,
    isFavorite: row.is_favorite,
    deletedAt: row.deleted_at ? new Date(row.deleted_at) : undefined,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function toStored(
  row: PresentationRow,
  version: PresentationVersionRow,
): StoredPresentation {
  return {
    ...toSummary(row),
    version: {
      version: version.version,
      title: version.content.title,
      purpose: version.purpose,
      topic: version.topic,
      audience: version.audience ?? undefined,
      slideCount: version.slide_count,
      style: version.style,
      slides: version.content.slides,
      audit: {
        promptVersion: version.prompt_version,
        model: version.model,
        inputTokens: version.input_tokens ?? undefined,
        outputTokens: version.output_tokens ?? undefined,
        costUsd: version.cost_usd ?? undefined,
        generationJobId: version.generation_job_id ?? undefined,
        createdBy: version.created_by,
      },
      createdAt: new Date(version.created_at),
    },
  };
}

function persistenceUnavailable(): AiErrorException {
  return new AiErrorException(
    503,
    'PROVIDER_UNAVAILABLE',
    'Presentation persistence is unavailable',
  );
}
