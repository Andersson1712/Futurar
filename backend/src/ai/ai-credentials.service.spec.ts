import { randomBytes } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { AiCredentialsService } from './ai-credentials.service';
import { InMemoryCredentialRepository } from './secrets/in-memory-credential.repository';
import { CryptoService } from './secrets/crypto.service';
import { AiErrorException } from '../common/errors/ai-error.exception';

const API_KEY = 'AIzaSyTestKey1234567890abcdefg';

function buildService(
  options: { enabled?: boolean; crypto?: CryptoService | null } = {},
) {
  const repository = new InMemoryCredentialRepository();
  const crypto =
    options.crypto === undefined
      ? new CryptoService(randomBytes(32))
      : options.crypto;
  const configService = new ConfigService({
    AI_CREDENTIALS_ENABLED: options.enabled ?? true,
  });
  const geminiCatalog = { invalidateCache: jest.fn() };
  const service = new AiCredentialsService(
    repository,
    crypto,
    configService,
    geminiCatalog as never,
  );

  return { service, repository, geminiCatalog };
}

describe('AiCredentialsService (SPEC-020)', () => {
  it('saves a credential and returns metadata only', async () => {
    const { service, repository } = buildService();

    const metadata = await service.save('teacher-1', 'gemini', API_KEY);

    expect(metadata).toMatchObject({
      provider: 'gemini',
      keyHint: 'defg',
      status: 'active',
    });
    expect(JSON.stringify(metadata)).not.toContain(API_KEY);

    const stored = await repository.findActive('teacher-1', 'gemini');
    expect(stored?.encrypted.ciphertext).not.toContain(API_KEY);
  });

  it('invalidates the Gemini discovery cache on save and revoke, not for OpenRouter (SPEC-036 AC-3b)', async () => {
    const { service, geminiCatalog } = buildService();

    await service.save('teacher-1', 'openrouter', `${API_KEY}OR`);
    expect(geminiCatalog.invalidateCache).not.toHaveBeenCalled();

    await service.save('teacher-1', 'gemini', API_KEY);
    expect(geminiCatalog.invalidateCache).toHaveBeenCalledTimes(1);

    await service.revoke('teacher-1', 'gemini');
    expect(geminiCatalog.invalidateCache).toHaveBeenCalledTimes(2);
  });

  it('rotates keeping a single active credential', async () => {
    const { service } = buildService();

    await service.save('teacher-1', 'gemini', API_KEY);
    await service.save('teacher-1', 'gemini', `${API_KEY}ROTATED`);

    const list = await service.list('teacher-1');
    expect(list.filter((item) => item.status === 'active')).toHaveLength(1);
  });

  it('accepts openrouter credentials while keeping gemini (SPEC-033)', async () => {
    const { service } = buildService();

    const metadata = await service.save('teacher-1', 'openrouter', API_KEY);

    expect(metadata).toMatchObject({
      provider: 'openrouter',
      keyHint: 'defg',
      status: 'active',
    });
  });

  it('lists and revokes an openrouter credential (SPEC-033D)', async () => {
    const { service } = buildService();

    await service.save('teacher-1', 'openrouter', API_KEY);

    const list = await service.list('teacher-1');
    expect(list).toHaveLength(1);
    expect(list[0].provider).toBe('openrouter');

    await service.revoke('teacher-1', 'openrouter');
    const after = await service.list('teacher-1');
    expect(after[0].status).toBe('revoked');
  });

  it('rejects invalid keys and providers', async () => {
    const { service } = buildService();

    await expect(
      service.save('teacher-1', 'gemini', 'short'),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(
      service.save('teacher-1', 'openai', API_KEY),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('404s when revoking without an active credential', async () => {
    const { service } = buildService();

    await expect(service.revoke('teacher-1', 'gemini')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('is disabled unless the flag and master key are present', async () => {
    const disabled = buildService({ enabled: false });
    const noCrypto = buildService({ crypto: null });

    for (const { service } of [disabled, noCrypto]) {
      const error = await service
        .list('teacher-1')
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(AiErrorException);
      expect((error as AiErrorException).getStatus()).toBe(503);
    }
  });
});
