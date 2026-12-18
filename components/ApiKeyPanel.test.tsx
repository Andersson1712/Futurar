import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../test/msw/server';
import { API_BASE } from '../test/msw/handlers';
import { t } from '../utils/messages';
import ApiKeyPanel from './ApiKeyPanel';

vi.mock('../services/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { access_token: 'token-1' } },
      }),
      refreshSession: vi.fn(),
    },
  },
}));

const API_KEY = 'AIzaSyTestKey1234567890abcdefg';

const GEMINI_ACTIVE = {
  provider: 'gemini',
  keyHint: 'gem0',
  status: 'active' as const,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const OPENROUTER_ACTIVE = {
  provider: 'openrouter',
  keyHint: 'open',
  status: 'active' as const,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

type StoredCredential = Omit<typeof GEMINI_ACTIVE, 'provider'> & {
  provider: string;
};

describe('ApiKeyPanel (SPEC-020, SPEC-036)', () => {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders a block per provider and saves one without touching the other', async () => {
    let stored: StoredCredential[] = [];
    const calls: string[] = [];

    server.use(
      http.get(`${API_BASE}/api/v1/ai/credentials`, () =>
        HttpResponse.json(stored),
      ),
      http.put(
        `${API_BASE}/api/v1/ai/credentials/:provider`,
        async ({ params, request }) => {
          const provider = String(params.provider);
          calls.push(`PUT ${provider}`);
          const body = (await request.json()) as { apiKey: string };
          const metadata = {
            ...(provider === 'gemini' ? GEMINI_ACTIVE : OPENROUTER_ACTIVE),
            keyHint: body.apiKey.slice(-4),
          };
          stored = [
            ...stored.filter((item) => item.provider !== provider),
            metadata,
          ];

          return HttpResponse.json(metadata);
        },
      ),
    );

    const user = userEvent.setup();
    render(<ApiKeyPanel />);

    await screen.findByText(t('credentials.geminiHint'));
    expect(screen.getByText(t('credentials.openrouterHint'))).toBeTruthy();
    expect(screen.getAllByText(t('credentials.none'))).toHaveLength(2);

    const geminiInput = screen.getByLabelText(
      t('credentials.geminiInputLabel'),
    );
    expect(geminiInput.getAttribute('placeholder')).toBe(
      t('credentials.geminiPlaceholder'),
    );
    expect(
      screen.getByPlaceholderText(t('credentials.openrouterPlaceholder')),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(t('credentials.openrouterInputLabel')),
    ).toBeTruthy();

    await user.type(geminiInput, API_KEY);
    await user.click(
      screen.getByRole('button', { name: t('credentials.geminiSave') }),
    );

    const saved = await screen.findByText(t('credentials.geminiSaved'));
    expect(saved.getAttribute('role')).toBe('status');
    expect(saved.getAttribute('aria-live')).toBe('polite');
    expect(calls).toEqual(['PUT gemini']);
    expect(screen.getByText('••••defg')).toBeTruthy();
    expect(screen.getByText(t('credentials.none'))).toBeTruthy();
    expect(screen.queryByDisplayValue(API_KEY)).not.toBeInTheDocument();
    expect(
      screen.getByLabelText(t('credentials.openrouterInputLabel')),
    ).toHaveValue('');
  });

  it('rotates and revokes OpenRouter without touching Gemini', async () => {
    let stored: StoredCredential[] = [
      GEMINI_ACTIVE,
      { ...OPENROUTER_ACTIVE, keyHint: 'old1' },
    ];
    const calls: string[] = [];

    server.use(
      http.get(`${API_BASE}/api/v1/ai/credentials`, () =>
        HttpResponse.json(stored),
      ),
      http.put(
        `${API_BASE}/api/v1/ai/credentials/:provider`,
        async ({ params, request }) => {
          const provider = String(params.provider);
          calls.push(`PUT ${provider}`);
          const body = (await request.json()) as { apiKey: string };
          const metadata = {
            ...(provider === 'gemini' ? GEMINI_ACTIVE : OPENROUTER_ACTIVE),
            keyHint: body.apiKey.slice(-4),
          };
          stored = [
            ...stored.filter((item) => item.provider !== provider),
            metadata,
          ];

          return HttpResponse.json(metadata);
        },
      ),
      http.delete(
        `${API_BASE}/api/v1/ai/credentials/:provider`,
        ({ params }) => {
          const provider = String(params.provider);
          calls.push(`DELETE ${provider}`);
          stored = stored.filter((item) => item.provider !== provider);

          return new HttpResponse(null, { status: 204 });
        },
      ),
    );

    const user = userEvent.setup();
    render(<ApiKeyPanel />);

    await screen.findByText('••••gem0');
    await screen.findByText('••••old1');

    await user.type(
      screen.getByLabelText(t('credentials.openrouterInputLabel')),
      'sk-or-v1-rotated-key-1234567890',
    );
    await user.click(
      screen.getByRole('button', { name: t('credentials.openrouterRotate') }),
    );

    await screen.findByText(t('credentials.openrouterSaved'));
    expect(screen.getByText('••••7890')).toBeTruthy();
    expect(screen.getByText('••••gem0')).toBeTruthy();

    await user.click(
      screen.getByRole('button', { name: t('credentials.openrouterRevoke') }),
    );

    await screen.findByText(t('credentials.openrouterRevoked'));
    await waitFor(() => {
      expect(screen.getByText(t('credentials.none'))).toBeTruthy();
    });
    expect(screen.getByText('••••gem0')).toBeTruthy();
    expect(calls).toEqual(['PUT openrouter', 'DELETE openrouter']);
  });

  it('shows a clear message when credential management is disabled', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/ai/credentials`, () =>
        HttpResponse.json(
          {
            statusCode: 503,
            code: 'PROVIDER_UNAVAILABLE',
            message: 'Credential management is disabled',
          },
          { status: 503 },
        ),
      ),
    );

    render(<ApiKeyPanel />);

    await waitFor(() => {
      const message = screen.getByText(t('credentials.disabled'));
      expect(message.getAttribute('role')).toBe('status');
      expect(message.getAttribute('aria-live')).toBe('polite');
    });
  });
});
