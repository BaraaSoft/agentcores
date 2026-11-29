import { DEFAULT_LOCAL_BASE_URL, DEFAULT_MODEL_PROVIDER, MODEL_PROVIDER_INFO, MODEL_PROVIDERS, type ModelProvider } from '@agentcores/agent-core';
import * as p from '@clack/prompts';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { networkInterfaces, totalmem } from 'node:os';
import pc from 'picocolors';
import { runningPid, startBackend, stopBackend, waitUntilReady } from './backend-process';
import { composeDown, composeStatus, composeUp, ensureDocker } from './docker';
import { EnvFile, missingKeys, useHostedExecution, useLocalExecution, useProviderEverywhere } from './env-file';
import { DEFAULT_LOCAL_MODEL, findLocalModel, LOCAL_MODELS } from './local-models';
import { ensureModelRunner, ensureServed, modelRunnerIsRunning, pullModel, unloadModels } from './model-runner';
import { BACKEND_PORT, DASHBOARD_URL, HOME, HOME_FILES } from './paths';
import { ensurePermissions, terminalName } from './permissions';
import { ensureMac, migrate, prepareHome } from './setup';
import { openPath, succeeds } from './shell';
import { box, CliError, command, link } from './ui';

/** Runs one step behind a spinner. The spinner turns red when the step fails, and the error goes up. */
async function step<T>(label: string, done: string, work: () => Promise<T> | T): Promise<T> {
  const spin = p.spinner();
  spin.start(label);
  try {
    const result = await work();
    spin.stop(done);
    return result;
  } catch (error) {
    spin.error(label);
    throw error;
  }
}

function cancelled<T>(value: T | symbol): value is symbol {
  if (!p.isCancel(value)) return false;
  p.cancel('Stopped. Nothing else changed.');
  process.exit(130);
}

/** Asks for the API keys that `.env` needs and does not have yet. */
async function ensureApiKeys(env: EnvFile, created: boolean): Promise<void> {
  if (created) {
    const provider = await p.select<ModelProvider>({
      message: 'Which models should AgentCores.AI use?',
      options: MODEL_PROVIDERS.map((value) => {
        const { label, defaultModelIds } = MODEL_PROVIDER_INFO[value];
        const models = `${defaultModelIds.reasoning} plans, ${defaultModelIds.execution} works on the screen`;
        return { value, label, hint: value === DEFAULT_MODEL_PROVIDER ? `recommended: ${models}` : models };
      }),
    });
    if (cancelled(provider)) return;
    env.set(useProviderEverywhere(provider));
  }
  for (const key of missingKeys(env.read())) {
    if (!process.stdin.isTTY) {
      throw new CliError(`${key} is missing`, [`Set ${key} in ${HOME_FILES.env}, then run the command again.`]);
    }
    const value = await p.password({
      message: `Paste your ${key} (the input stays hidden)`,
      validate: (text) => (text?.trim() ? undefined : 'AgentCores.AI needs this key to run.'),
    });
    if (cancelled(value)) return;
    env.set({ [key]: value.trim() });
  }
}

export async function init(): Promise<void> {
  const retry = 'npx agentcores init';
  p.intro(pc.inverse(' AgentCores.AI setup '));
  ensureMac();
  ensureDocker(retry);
  p.log.success('macOS, Node.js, and Docker are ready.');

  const env = prepareHome();
  const created = env.createIfMissing();
  p.log.info(created ? `Created your settings in ${HOME_FILES.env}` : `Kept your settings in ${HOME_FILES.env}`);

  if (runningPid() !== null) await step('Stopping the running backend', 'Stopped the running backend', stopBackend);
  await step('Stopping the old containers', 'Stopped the old containers', composeDown);
  await step('Starting Postgres and Redis', 'Postgres and Redis are running', composeUp);
  await step('Applying the database migrations', 'The database is up to date', () => migrate(env));

  await ensureApiKeys(env, created);
  ensurePermissions({ prompt: true, retry });
  p.log.success(`${terminalName()} has Accessibility and Screen Recording.`);

  p.outro('Setup is done.');
  console.log(box('success', 'AgentCores.AI is ready', [`Start it with ${command('npx agentcores up')}`]));
}

