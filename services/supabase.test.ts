import { describe, expect, it, vi } from 'vitest';

describe('services/supabase', () => {
  it('fails loudly when the Supabase Auth variables are missing', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    vi.resetModules();

    await expect(import('./supabase')).rejects.toThrow(
      /VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY/,
    );

    vi.unstubAllEnvs();
  });
});
