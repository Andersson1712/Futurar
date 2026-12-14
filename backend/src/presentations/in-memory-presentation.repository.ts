import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  PresentationRepository,
  SavePresentationInput,
  StoredPresentation,
  StoredPresentationSummary,
} from './presentation.repository';

@Injectable()
export class InMemoryPresentationRepository implements PresentationRepository {
  private readonly presentations = new Map<string, StoredPresentation>();

  save(input: SavePresentationInput): Promise<StoredPresentation> {
    const jobId = input.audit.generationJobId;

    if (jobId) {
      const existing = [...this.presentations.values()].find(
        (record) => record.version.audit.generationJobId === jobId,
      );

      if (existing) return Promise.resolve(existing);
    }

    const now = new Date();
    const record: StoredPresentation = {
      id: randomUUID(),
      userId: input.userId,
      profileId: input.profileId,
      title: input.snapshot.title,
      purpose: input.snapshot.purpose,
      slideCount: input.snapshot.slideCount,
      currentVersion: 1,
      isFavorite: false,
      createdAt: now,
      updatedAt: now,
      version: {
        ...input.snapshot,
        version: 1,
        audit: input.audit,
        createdAt: now,
      },
    };

    this.presentations.set(record.id, record);

    return Promise.resolve(record);
  }

  findById(
    presentationId: string,
    userId: string,
  ): Promise<StoredPresentation | undefined> {
    const record = this.presentations.get(presentationId);

    if (!record || record.userId !== userId || record.deletedAt) {
      return Promise.resolve(undefined);
    }

    return Promise.resolve(record);
  }

  listByUser(
    userId: string,
    profileId?: string,
  ): Promise<StoredPresentationSummary[]> {
    return Promise.resolve(
      [...this.presentations.values()]
        .filter(
          (record) =>
            record.userId === userId &&
            !record.deletedAt &&
            (profileId === undefined || record.profileId === profileId),
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((record) => toSummary(record)),
    );
  }

  softDelete(presentationId: string, userId: string): Promise<boolean> {
    const record = this.presentations.get(presentationId);

    if (!record || record.userId !== userId || record.deletedAt) {
      return Promise.resolve(false);
    }

    const now = new Date();
    this.presentations.set(presentationId, {
      ...record,
      deletedAt: now,
      updatedAt: now,
    });

    return Promise.resolve(true);
  }
}

function toSummary(record: StoredPresentation): StoredPresentationSummary {
  return {
    id: record.id,
    userId: record.userId,
    profileId: record.profileId,
    title: record.title,
    purpose: record.purpose,
    slideCount: record.slideCount,
    currentVersion: record.currentVersion,
    isFavorite: record.isFavorite,
    deletedAt: record.deletedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}
