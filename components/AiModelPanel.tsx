import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, NetworkError } from '../services/backendApi';
import {
  getModelCatalog,
  getModelPreference,
  saveModelPreference,
  type AiProvider,
  type ModelCatalog,
  type ModelPreference,
  type ProviderAvailability,
} from '../services/backendModels';
import { MESSAGES, messageForErrorCode, t } from '../utils/messages';

interface StatusMessage {
  type: 'success' | 'error';
  message: string;
}

type Modality = 'text' | 'image';

const PROVIDERS: AiProvider[] = ['gemini', 'openrouter'];

function providerLabel(provider: AiProvider): string {
  return provider === 'gemini'
    ? t('models.providerGemini')
    : t('models.providerOpenrouter');
}

function availabilityReason(availability: ProviderAvailability): string | null {
  switch (availability) {
    case 'missing_key':
      return t('models.availability.missingKey');
    case 'unreadable_key':
      return t('models.availability.unreadableKey');
    case 'flag_disabled':
      return t('models.availability.flagDisabled');
    case 'list_failed':
      return t('models.availability.listFailed');
    default:
      return null;
  }
}

function optionLabel(label: string, reason: string | null): string {
  return reason ? `${label} (${reason})` : label;
}

function pickModalityModel(
  catalog: ModelCatalog,
  modality: Modality,
  provider: AiProvider,
  model: string,
): string {
  const models = catalog[modality][provider] ?? [];

  if (model && models.includes(model)) return model;

  const defaults = catalog.defaults[modality];

  if (defaults.provider === provider && models.includes(defaults.model)) {
    return defaults.model;
  }

  return models[0] ?? '';
}

function pickFromList(
  list: string[],
  preferred: string,
  fallback: string,
): string {
  if (preferred && list.includes(preferred)) return preferred;
  if (list.includes(fallback)) return fallback;
  return list[0] ?? '';
}

