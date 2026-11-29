import { DEFAULT_LOCAL_BASE_URL } from '@agentcores/agent-core';
import { spawn } from 'node:child_process';
import { lastLines, run, succeeds } from './shell';
import { CliError, command, link } from './ui';

const DOCKER_SETTINGS = 'https://docs.docker.com/ai/model-runner/';

/** True when the Docker Model Runner plugin is installed and serving. */
export function modelRunnerIsRunning(): boolean {
  return succeeds('docker', ['model', 'status']);
}

/** Stops with a clear box when Docker Model Runner is missing or switched off. */
export function ensureModelRunner(retry: string): void {
  if (!succeeds('docker', ['model', 'version'])) {
    throw new CliError('Your Docker does not have Model Runner', [
      'Model Runner serves the local model, and it ships with recent Docker Desktop.',
      '',
      `1. Update Docker Desktop: ${link('https://www.docker.com/products/docker-desktop')}`,
      `2. Run ${command(retry)} again.`,
    ]);
  }
  if (!modelRunnerIsRunning()) {
    throw new CliError('Docker Model Runner is installed, but it is switched off', [
      'It runs the model on this Mac, outside the containers, so the model can use the GPU.',
      '',
      `1. Turn it on: ${command('docker desktop enable model-runner')}`,
      '   Or open Docker Desktop, then Settings, then AI, then "Enable Docker Model Runner".',
      `2. Run ${command(retry)} again.`,
      '',
      `More: ${link(DOCKER_SETTINGS)}`,
    ]);
  }
}

/**
 * Downloads the model, with Docker's own progress on screen. The first pull of a 7 GB model takes minutes,
 * so this inherits stdio instead of hiding the output behind a spinner.
 */
export function pullModel(reference: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', ['model', 'pull', reference], { stdio: 'inherit' });
    child.on('error', (error) => reject(new CliError('Docker could not start the download', [error.message])));
    child.on('close', (code) => {
      if (code === 0) return resolve();
      reject(
        new CliError(`Docker could not download ${reference}`, [
          'Check the name and your connection, then try again.',
          '',
          `See what you already have with ${command('docker model list')}.`,
        ]),
      );
    });
  });
}

/** The models the server offers right now, by id. An unreachable server returns an empty list. */
export async function servedModels(baseUrl: string = DEFAULT_LOCAL_BASE_URL): Promise<string[]> {
  try {
    const response = await fetch(`${baseUrl}/models`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return [];
    const body = (await response.json()) as { data?: { id?: string }[] };
    return (body.data ?? []).flatMap((entry) => (entry.id === undefined ? [] : [entry.id]));
  } catch {
    return [];
  }
}

/**
 * Docker Model Runner lists a model under its registry name, `docker.io/ai/qwen3.5:9b-q4_K_XL`, but it takes
 * either form in a request. So an id matches when it ends with the reference the user gave.
 */
export const servesModel = (id: string, reference: string): boolean => id === reference || id.endsWith(`/${reference}`);

/** Checks that the server answers and offers `reference`, and returns the exact id the server uses for it. */
export async function ensureServed(reference: string, baseUrl: string): Promise<string> {
  const models = await servedModels(baseUrl);
  if (models.length === 0) {
    throw new CliError('The model server did not answer', [
      `AgentCores.AI expected an OpenAI-compatible server at ${link(baseUrl)}.`,
      '',
      `1. Check Model Runner with ${command('docker model status')}.`,
      `2. Try the model by hand with ${command(`docker model run ${reference} "hello"`)}.`,
    ]);
  }
  const served = models.find((id) => servesModel(id, reference));
  if (served !== undefined) return served;
  throw new CliError(`The server does not offer ${reference}`, [
    'It answered, but that model is not among the ones it serves:',
    '',
    ...models.slice(0, 8).map((id) => `  ${id}`),
  ]);
}

/** Frees the memory a loaded model holds. The weights stay on disk, so the next run needs no download. */
export async function unloadModels(): Promise<boolean> {
  const result = await run('docker', ['model', 'unload', '--all']);
  if (!result.ok && /no running models|not running/i.test(result.output)) return false;
  if (!result.ok) throw new CliError('Docker could not unload the model', ['Docker said:', '', ...lastLines(result.output)]);
  return true;
}
