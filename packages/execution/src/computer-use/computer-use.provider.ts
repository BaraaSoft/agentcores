import type { ExecutionProvider, ExecutionResult, ExecutionTask, Screenshot } from '@agentcores/agent-core';
import type Anthropic from '@anthropic-ai/sdk';
import type { BetaContextManagementConfig, BetaMessage } from '@anthropic-ai/sdk/resources/beta';
import { ActionExecutor } from '../actions/action-executor';
import { AnthropicComputerToolset } from '../anthropic/anthropic-computer-toolset';
import { TASK_REPORT_TOOL } from '../task-report/task-report-tool';
import { DisplayGeometry } from '../geometry/display-geometry';
import { redactSecrets } from '../utils/redact-secrets';
import type { ComputerUseComponents } from './computer-use-components';
import type { ComputerUseOptions } from './computer-use-options';
import { buildSystemPrompt, buildTaskPrompt, LAST_TURN_NOTE } from './execution.prompts';
import { turnUsageOf } from './turn-usage';
import type { ExecutionTurn } from './types/execution-turn';

type ToolRunner = ReturnType<Anthropic['beta']['messages']['toolRunner']>;

type ContextEdits = NonNullable<BetaContextManagementConfig['edits']>;

/** Opts the request into `context_management`, which the API ignores without it. */
const CONTEXT_MANAGEMENT_BETA = 'context-management-2025-06-27';

/**
 * How the API trims a task's conversation on the server, so our history stays whole and only the prompt shrinks.
 *
 * Screenshots are the whole cost: one is about 1,365 tokens, against about 30 for the click that followed it.
 * So we clear tool results, which drops the old pictures, and keep everything that carries meaning. The model
 * still sees every action it took, because `clear_tool_inputs` defaults to false, and it keeps its thinking.
 *
 * `keep` counts tool uses, not screenshots. At roughly three tool calls per turn, 30 leaves about nine screens.
 * `clear_at_least` stops small clears: each one invalidates the cached prefix, so a clear has to be worth it.
 */
const CONTEXT_EDITS: ContextEdits = [
  { type: 'clear_thinking_20251015', keep: 'all' },
  {
    type: 'clear_tool_uses_20250919',
    trigger: { type: 'input_tokens', value: 30_000 },
    keep: { type: 'tool_uses', value: 30 },
    clear_at_least: { type: 'input_tokens', value: 10_000 },
  },
];

/**
 * The execution layer. Runs one mechanical instruction through Anthropic's computer-use
 * tool runner (screenshot → model → actions, repeated) and returns a compressed text summary, plus
 * the final screen when the task asks for it.
 *
 * Each task gets a fresh conversation, a fresh toolset, and a pixel geometry fixed for its duration.
 */
export class ComputerUseProvider implements ExecutionProvider {
  constructor(
    private readonly components: ComputerUseComponents,
    private readonly options: ComputerUseOptions,
  ) {}

  /**
   * Executes the instruction end to end. Stops when the model calls `submit_task_report` (done, blocked, or failed),
   * `task.maxSteps` model turns have run, or `signal` aborts (which returns a failed result).
   * The account password, when supplied, is redacted from everything returned.
   * Missing macOS permissions and API errors are thrown, so the backend's Task processor can fail or escalate the Task.
   */
  async runTask(task: ExecutionTask, signal?: AbortSignal): Promise<ExecutionResult> {
    await this.assertPermissions();
    const geometry = await this.measureGeometry();
    const toolset = this.createToolset(geometry);

    const secrets = task.credentials === null ? [] : [task.credentials.password];
    let stepsTaken = 0;
    let lastMessage: BetaMessage | null = null;
    let report: unknown = null;
    try {
      const runner = this.components.client.beta.messages.toolRunner(
        {
          model: this.options.modelId,
          max_tokens: this.options.maxTokens,
          system: buildSystemPrompt({ date: new Date(), maxSteps: task.maxSteps }),
          tools: [toolset, TASK_REPORT_TOOL],
          messages: [{ role: 'user', content: buildTaskPrompt(task) }],
          max_iterations: task.maxSteps,
          betas: [CONTEXT_MANAGEMENT_BETA],
          cache_control: { type: 'ephemeral' },
          context_management: { edits: CONTEXT_EDITS },
        },
        { signal },
      );
      for await (const message of runner) {
        stepsTaken += 1;
        lastMessage = message;
        this.options.onTurn?.(this.turnOf(stepsTaken, message, secrets));
        report = this.reportOf(message, stepsTaken === task.maxSteps);
        if (report !== null) {
          break;
        }
        if (stepsTaken === task.maxSteps - 1) await this.addLastTurnNote(runner, message, signal);
      }
    } catch (error) {
      if (signal?.aborted) {
        return {
          status: 'failed',
          summary: 'Cancelled before the instruction finished.',
          locationPath: '',
          locationDetails: '',
          blocker: null,
          stepsTaken,
          metricReadings: {},
        };
      }
      throw error;
    } finally {
      await toolset.close();
    }

    const state = this.components.reportParser.parse({
      report,
      finalText: lastMessage === null ? null : this.textOf(lastMessage),
      isStoppedAtStepLimit: lastMessage?.stop_reason === 'tool_use',
      secrets,
    });
    if (task.returnsScreenshot !== true) return { ...state, stepsTaken };
    const finalScreenshot = await this.captureFinalScreen(geometry);
    return finalScreenshot === null ? { ...state, stepsTaken } : { ...state, stepsTaken, finalScreenshot };
  }

