import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { Response } from 'express';
import { toAiErrorDto } from '../common/errors/to-ai-error';
import { AiErrorException } from '../common/errors/ai-error.exception';

@Catch(PayloadTooLargeException)
export class ProtagonistUploadFilter implements ExceptionFilter {
  catch(_exception: PayloadTooLargeException, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const error = toAiErrorDto(
      new AiErrorException(
        422,
        'VALIDATION_ERROR',
        'Photo exceeds the maximum allowed size',
      ),
    );

    response.status(error.statusCode).json(error);
  }
}
