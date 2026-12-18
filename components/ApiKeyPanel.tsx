import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, NetworkError } from '../services/backendApi';
import {
  listCredentials,
  revokeCredential,
  saveCredential,
  type CredentialMetadata,
  type CredentialProvider,
} from '../services/backendCredentials';
import { MESSAGES, messageForErrorCode, t } from '../utils/messages';

interface StatusMessage {
  type: 'success' | 'error';
  message: string;
}

const PROVIDERS: CredentialProvider[] = ['gemini', 'openrouter'];

function providerCopy(provider: CredentialProvider) {
  return provider === 'gemini'
    ? {
        label: t('credentials.gemini'),
        hint: t('credentials.geminiHint'),
        placeholder: t('credentials.geminiPlaceholder'),
        inputLabel: t('credentials.geminiInputLabel'),
        save: t('credentials.geminiSave'),
        rotate: t('credentials.geminiRotate'),
        revoke: t('credentials.geminiRevoke'),
        saved: t('credentials.geminiSaved'),
        revoked: t('credentials.geminiRevoked'),
      }
    : {
        label: t('credentials.openrouter'),
        hint: t('credentials.openrouterHint'),
        placeholder: t('credentials.openrouterPlaceholder'),
        inputLabel: t('credentials.openrouterInputLabel'),
        save: t('credentials.openrouterSave'),
        rotate: t('credentials.openrouterRotate'),
        revoke: t('credentials.openrouterRevoke'),
        saved: t('credentials.openrouterSaved'),
        revoked: t('credentials.openrouterRevoked'),
      };
}

