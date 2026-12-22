import type { JobRecord } from '../../jobs/job.repository';
import { JobStatusDto } from '../dto/generate-book-response.dto';

export function toJobStatusDto(job: JobRecord): JobStatusDto {
  return {
    id: job.id,
    bookId: job.book?.id,
    status: job.status,
    progress: job.status === 'completed' ? 100 : undefined,
    book: job.book,
    error: job.error,
    ...(job.inputTokens !== undefined
      ? { inputTokens: job.inputTokens }
      : {}),
    ...(job.outputTokens !== undefined
      ? { outputTokens: job.outputTokens }
      : {}),
    ...(job.costUsd !== undefined ? { costUsd: job.costUsd } : {}),
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}
