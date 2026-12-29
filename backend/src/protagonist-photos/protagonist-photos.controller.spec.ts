import { ExecutionContext, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { configureApp } from '../app.setup';
import { AiErrorException } from '../common/errors/ai-error.exception';
import { SupabaseAuthGuard } from '../common/guards/supabase-auth.guard';
import { SupabaseService } from '../supabase/supabase.service';
import { ProtagonistPhotosController } from './protagonist-photos.controller';
import { ProtagonistPhotosService } from './protagonist-photos.service';

interface TestRequest {
  user?: { id: string };
}

describe('ProtagonistPhotosController (SPEC-040)', () => {
  let app: INestApplication<App>;
  const upload = jest.fn();
  const get = jest.fn();
  const listProfilePhotos = jest.fn();
  const updateTraits = jest.fn();
  const remove = jest.fn();
  const generateCharacterSheet = jest.fn();

  beforeEach(async () => {
    jest.clearAllMocks();

    const moduleRef = await Test.createTestingModule({
      controllers: [ProtagonistPhotosController],
      providers: [
        ConfigService,
        SupabaseService,
        {
          provide: ProtagonistPhotosService,
          useValue: {
            upload,
            get,
            listProfilePhotos,
            updateTraits,
            remove,
            generateCharacterSheet,
          },
        },
      ],
    })
      .overrideGuard(SupabaseAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          context
            .switchToHttp()
            .getRequest<TestRequest>()
            .user = { id: 'user-1' };
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const profileId = '123e4567-e89b-42d3-a456-426614174000';
  const photoId = '223e4567-e89b-42d3-a456-426614174000';

  it('uploads a multipart photo through the service', async () => {
    upload.mockResolvedValue({
      photoId,
      expiresAt: '2026-06-02T00:00:00.000Z',
      mimeType: 'image/jpeg',
      sizeBytes: 5,
    });

    const response = await request(app.getHttpServer())
      .post('/api/v1/protagonist-photos')
      .field('profileId', profileId)
      .field('consentVersion', 'v1')
      .field('consentAccepted', 'true')
      .attach('photo', Buffer.from([0xff, 0xd8, 0xff, 0xda, 0xff]), {
        filename: 'photo.jpg',
        contentType: 'image/jpeg',
      })
      .expect(201);

    expect(response.body).toMatchObject({ photoId, sizeBytes: 5 });
    expect(upload).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        mimetype: 'image/jpeg',
        size: 5,
        originalname: 'photo.jpg',
        buffer: expect.any(Buffer),
      }),
      expect.objectContaining({
        profileId,
        consentVersion: 'v1',
        consentAccepted: true,
      }),
    );
  });

  it('lists owner-scoped photos for a profile before the :id route', async () => {
    listProfilePhotos.mockResolvedValue([
      {
        id: photoId,
        photoId,
        profileId,
        status: 'sheet_ready',
      },
    ]);

    const response = await request(app.getHttpServer())
      .get(`/api/v1/protagonist-photos?profileId=${profileId}`)
      .expect(200);

    expect(response.body).toEqual([
      expect.objectContaining({ id: photoId, photoId, status: 'sheet_ready' }),
    ]);
    expect(listProfilePhotos).toHaveBeenCalledWith('user-1', profileId);
    expect(get).not.toHaveBeenCalled();

    const missing = await request(app.getHttpServer())
      .get('/api/v1/protagonist-photos')
      .expect(400);
    expect(missing.body).toMatchObject({ code: 'VALIDATION_FAILED' });

    const invalid = await request(app.getHttpServer())
      .get('/api/v1/protagonist-photos?profileId=not-a-uuid')
      .expect(400);
    expect(invalid.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('returns metadata and validates traits updates', async () => {
    get.mockResolvedValue({ photoId, status: 'active' });
    updateTraits.mockResolvedValue({ photoId, status: 'active' });

    const detail = await request(app.getHttpServer())
      .get(`/api/v1/protagonist-photos/${photoId}`)
      .expect(200);
    expect(detail.body).toMatchObject({ photoId, status: 'active' });
    expect(get).toHaveBeenCalledWith('user-1', photoId);

    await request(app.getHttpServer())
      .put(`/api/v1/protagonist-photos/${photoId}/traits`)
      .send({ hairColor: 'brown', assistiveDevices: ['wheelchair'] })
      .expect(200);
    expect(updateTraits).toHaveBeenCalledWith(
      'user-1',
      photoId,
      expect.objectContaining({
        hairColor: 'brown',
        assistiveDevices: ['wheelchair'],
      }),
    );

    const invalid = await request(app.getHttpServer())
      .put(`/api/v1/protagonist-photos/${photoId}/traits`)
      .send({
        hairColor: 'x'.repeat(81),
        assistiveDevices: ['spaceship'],
      })
      .expect(400);
    expect(invalid.body).toMatchObject({ code: 'VALIDATION_FAILED' });

    const tooMany = await request(app.getHttpServer())
      .put(`/api/v1/protagonist-photos/${photoId}/traits`)
      .send({ assistiveDevices: Array(7).fill('other') })
      .expect(400);
    expect(tooMany.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('generates the character sheet for the owned photo', async () => {
    generateCharacterSheet.mockResolvedValue({
      sheetPath: `users/user-1/profiles/${profileId}/character-sheet.png`,
      traits: { hairColor: 'marrón' },
      source: 'photo-reference',
    });

    const response = await request(app.getHttpServer())
      .post(`/api/v1/protagonist-photos/${photoId}/character-sheet`)
      .expect(201);

    expect(response.body).toEqual({
      sheetPath: `users/user-1/profiles/${profileId}/character-sheet.png`,
      traits: { hairColor: 'marrón' },
      source: 'photo-reference',
    });
    expect(generateCharacterSheet).toHaveBeenCalledWith('user-1', photoId);
  });

  it('deletes idempotently with 204', async () => {
    remove.mockResolvedValue(undefined);

    await request(app.getHttpServer())
      .delete(`/api/v1/protagonist-photos/${photoId}`)
      .expect(204);

    expect(remove).toHaveBeenCalledWith('user-1', photoId);
  });

  it('maps service and feature errors through the AI error envelope', async () => {
    upload.mockRejectedValue(
      new AiErrorException(
        503,
        'PROTAGONIST_FEATURE_DISABLED',
        'Protagonist photos are disabled',
      ),
    );

    const response = await request(app.getHttpServer())
      .post('/api/v1/protagonist-photos')
      .field('profileId', profileId)
      .field('consentVersion', 'v1')
      .field('consentAccepted', 'true')
      .attach('photo', Buffer.from([0xff, 0xd8, 0xff]), {
        filename: 'photo.jpg',
        contentType: 'image/jpeg',
      })
      .expect(503);

    expect(response.body).toMatchObject({
      code: 'PROTAGONIST_FEATURE_DISABLED',
    });
  });
});
