import {
  defaultEnv,
  missingKeys,
  parseEnv,
  providersInUse,
  setEnvValues,
  useHostedExecution,
  useLocalExecution,
  useProviderEverywhere,
} from '../env-file';

describe('setEnvValues', () => {
  it('changes a key in place and keeps the comments', () => {
    const text = '# keys\nANTHROPIC_API_KEY=\nPORT=3088\n';

    expect(setEnvValues(text, { ANTHROPIC_API_KEY: 'sk-1' })).toBe('# keys\nANTHROPIC_API_KEY=sk-1\nPORT=3088\n');
  });

  it('adds a key that the text does not have', () => {
    expect(setEnvValues('PORT=3088', { META_API_KEY: 'm-1' })).toBe('PORT=3088\nMETA_API_KEY=m-1\n');
  });

  it('keeps a value that contains = and special characters', () => {
    const text = setEnvValues('KEY=\n', { KEY: 'a=b&c$d' });

    expect(parseEnv(text).get('KEY')).toBe('a=b&c$d');
  });
});

describe('missingKeys', () => {
  it('asks for the Anthropic key with the default settings', () => {
    expect(missingKeys(parseEnv(defaultEnv()))).toEqual(['ANTHROPIC_API_KEY']);
  });

  it('asks for the Meta key when every layer uses Muse', () => {
    const text = setEnvValues(defaultEnv(), useProviderEverywhere('muse'));

    expect(providersInUse(parseEnv(text))).toEqual(['muse']);
    expect(missingKeys(parseEnv(text))).toEqual(['META_API_KEY']);
  });

  it('asks for nothing when the key is set', () => {
    const text = setEnvValues(defaultEnv(), { ANTHROPIC_API_KEY: 'sk-1' });

    expect(missingKeys(parseEnv(text))).toEqual([]);
  });

  it('still asks for the reasoning key when execution runs a local model', () => {
    const text = setEnvValues(defaultEnv(), { EXECUTION_PROVIDER: 'local' });

    expect(providersInUse(parseEnv(text))).toEqual(['anthropic', 'local']);
    expect(missingKeys(parseEnv(text))).toEqual(['ANTHROPIC_API_KEY']);
  });

  it('asks for no key of its own once the local model serves execution', () => {
    const text = setEnvValues(defaultEnv(), { EXECUTION_PROVIDER: 'local', ANTHROPIC_API_KEY: 'sk-1' });

    expect(missingKeys(parseEnv(text))).toEqual([]);
  });
});

describe('useLocalExecution', () => {
  it('moves only the screen work, and leaves the reasoning levels alone', () => {
    const text = setEnvValues(defaultEnv(), useLocalExecution('ai/qwen3.5:9b-q4_K_XL'));
    const values = parseEnv(text);

    expect(values.get('EXECUTION_PROVIDER')).toBe('local');
    expect(values.get('EXECUTION_MODEL_ID')).toBe('ai/qwen3.5:9b-q4_K_XL');
    expect(values.get('EXECUTION_BASE_URL')).toBe('http://localhost:12434/engines/v1');
    expect(values.get('REASONING_TASK_PROVIDER')).toBe('anthropic');
  });

  it('forgets the local model when the screen work goes back to a hosted provider', () => {
    const local = setEnvValues(defaultEnv(), useLocalExecution('ai/qwen3.5:9b-q4_K_XL'));
    const values = parseEnv(setEnvValues(local, useHostedExecution('anthropic')));

    expect(values.get('EXECUTION_PROVIDER')).toBe('anthropic');
    expect(values.get('EXECUTION_MODEL_ID')).toBe('');
  });
});

describe('defaultEnv', () => {
  it('writes a new random admin password each time', () => {
    const first = parseEnv(defaultEnv()).get('ADMIN_PASSWORD');

    expect(first).toHaveLength(16);
    expect(first).not.toBe(parseEnv(defaultEnv()).get('ADMIN_PASSWORD'));
  });
});
