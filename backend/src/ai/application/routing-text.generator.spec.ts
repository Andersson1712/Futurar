import type {
  ModelSelectionService,
  ResolvedModel,
} from './model-selection.service';
import { RoutingTextGenerator } from './routing-text.generator';

function build(resolved: ResolvedModel) {
  const resolveModel = jest.fn().mockResolvedValue(resolved);
  const modelSelection = {
    resolveModel,
  } as unknown as ModelSelectionService;
  const gemini = { generate: jest.fn().mockResolvedValue({ text: 'gemini' }) };
  const openRouter = {
    generate: jest.fn().mockResolvedValue({ text: 'openrouter' }),
  };
  const routing = new RoutingTextGenerator(
    modelSelection,
    gemini as never,
    openRouter as never,
  );

  return { routing, resolveModel, gemini, openRouter };
}

describe('RoutingTextGenerator (SPEC-036 D7)', () => {
  it('dispatches to the Gemini adapter with the resolved model', async () => {
    const { routing, gemini, openRouter } = build({
      provider: 'gemini',
      model: 'gemini-3.8-flash',
    });

    const result = await routing.generate({
      prompt: 'Hola',
      tenantId: 'teacher-1',
      vertical: 'book',
    });

    expect(result).toEqual({ text: 'gemini' });
    expect(gemini.generate).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: 'Hola',
        tenantId: 'teacher-1',
        vertical: 'book',
        model: 'gemini-3.8-flash',
      }),
    );
    expect(openRouter.generate).not.toHaveBeenCalled();
  });

  it('dispatches to the OpenRouter adapter with the resolved model', async () => {
    const { routing, gemini, openRouter } = build({
      provider: 'openrouter',
      model: 'google/gemini-3.8-flash',
    });

    const result = await routing.generate({
      prompt: 'Hola',
      tenantId: 'teacher-1',
      vertical: 'design',
    });

    expect(result).toEqual({ text: 'openrouter' });
    expect(openRouter.generate).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'google/gemini-3.8-flash' }),
    );
    expect(gemini.generate).not.toHaveBeenCalled();
  });

  it('defaults the vertical to book when absent', async () => {
    const { routing, resolveModel } = build({
      provider: 'gemini',
      model: 'gemini-3.8-flash',
    });

    await routing.generate({ prompt: 'Hola', tenantId: 'teacher-1' });

    expect(resolveModel).toHaveBeenCalledWith('teacher-1', 'book', 'text');
  });
});
