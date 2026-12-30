import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Modality,
  createPartFromBase64,
  createPartFromText,
  createUserContent,
} from '@google/genai';
import { AiProviderError, toProviderError } from '../../ai.errors';
import {
  ImageGenerationRequest,
  ImageGenerationResult,
  ImageGeneratorPort,
} from '../../domain/ports/image-generator.port';
import { GeminiClientProvider } from './gemini-client.provider';
import { GEMINI_DEFAULTS, resolveGeminiConfigValue } from './gemini.config';

@Injectable()
export class GeminiImageAdapter implements ImageGeneratorPort {
  readonly supportsReferenceImages = true;

  constructor(
    private readonly clientProvider: GeminiClientProvider,
    private readonly configService: ConfigService,
  ) {}

  async generate(
    request: ImageGenerationRequest,
  ): Promise<ImageGenerationResult> {
    const client = await this.clientProvider.getClient(request.tenantId);
    const model =
      request.model?.trim() ||
      resolveGeminiConfigValue(
        this.configService,
        'AI_MODEL_IMAGE',
        GEMINI_DEFAULTS.imageModel,
      );

    const reference = request.referenceImages?.[0];

    try {
      const response = await client.models.generateContent({
        model,
        contents: reference
          ? createUserContent([
              createPartFromText(request.prompt),
              createPartFromBase64(
                reference.data.toString('base64'),
                reference.mimeType,
              ),
            ])
          : request.prompt,
        config: {
          responseModalities: [Modality.TEXT, Modality.IMAGE],
          imageConfig: {
            aspectRatio: request.aspectRatio,
            imageSize: request.imageSize,
          },
        },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const inlineData = parts.find(
        (part) => part.inlineData?.data,
      )?.inlineData;

      if (!inlineData?.data) {
        throw new AiProviderError(
          'CONTENT_BLOCKED',
          'Gemini returned no image content',
        );
      }

      return {
        data: Buffer.from(inlineData.data, 'base64'),
        mimeType: inlineData.mimeType ?? 'image/png',
        model,
        referenceApplied: Boolean(reference),
      };
    } catch (error) {
      throw toProviderError(error);
    }
  }
}
