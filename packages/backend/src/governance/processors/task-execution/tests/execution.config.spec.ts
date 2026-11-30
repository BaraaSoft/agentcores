import { executionConfig } from '../execution.config';

const EXECUTION_ENV = [
  'EXECUTION_PROVIDER',
  'EXECUTION_MODEL_ID',
  'EXECUTION_BASE_URL',
  'EXECUTION_THINKING',
  'EXECUTION_CONTEXT_SIZE',
  'ANTHROPIC_API_KEY',
  'META_API_KEY',
  'SCREENSHOT_MAX_WIDTH',
  'SCREENSHOT_MAX_HEIGHT',
];

describe('executionConfig', () => {
  const env = { ...process.env };

  afterEach(() => {
    process.env = { ...env };
  });

  function load(overrides: Record<string, string>) {
    process.env = { ...env };
    for (const name of EXECUTION_ENV) delete process.env[name];
    Object.assign(process.env, overrides);
    return executionConfig();
  }

  it('runs Claude with the Anthropic key by default', () => {
    expect(load({ ANTHROPIC_API_KEY: 'anthropic-key' })).toEqual({
      providerName: 'anthropic',
      apiKey: 'anthropic-key',
      baseUrl: 'http://localhost:12434/engines/v1',
      modelId: 'claude-sonnet-5-5',
      isThinkingEnabled: false,
      contextSize: undefined,
      maxScreenshotWidth: 1280,
      maxScreenshotHeight: 800,
    });
  });

  it('takes the local server context window from the env, and leaves it to the provider when unset', () => {
    expect(load({ EXECUTION_PROVIDER: 'local', EXECUTION_CONTEXT_SIZE: '32768' })).toMatchObject({ contextSize: 32_768 });
    expect(load({ EXECUTION_PROVIDER: 'local' }).contextSize).toBeUndefined();
  });

  it('lets the owner turn the local model thinking back on', () => {
    expect(load({ EXECUTION_PROVIDER: 'local', EXECUTION_THINKING: 'on' })).toMatchObject({ isThinkingEnabled: true });
    expect(load({ EXECUTION_PROVIDER: 'local', EXECUTION_THINKING: 'ON' })).toMatchObject({ isThinkingEnabled: true });
    expect(load({ EXECUTION_PROVIDER: 'local', EXECUTION_THINKING: 'off' })).toMatchObject({ isThinkingEnabled: false });
    expect(load({ EXECUTION_PROVIDER: 'local' })).toMatchObject({ isThinkingEnabled: false });
  });

  it('runs Muse Wonder with the Meta key, and needs no Anthropic key', () => {
    expect(load({ EXECUTION_PROVIDER: 'muse', META_API_KEY: 'meta-key' })).toMatchObject({
      providerName: 'muse',
      apiKey: 'meta-key',
      modelId: 'muse-wonder-1.0',
    });
  });

  it('takes the model and the screenshot size from the env', () => {
    expect(
      load({
        ANTHROPIC_API_KEY: 'key',
        EXECUTION_MODEL_ID: 'claude-haiku-5-5',
        SCREENSHOT_MAX_WIDTH: '1024',
        SCREENSHOT_MAX_HEIGHT: '640',
      }),
    ).toMatchObject({ modelId: 'claude-haiku-5-5', maxScreenshotWidth: 1024, maxScreenshotHeight: 640 });
  });

  it('names the missing key of the chosen provider', () => {
    expect(() => load({ EXECUTION_PROVIDER: 'muse', ANTHROPIC_API_KEY: 'key' })).toThrow(
      'META_API_KEY is not set, but EXECUTION_PROVIDER is muse',
    );
  });

  it('runs a local model with no key, at the server the env names', () => {
    expect(load({ EXECUTION_PROVIDER: 'local', EXECUTION_BASE_URL: 'http://localhost:1234/v1' })).toMatchObject({
      providerName: 'local',
      apiKey: '',
      baseUrl: 'http://localhost:1234/v1',
      modelId: 'ai/qwen3.5:9b-q4_K_XL',
    });
  });

  it('refuses an unknown provider', () => {
    expect(() => load({ EXECUTION_PROVIDER: 'openai' })).toThrow(
      'EXECUTION_PROVIDER must be one of anthropic, muse, local, not "openai"',
    );
  });
});