const ApiKeyPanel: React.FC = () => {
  const [credentials, setCredentials] = useState<CredentialMetadata[]>([]);
  const [apiKeys, setApiKeys] = useState<Record<CredentialProvider, string>>({
    gemini: '',
    openrouter: '',
  });
  const [isLoading, setIsLoading] = useState(true);
  const [saving, setSaving] = useState<Record<CredentialProvider, boolean>>({
    gemini: false,
    openrouter: false,
  });
  const [statuses, setStatuses] = useState<
    Record<CredentialProvider, StatusMessage | null>
  >({
    gemini: null,
    openrouter: null,
  });
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setCredentials(await listCredentials());
      setLoadError(null);
    } catch (error) {
      setLoadError(describeError(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const activeCredential = (provider: CredentialProvider) =>
    credentials.find(
      (item) => item.provider === provider && item.status === 'active',
    );

  const setProviderStatus = (
    provider: CredentialProvider,
    status: StatusMessage,
  ) => {
    setStatuses((previous) => ({ ...previous, [provider]: status }));
  };

  const handleSubmit =
    (provider: CredentialProvider) => async (event: React.FormEvent) => {
      event.preventDefault();
      const key = apiKeys[provider].trim();
      if (saving[provider] || key.length < 20) return;

      const copy = providerCopy(provider);
      setSaving((previous) => ({ ...previous, [provider]: true }));
      setStatuses((previous) => ({ ...previous, [provider]: null }));

      try {
        await saveCredential(provider, key);
        setApiKeys((previous) => ({ ...previous, [provider]: '' }));
        await refresh();
        setProviderStatus(provider, { type: 'success', message: copy.saved });
      } catch (error) {
        setProviderStatus(provider, {
          type: 'error',
          message: describeError(error),
        });
      } finally {
        setSaving((previous) => ({ ...previous, [provider]: false }));
      }
    };

  const handleRevoke = async (provider: CredentialProvider) => {
    if (saving[provider]) return;

    const copy = providerCopy(provider);
    setSaving((previous) => ({ ...previous, [provider]: true }));
    setStatuses((previous) => ({ ...previous, [provider]: null }));

    try {
      await revokeCredential(provider);
      await refresh();
      setProviderStatus(provider, { type: 'success', message: copy.revoked });
    } catch (error) {
      setProviderStatus(provider, {
        type: 'error',
        message: describeError(error),
      });
    } finally {
      setSaving((previous) => ({ ...previous, [provider]: false }));
    }
  };

  return (
    <section aria-label={t('credentials.title')} className="max-w-2xl space-y-6">
      <div className="p-5 bg-surface-dark rounded-2xl border border-border-accent">
        <h2 className="text-lg font-bold mb-2 flex items-center gap-2">
          <span className="material-symbols-outlined text-primary">key</span>
          {t('credentials.title')}
        </h2>
        <p className="text-sm text-gray-400">{t('credentials.hint')}</p>
      </div>

      {isLoading ? (
        <p className="text-gray-400">{t('credentials.loading')}</p>
      ) : (
        <>
          {loadError && (
            <p
              role="status"
              aria-live="polite"
              className="font-medium text-red-400"
            >
              {loadError}
            </p>
          )}

          {PROVIDERS.map((provider) => {
            const copy = providerCopy(provider);
            const active = activeCredential(provider);
            const providerStatus = statuses[provider];
            const isSaving = saving[provider];
            const inputId = `api-key-input-${provider}`;

            return (
              <section
                key={provider}
                aria-label={copy.label}
                className="p-5 bg-surface-dark rounded-2xl border border-border-accent space-y-4"
              >
                <div>
                  <h3 className="text-lg font-bold flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary">
                      {provider === 'gemini' ? 'auto_awesome' : 'hub'}
                    </span>
                    {copy.label}
                  </h3>
                  <p className="mt-1 text-sm text-gray-400">{copy.hint}</p>
                </div>

                {active ? (
                  <dl className="grid grid-cols-2 gap-2 text-sm">
                    <dt className="text-gray-400">{t('credentials.status')}</dt>
                    <dd className="font-bold text-green-400">
                      {t('credentials.active')}
                    </dd>
                    <dt className="text-gray-400">
                      {t('credentials.hintLabel')}
                    </dt>
                    <dd className="font-mono">••••{active.keyHint}</dd>
                    <dt className="text-gray-400">
                      {t('credentials.updated')}
                    </dt>
                    <dd>
                      {new Date(active.updatedAt).toLocaleString('es-AR')}
                    </dd>
                  </dl>
                ) : (
                  <p className="text-gray-400">{t('credentials.none')}</p>
                )}

                <form onSubmit={handleSubmit(provider)} className="space-y-4">
                  <label className="block font-bold" htmlFor={inputId}>
                    {copy.inputLabel}
                  </label>
                  <input
                    id={inputId}
                    type="password"
                    autoComplete="off"
                    value={apiKeys[provider]}
                    onChange={(event) =>
                      setApiKeys((previous) => ({
                        ...previous,
                        [provider]: event.target.value,
                      }))
                    }
                    placeholder={copy.placeholder}
                    disabled={isSaving}
                    className="w-full min-h-11 bg-background-dark border border-border-accent rounded-xl px-4 py-3 text-white focus:border-primary focus:outline-none disabled:opacity-50"
                  />
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="submit"
                      disabled={isSaving || apiKeys[provider].trim().length < 20}
                      className="min-h-11 min-w-11 px-6 bg-primary hover:bg-primary/80 disabled:opacity-50 rounded-xl font-bold transition-colors"
                    >
                      {active ? copy.rotate : copy.save}
                    </button>
                    {active && (
                      <button
                        type="button"
                        onClick={() => void handleRevoke(provider)}
                        disabled={isSaving}
                        className="min-h-11 min-w-11 px-6 bg-red-500/20 hover:bg-red-500/30 text-red-300 disabled:opacity-50 rounded-xl font-bold transition-colors"
                      >
                        {copy.revoke}
                      </button>
                    )}
                  </div>
                </form>

                {providerStatus && (
                  <p
                    role="status"
                    aria-live="polite"
                    className={`font-medium ${providerStatus.type === 'success' ? 'text-green-400' : 'text-red-400'}`}
                  >
                    {providerStatus.message}
                  </p>
                )}
              </section>
            );
          })}
        </>
      )}
    </section>
  );
};

function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'UNAUTHORIZED') return t('credentials.signInRequired');
    if (error.code === 'PROVIDER_UNAVAILABLE') {
      return t('credentials.disabled');
    }

    return messageForErrorCode(error.code);
  }

  if (error instanceof NetworkError) return MESSAGES.errors.network;

  return MESSAGES.errors.generic;
}

export default ApiKeyPanel;