export async function up(): Promise<void> {
  const retry = 'npx agentcores up';
  p.intro(pc.inverse(' AgentCores.AI '));
  ensureMac();
  const env = new EnvFile(HOME_FILES.env);
  if (!env.exists()) {
    throw new CliError('AgentCores.AI is not set up yet', [`Run ${command('npx agentcores init')} first.`]);
  }
  const missing = missingKeys(env.read());
  if (missing.length > 0) {
    throw new CliError(`${missing.join(' and ')} is missing`, [
      `Run ${command('npx agentcores init')}, or set it in ${HOME_FILES.env}.`,
    ]);
  }
  ensurePermissions({ prompt: false, retry });

  const pid = runningPid();
  if (pid !== null) {
    openPath(DASHBOARD_URL);
    p.outro('It already runs.');
    console.log(runningBox(pid));
    return;
  }

  ensureDocker(retry);
  prepareHome();
  await step('Starting Postgres and Redis', 'Postgres and Redis are running', composeUp);
  await step('Checking the database', 'The database is up to date', () => migrate(env));
  const started = await step('Starting the backend', 'The backend is running', async () => {
    const newPid = await startBackend();
    await waitUntilReady(newPid);
    return newPid;
  });
  openPath(DASHBOARD_URL);
  p.outro('Opened the dashboard in your browser.');
  console.log(runningBox(started));
}

/** The Mac's address on the local network, so another device on the same Wi-Fi can open the dashboard. */
function networkUrl(): string | null {
  const address = Object.values(networkInterfaces())
    .flat()
    .find((entry) => entry?.family === 'IPv4' && !entry.internal);
  return address ? `http://${address.address}:${BACKEND_PORT}` : null;
}

function runningBox(pid: number): string {
  const lanUrl = networkUrl();
  return box('success', 'AgentCores.AI is running', [
    `Dashboard   ${link(DASHBOARD_URL)}`,
    ...(lanUrl ? [`On Wi-Fi    ${link(lanUrl)}  (another laptop or a phone)`] : []),
    `Logs        ${command('npx agentcores logs')}`,
    `Stop        ${command('npx agentcores down')}`,
    '',
    pc.dim(`It runs in the background (process ${pid}), so you can close this terminal.`),
  ]);
}

/** The memory a 7 GB model needs beside macOS, Docker, the backend, and a browser. */
const COMFORTABLE_GIGABYTES = 24;

/**
 * True when `pnpm llm:local` runs this from a clone of the repo, where the settings live in the repo's `.env`
 * and the restart is `pnpm dev:start`. The published CLI never sets it.
 */
const inRepo = (): boolean => process.env.AGENTCORES_DEV === '1';

/**
 * Moves the screen work to a model on this Mac, or back to the cloud with `--off`. Claude keeps the planning
 * and the judgement either way, so this only changes what looks at the screen.
 */
export async function local(args: readonly string[]): Promise<void> {
  const retry = 'npx agentcores local';
  p.intro(pc.inverse(' AgentCores.AI local model '));
  ensureMac();
  const env = new EnvFile(HOME_FILES.env);
  if (!env.exists()) {
    throw new CliError('AgentCores.AI is not set up yet', [
      inRepo()
        ? `There is no ${HOME_FILES.env}. Copy ${command('.env.example')} to it first.`
        : `Run ${command('npx agentcores init')} first.`,
    ]);
  }

  if (args.includes('--off')) return turnLocalOff(env);

  const model = await chooseLocalModel(args[0]);
  if (model === null) return;
  ensureDocker(retry);
  ensureModelRunner(retry);
  warnAboutMemory(model.gigabytes);

  p.log.info(`Downloading ${model.reference}. The first time takes a few minutes.`);
  await pullModel(model.reference);
  const baseUrl = env.read().get('EXECUTION_BASE_URL') || DEFAULT_LOCAL_BASE_URL;
  const served = await step('Checking the model server', 'The model server answers', () =>
    ensureServed(model.reference, baseUrl),
  );
  env.set(useLocalExecution(served, baseUrl));

  p.outro('The screen work now runs on this Mac.');
  console.log(
    box('success', 'The local model is ready', [
      `Model       ${served}`,
      `Server      ${link(baseUrl)}`,
      `Planning    still ${MODEL_PROVIDER_INFO.anthropic.defaultModelIds.reasoning}, so the work keeps its quality`,
      '',
      `Restart     ${inRepo() ? command('pnpm dev:start') : `${command('npx agentcores down')} then ${command('npx agentcores up')}`}`,
      `Go back     ${command(inRepo() ? 'pnpm llm:local --off' : 'npx agentcores local --off')}`,
    ]),
  );
}

