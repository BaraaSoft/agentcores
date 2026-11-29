import { DEFAULT_LOCAL_MODEL, findLocalModel, LOCAL_MODELS } from '../local-models';
import { servesModel } from '../model-runner';

describe('servesModel', () => {
  it('matches the registry name Docker Model Runner reports', () => {
    expect(servesModel('docker.io/ai/qwen3.5:9b-q4_K_XL', 'ai/qwen3.5:9b-q4_K_XL')).toBe(true);
  });

  it('matches a bare id', () => {
    expect(servesModel('ai/qwen3.5:9b-q4_K_XL', 'ai/qwen3.5:9b-q4_K_XL')).toBe(true);
  });

  it('does not match a different tag of the same model', () => {
    expect(servesModel('docker.io/ai/qwen3.5:4b-q8_0', 'ai/qwen3.5:9b-q4_K_XL')).toBe(false);
  });
});

describe('findLocalModel', () => {
  it('takes a short name', () => {
    expect(findLocalModel('qwen')).toEqual(DEFAULT_LOCAL_MODEL);
  });

  it('takes the full reference of a model it knows', () => {
    expect(findLocalModel(DEFAULT_LOCAL_MODEL.reference)).toEqual(DEFAULT_LOCAL_MODEL);
  });

  it('takes a Docker reference it has never seen', () => {
    expect(findLocalModel('ai/holo2:8b-q4')).toEqual({
      name: 'ai/holo2:8b-q4',
      reference: 'ai/holo2:8b-q4',
      gigabytes: 0,
      summary: 'A model you named yourself.',
    });
  });

  it('refuses a word that is neither a name nor a reference', () => {
    expect(findLocalModel('kimi')).toBeNull();
  });
});

describe('LOCAL_MODELS', () => {
  it('matches the execution default of the local provider', () => {
    expect(DEFAULT_LOCAL_MODEL.reference).toBe('ai/qwen3.5:9b-q4_K_XL');
  });

  it('gives every model a unique name and a size', () => {
    expect(new Set(LOCAL_MODELS.map((model) => model.name)).size).toBe(LOCAL_MODELS.length);
    expect(LOCAL_MODELS.every((model) => model.gigabytes > 0)).toBe(true);
  });
});