  /** The pixel spaces for one task, measured from the display right now. */
  private async measureGeometry(): Promise<DisplayGeometry> {
    return DisplayGeometry.fit(await this.components.desktop.pointer.getDisplaySize(), this.options.maxScreenshotSize);
  }

  /** Builds this task's toolset around its geometry. */
  private createToolset(geometry: DisplayGeometry): AnthropicComputerToolset {
    const { desktop, guard } = this.components;
    const executor = new ActionExecutor(desktop, geometry, this.options.settleDelayMs);
    return new AnthropicComputerToolset(executor, guard, desktop.pointer.maxClickCount >= 3);
  }

  /**
   * The screen as the task ended, at the task's screenshot size. A failed capture returns null rather
   * than throwing, so a finished task is never lost for want of its picture.
   */
  private async captureFinalScreen(geometry: DisplayGeometry): Promise<Screenshot | null> {
    const { screen, images } = this.components.desktop;
    try {
      const image = await images.resize(await screen.capture(), geometry.screenshotSize);
      return { mediaType: image.mediaType, base64: image.data.toString('base64') };
    } catch {
      return null;
    }
  }

  /** Fails closed: without both macOS permissions, captures are blank and input is silently dropped. */
  private async assertPermissions(): Promise<void> {
    const { canControlInput, canCaptureScreen } = await this.components.desktop.checkPermissions();
    if (!canControlInput || !canCaptureScreen) {
      throw new Error(
        `Desktop permissions missing (Accessibility: ${canControlInput}, Screen Recording: ${canCaptureScreen}). ` +
          'Grant them to the Node process, e.g. with `pnpm --filter @agentcores/execution check:desktop`.',
      );
    }
  }

  /**
   * The report input when the message's only tool call is `submit_task_report`; otherwise null. On the last turn a
   * report sent with actions counts too, and the actions are skipped, since no later turn could report them.
   */
  private reportOf(message: BetaMessage, isLastTurn: boolean): unknown {
    const toolUses = message.content.filter((block) => block.type === 'tool_use');
    const reports = toolUses.filter((block) => block.name === TASK_REPORT_TOOL.name);
    if (reports.length === 0) return null;
    return toolUses.length === 1 || isLastTurn ? reports[0].input : null;
  }

  /**
   * Runs this turn's tools and puts their results in the history with `LAST_TURN_NOTE` after them. The runner sees
   * the changed history, so it does not add the results a second time.
   */
  private async addLastTurnNote(runner: ToolRunner, message: BetaMessage, signal?: AbortSignal): Promise<void> {
    const toolResponse = await runner.generateToolResponse(signal);
    if (toolResponse === null || typeof toolResponse.content === 'string') return;
    runner.pushMessages(
      { role: 'assistant', content: message.content },
      { role: 'user', content: [...toolResponse.content, { type: 'text', text: LAST_TURN_NOTE }] },
    );
  }

  private turnOf(turn: number, message: BetaMessage, secrets: readonly string[]): ExecutionTurn {
    const toolCalls = message.content.flatMap((block) =>
      block.type === 'tool_use' ? [redactSecrets(`${block.name} ${JSON.stringify(block.input)}`, secrets)] : [],
    );
    return { turn, text: redactSecrets(this.textOf(message), secrets), toolCalls, usage: turnUsageOf(message) };
  }

  private textOf(message: BetaMessage): string {
    return message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');
  }
}
