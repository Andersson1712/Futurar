import type {
  ModelSelectionService,
  ResolvedModel,
} from './model-selection.service';
import { RoutingImageGenerator } from './routing-image.generator';

function build(resolved: ResolvedModel) {
  const modelSelection = {
    resolveModel: jest.fn().mockResolvedValue(resolved),
  } as unknown as ModelSelectionService;
  const gemini = {
    generate: jest.fn().mockResolvedValue({ data: Buffer.from('g') }),
  };
  const openRouter = {
    generate: jest.fn().mockResolvedValue({ data: Buffer.from('o') }),
  };
  const routing = new RoutingImageGenerator(
    modelSelection,
    gemini as never,
    openRouter as never,
  );

  return { routing, modelSelection, gemini, openRouter };
}

describe('RoutingImageGenerator (SPEC-036 D7)', () => {
  it('dispatches to the Gemini adapter with the resolved model', async () => {
    const { routing, gemini, openRouter } = build({
      provider: 'gemini',
      model: 'gemini-3.1-flash-image',
    });

    const result = await routing.generate({
      prompt: 'Un castillo',
      tenantId: 'teacher-1',
      vertical: 'book',
    });

    expect(result.data.equals(Buffer.from('g'))).toBe(true);
    expect(gemini.generate).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'gemini-3.1-flash-image' }),
    );
    expect(openRouter.generate).not.toHaveBeenCalled();
  });

  it('dispatches to the OpenRouter adapter with the resolved model', async () => {
    const { routing, gemini, openRouter } = build({
      provider: 'openrouter',
      model: 'qwen/qwen-image-3-pro',
    });

    const result = await routing.generate({
      prompt: 'Un castillo',
      tenantId: 'teacher-1',
      vertical: 'design',
    });

    expect(result.data.equals(Buffer.from('o'))).toBe(true);
    expect(openRouter.generate).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'qwen/qwen-image-3-pro' }),
    );
    expect(gemini.generate).not.toHaveBeenCalled();
  });
});