/** The model the arguments name, or a picker when they name none. Returns null when the user cancels. */
async function chooseLocalModel(value: string | undefined): Promise<ReturnType<typeof findLocalModel>> {
  if (value !== undefined) {
    const named = findLocalModel(value);
    if (named !== null) return named;
    throw new CliError(`There is no local model called "${value}"`, [
      'Pick one of these, or pass a full Docker reference such as ai/qwen3.5:4b-q8_0.',
      '',
      ...LOCAL_MODELS.map((model) => `  ${model.name.padEnd(12)} ${model.summary}`),
    ]);
  }
  if (!process.stdin.isTTY) return DEFAULT_LOCAL_MODEL;
  const picked = await p.select({
    message: 'Which model should work on the screen?',
    options: LOCAL_MODELS.map((model) => ({
      value: model.reference,
      label: `${model.name} (${model.gigabytes} GB)`,
      hint: model.summary,
    })),
  });
  return cancelled(picked) ? null : findLocalModel(picked);
}

function warnAboutMemory(gigabytes: number): void {
  const total = Math.round(totalmem() / 1024 ** 3);
  if (gigabytes === 0 || total >= COMFORTABLE_GIGABYTES) return;
  p.log.warn(
    `This Mac has ${total} GB of memory, and the model needs about ${gigabytes} GB of it. ` +
      'Expect it to be slow, and close what you can.',
  );
}

async function turnLocalOff(env: EnvFile): Promise<void> {
  if (modelRunnerIsRunning()) {
    const unloaded = await step('Freeing the model memory', 'The model memory is free', unloadModels);
    if (!unloaded) p.log.info('No model was loaded.');
  }
  env.set(useHostedExecution(DEFAULT_MODEL_PROVIDER));
  p.outro('The screen work runs on Claude again.');
  console.log(
    box('info', 'The weights stay on this Mac', [
      `Switch back with ${command(inRepo() ? 'pnpm llm:local' : 'npx agentcores local')}, with no new download.`,
      `Delete them with ${command('docker model rm <model>')}.`,
    ]),
  );
}

export async function down(): Promise<void> {
  p.intro(pc.inverse(' AgentCores.AI '));
  const stopped = await step('Stopping the backend', 'The backend is stopped', stopBackend);
  if (!stopped) p.log.info('The backend was not running.');
  if (existsSync(HOME_FILES.compose) && succeeds('docker', ['info'])) {
    await step('Stopping Postgres and Redis', 'Postgres and Redis are stopped', composeDown);
    if (runsLocalModel() && modelRunnerIsRunning()) {
      await step('Freeing the model memory', 'The model memory is free', unloadModels);
    }
  } else {
    p.log.info('Docker is not running, so there are no containers to stop.');
  }
  p.outro(`Stopped. Your data stays in ${HOME}.`);
}

/** True when `.env` puts the screen work on a model this Mac serves, so `down` has memory to free. */
function runsLocalModel(): boolean {
  const env = new EnvFile(HOME_FILES.env);
  return env.exists() && env.read().get('EXECUTION_PROVIDER') === 'local';
}

export async function status(): Promise<void> {
  const pid = runningPid();
  console.log(pid === null ? `Backend    ${pc.dim('stopped')}` : `Backend    ${pc.green('running')} at ${link(DASHBOARD_URL)} (process ${pid})`);
  if (existsSync(HOME_FILES.compose) && succeeds('docker', ['info'])) {
    console.log(`\n${await composeStatus()}`);
  } else {
    console.log(`Docker     ${pc.dim('not running')}`);
  }
}

/** Opens the home folder in Finder, so the owner can reach the screenshots, the settings, and the log. */
export function open(): void {
  if (!existsSync(HOME)) {
    throw new CliError('AgentCores.AI is not set up yet', [`Run ${command('npx agentcores init')} first.`]);
  }
  openPath(HOME);
  console.log(`Opened ${link(HOME)} in Finder.\n`);
  console.log(pc.dim('  temp/         the screenshots of the work, one folder per Job'));
  console.log(pc.dim('  .env          your settings and API keys'));
  console.log(pc.dim('  backend.log   the backend log'));
  console.log(pc.dim('  data/         the Postgres and Redis files'));
}

export function logs(): void {
  if (!existsSync(HOME_FILES.log)) {
    throw new CliError('There is no log yet', [`Start AgentCores.AI with ${command('npx agentcores up')} first.`]);
  }
  spawn('tail', ['-n', '100', '-f', HOME_FILES.log], { stdio: 'inherit' });
}