const AiModelPanel: React.FC = () => {
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  const [textProvider, setTextProvider] = useState<AiProvider>('gemini');
  const [textModel, setTextModel] = useState('');
  const [imageProvider, setImageProvider] = useState<AiProvider>('gemini');
  const [imageModel, setImageModel] = useState('');
  const [ttsModel, setTtsModel] = useState('');
  const [ttsVoice, setTtsVoice] = useState('');
  const [ttsLanguage, setTtsLanguage] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState<StatusMessage | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [loadedCatalog, preference] = await Promise.all([
        getModelCatalog(),
        getModelPreference(),
      ]);

      setCatalog(loadedCatalog);
      setTextProvider(
        preference.textProvider ?? loadedCatalog.defaults.text.provider,
      );
      setImageProvider(
        preference.imageProvider ?? loadedCatalog.defaults.image.provider,
      );
      setTextModel(
        pickModalityModel(
          loadedCatalog,
          'text',
          preference.textProvider ?? loadedCatalog.defaults.text.provider,
          preference.textModel ?? loadedCatalog.defaults.text.model,
        ),
      );
      setImageModel(
        pickModalityModel(
          loadedCatalog,
          'image',
          preference.imageProvider ?? loadedCatalog.defaults.image.provider,
          preference.imageModel ?? loadedCatalog.defaults.image.model,
        ),
      );
      setTtsModel(
        pickFromList(
          loadedCatalog.tts.gemini.models,
          preference.ttsModel ?? loadedCatalog.defaults.tts.model,
          loadedCatalog.defaults.tts.model,
        ),
      );
      setTtsVoice(
        pickFromList(
          loadedCatalog.tts.gemini.voices,
          preference.ttsVoice ?? loadedCatalog.defaults.tts.voice,
          loadedCatalog.defaults.tts.voice,
        ),
      );
      setTtsLanguage(
        pickFromList(
          loadedCatalog.tts.gemini.languages,
          preference.ttsLanguage ?? loadedCatalog.defaults.tts.language,
          loadedCatalog.defaults.tts.language,
        ),
      );
      setStatus(null);
    } catch (error) {
      setStatus({ type: 'error', message: describeError(error) });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleRetry = async () => {
    try {
      const loadedCatalog = await getModelCatalog();

      setCatalog(loadedCatalog);
      setTextModel((current) =>
        pickModalityModel(
          loadedCatalog,
          'text',
          textProvider,
          current,
        ),
      );
      setImageModel((current) =>
        pickModalityModel(
          loadedCatalog,
          'image',
          imageProvider,
          current,
        ),
      );
      setTtsModel((current) =>
        pickFromList(
          loadedCatalog.tts.gemini.models,
          current,
          loadedCatalog.defaults.tts.model,
        ),
      );
      setTtsVoice((current) =>
        pickFromList(
          loadedCatalog.tts.gemini.voices,
          current,
          loadedCatalog.defaults.tts.voice,
        ),
      );
      setTtsLanguage((current) =>
        pickFromList(
          loadedCatalog.tts.gemini.languages,
          current,
          loadedCatalog.defaults.tts.language,
        ),
      );
      setStatus(null);
    } catch (error) {
      setStatus({ type: 'error', message: describeError(error) });
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSaving || !catalog) return;

    setIsSaving(true);

    try {
      const preference: ModelPreference = {
        textProvider,
        textModel,
        imageProvider,
        imageModel,
        ttsModel,
        ttsVoice,
        ttsLanguage,
      };
      const saved = await saveModelPreference(preference);

      setTextProvider(saved.textProvider ?? textProvider);
      setTextModel(saved.textModel ?? textModel);
      setImageProvider(saved.imageProvider ?? imageProvider);
      setImageModel(saved.imageModel ?? imageModel);
      setTtsModel(saved.ttsModel ?? ttsModel);
      setTtsVoice(saved.ttsVoice ?? ttsVoice);
      setTtsLanguage(saved.ttsLanguage ?? ttsLanguage);
      setStatus({ type: 'success', message: t('models.saved') });
    } catch (error) {
      setStatus({ type: 'error', message: describeError(error) });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRestoreDefaults = () => {
    if (!catalog) return;

    setTextProvider(catalog.defaults.text.provider);
    setTextModel(catalog.defaults.text.model);
    setImageProvider(catalog.defaults.image.provider);
    setImageModel(catalog.defaults.image.model);
    setTtsModel(catalog.defaults.tts.model);
    setTtsVoice(catalog.defaults.tts.voice);
    setTtsLanguage(catalog.defaults.tts.language);
    setStatus(null);
  };

  const handleTextProviderChange = (next: AiProvider) => {
    setTextProvider(next);
    if (catalog) {
      setTextModel((current) =>
        pickModalityModel(catalog, 'text', next, current),
      );
    }
  };

  const handleImageProviderChange = (next: AiProvider) => {
    setImageProvider(next);
    if (catalog) {
      setImageModel((current) =>
        pickModalityModel(catalog, 'image', next, current),
      );
    }
  };

  const geminiAvailability = catalog?.providers.gemini.availability;
  const geminiListFailed = geminiAvailability === 'list_failed';
  const geminiReason = geminiAvailability
    ? availabilityReason(geminiAvailability)
    : null;
  const geminiReady = geminiAvailability === 'ready';

  const textAvailability = catalog?.providers[textProvider].availability;
  const textReason = textAvailability
    ? availabilityReason(textAvailability)
    : null;
  const textReady = textAvailability === 'ready';
  const textModels = catalog?.text[textProvider] ?? [];

  const imageAvailability = catalog?.providers[imageProvider].availability;
  const imageReason = imageAvailability
    ? availabilityReason(imageAvailability)
    : null;
  const imageReady = imageAvailability === 'ready';
  const imageModels = catalog?.image[imageProvider] ?? [];

  const tts = catalog?.tts.gemini;

  return (
    <section aria-label={t('models.title')} className="max-w-2xl space-y-6">
      <div className="p-5 bg-surface-dark rounded-2xl border border-border-accent">
        <h2 className="text-lg font-bold mb-2 flex items-center gap-2">
          <span className="material-symbols-outlined text-primary">tune</span>
          {t('models.title')}
        </h2>
        <p className="text-sm text-gray-400">{t('models.hint')}</p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-5 bg-surface-dark rounded-2xl border border-border-accent space-y-4"
      >
        {isLoading ? (
          <p className="text-gray-400">{t('models.loading')}</p>
        ) : catalog ? (
          <>
            {geminiListFailed && (
              <div className="space-y-2">
                <p
                  role="status"
                  aria-live="polite"
                  className="min-h-11 flex items-center text-red-400 font-medium"
                >
                  {t('models.geminiListFailed')}
                </p>
                <button
                  type="button"
                  onClick={() => void handleRetry()}
                  disabled={isSaving}
                  className="min-h-11 min-w-11 px-6 bg-white/5 hover:bg-white/10 disabled:opacity-50 rounded-xl font-bold transition-colors"
                >
                  {t('models.retry')}
                </button>
              </div>
            )}

            <div className="space-y-2">
              <label className="block font-bold" htmlFor="ai-text-provider">
                {t('models.providerLabel', {
                  modality: t('models.textModality'),
                })}
              </label>
              <select
                id="ai-text-provider"
                value={textProvider}
                onChange={(event) =>
                  handleTextProviderChange(event.target.value as AiProvider)
                }
                disabled={isSaving}
                className="w-full min-h-11 bg-background-dark border border-border-accent rounded-xl px-4 py-3 text-white focus:border-primary focus:outline-none disabled:opacity-50"
              >
                {PROVIDERS.map((provider) => {
                  const availability =
                    catalog.providers[provider].availability;
                  const reason = availabilityReason(availability);

                  return (
                    <option
                      key={provider}
                      value={provider}
                      disabled={availability !== 'ready'}
                    >
                      {optionLabel(providerLabel(provider), reason)}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="space-y-2">
              <label className="block font-bold" htmlFor="ai-text-model">
                {t('models.textLabel')}
              </label>
              <select
                id="ai-text-model"
                value={textModel}
                onChange={(event) => setTextModel(event.target.value)}
                disabled={isSaving || !textReady}
                className="w-full min-h-11 bg-background-dark border border-border-accent rounded-xl px-4 py-3 text-white focus:border-primary focus:outline-none disabled:opacity-50"
              >
                {textModels.map((model) => (
                  <option key={model} value={model} disabled={!textReady}>
                    {optionLabel(model, textReady ? null : textReason)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className="block font-bold" htmlFor="ai-image-provider">
                {t('models.providerLabel', {
                  modality: t('models.imageModality'),
                })}
              </label>
              <select
                id="ai-image-provider"
                value={imageProvider}
                onChange={(event) =>
                  handleImageProviderChange(event.target.value as AiProvider)
                }
                disabled={isSaving}
                className="w-full min-h-11 bg-background-dark border border-border-accent rounded-xl px-4 py-3 text-white focus:border-primary focus:outline-none disabled:opacity-50"
              >
                {PROVIDERS.map((provider) => {
                  const availability =
                    catalog.providers[provider].availability;
                  const reason = availabilityReason(availability);

                  return (
                    <option
                      key={provider}
                      value={provider}
                      disabled={availability !== 'ready'}
                    >
                      {optionLabel(providerLabel(provider), reason)}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="space-y-2">
              <label className="block font-bold" htmlFor="ai-image-model">
                {t('models.imageLabel')}
              </label>
              <select
                id="ai-image-model"
                value={imageModel}
                onChange={(event) => setImageModel(event.target.value)}
                disabled={isSaving || !imageReady}
                className="w-full min-h-11 bg-background-dark border border-border-accent rounded-xl px-4 py-3 text-white focus:border-primary focus:outline-none disabled:opacity-50"
              >
                {imageModels.map((model) => (
                  <option key={model} value={model} disabled={!imageReady}>
                    {optionLabel(model, imageReady ? null : imageReason)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className="block font-bold" htmlFor="ai-tts-model">
                {t('models.ttsModelLabel')}
              </label>
              <select
                id="ai-tts-model"
                value={ttsModel}
                onChange={(event) => setTtsModel(event.target.value)}
                disabled={isSaving || !geminiReady}
                className="w-full min-h-11 bg-background-dark border border-border-accent rounded-xl px-4 py-3 text-white focus:border-primary focus:outline-none disabled:opacity-50"
              >
                {(tts?.models ?? []).map((model) => (
                  <option key={model} value={model} disabled={!geminiReady}>
                    {optionLabel(model, geminiReady ? null : geminiReason)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className="block font-bold" htmlFor="ai-tts-voice">
                {t('models.ttsVoiceLabel')}
              </label>
              <select
                id="ai-tts-voice"
                value={ttsVoice}
                onChange={(event) => setTtsVoice(event.target.value)}
                disabled={isSaving}
                className="w-full min-h-11 bg-background-dark border border-border-accent rounded-xl px-4 py-3 text-white focus:border-primary focus:outline-none disabled:opacity-50"
              >
                {(tts?.voices ?? []).map((voice) => (
                  <option key={voice} value={voice}>
                    {voice}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className="block font-bold" htmlFor="ai-tts-language">
                {t('models.ttsLanguageLabel')}
              </label>
              <select
                id="ai-tts-language"
                value={ttsLanguage}
                onChange={(event) => setTtsLanguage(event.target.value)}
                disabled={isSaving}
                className="w-full min-h-11 bg-background-dark border border-border-accent rounded-xl px-4 py-3 text-white focus:border-primary focus:outline-none disabled:opacity-50"
              >
                {(tts?.languages ?? []).map((language) => (
                  <option key={language} value={language}>
                    {language}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={isSaving}
                className="min-h-11 min-w-11 px-6 bg-primary hover:bg-primary/80 disabled:opacity-50 rounded-xl font-bold transition-colors"
              >
                {t('models.save')}
              </button>
              <button
                type="button"
                onClick={handleRestoreDefaults}
                disabled={isSaving}
                className="min-h-11 min-w-11 px-6 bg-white/5 hover:bg-white/10 disabled:opacity-50 rounded-xl font-bold transition-colors"
              >
                {t('models.restoreDefaults')}
              </button>
            </div>
          </>
        ) : null}
      </form>

      {status && (
        <p
          role="status"
          aria-live="polite"
          className={`font-medium ${status.type === 'success' ? 'text-green-400' : 'text-red-400'}`}
        >
          {status.message}
        </p>
      )}
    </section>
  );
};

function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'UNAUTHORIZED') return t('models.signInRequired');
    if (error.code === 'INVALID_MODEL') return t('models.invalidModel');
    if (error.code === 'INVALID_PROVIDER') return t('models.invalidProvider');
    if (error.code === 'PROVIDER_DISABLED') return t('models.providerDisabled');
    if (error.code === 'CATALOG_UNAVAILABLE') {
      return t('models.catalogUnavailable');
    }

    return messageForErrorCode(error.code);
  }

  if (error instanceof NetworkError) return MESSAGES.errors.network;

  return t('models.error');
}

export default AiModelPanel;
