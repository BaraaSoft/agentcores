import type { ExecutionProvider, ExecutionResult, ExecutionTask, Screenshot } from '@agentcores/agent-core';
import type OpenAI from 'openai';
import { ActionExecutor } from '../actions/action-executor';
import type { ActionOutcome } from '../actions/action-outcome';
import { ActionRefusedError } from '../actions/action-refused.error';
import { ComputerTools, type ComputerToolSchema } from '../computer-use/computer-tools';
import { buildSystemPrompt, buildTaskPrompt, LAST_TURN_NOTE } from '../computer-use/execution.prompts';
import type { ExecutionTurn } from '../computer-use/types/execution-turn';
import type { Size } from '../driver/types/size';
import { DisplayGeometry } from '../geometry/display-geometry';
import { normalizeLooseReport } from '../task-report/normalize-loose-report';
import { TASK_REPORT_TOOL } from '../task-report/task-report-tool';
import { redactSecrets } from '../utils/redact-secrets';
import type { LocalComputerUseComponents } from './local-computer-use-components';
import type { LocalComputerUseOptions } from './local-computer-use-options';
import { type CapturedScreen, type ConversationLimits, LocalConversation, type ScreenImage } from './local-conversation';

type ToolCallMessage = OpenAI.Chat.Completions.ChatCompletionMessageToolCall;
type FunctionCall = OpenAI.Chat.Completions.ChatCompletionMessageFunctionToolCall;
type ToolMessage = OpenAI.Chat.Completions.ChatCompletionToolMessageParam;

/** How many times a turn without a tool call is answered with a nudge before the task ends without a report. */
const MAX_NUDGES = 2;
/**
 * What the screenshot history may cost one request, under the two caps a local server imposes.
 *
 * The byte cap is the request body: Docker Model Runner rejects anything over 10 MiB with `400 request too
 * large`, so the budget sits well under that to leave room for the text and the tools.
 *
 * The count is the context window. A server charges a flat rate per picture, whatever its size, and refuses a
 * prompt larger than its window rather than trimming it. Against a 16k window charging about 1,100 tokens a
 * picture, six leaves room for the reply, the preamble, and thirty turns of text.
 */
const LIMITS: ConversationLimits = { screenshots: 6, screenshotBytes: 6 * 1024 * 1024 };

/** How an older screenshot is shrunk: half the width, and JPEG rather than PNG. Together that is about 20x. */
const HISTORY_IMAGE = { quality: 60, scale: 0.5 };

const NUDGE =
  'Every turn must call a tool. If the instruction is finished, or you are blocked, call submit_task_report alone now; otherwise take your next action.';
const REPORT_WITH_ACTIONS =
  'Report not accepted: it was sent together with computer actions. Check their outcome with a screenshot, then call submit_task_report alone.';
const SKIPPED = 'Skipped, because an earlier action in this turn failed.';
const DECLINED = 'This action was declined by the safety policy. Choose another way.';
/** Answers a tool call that took a picture, since the picture itself cannot travel in a tool message. */
const IMAGE_FOLLOWS = 'Taken. The image is in the message that follows this one.';
/** The label on the view the loop takes by itself, to tell it apart from one the model asked for. */
const CURRENT_SCREEN = 'The screen now:';

/**
 * The execution layer on a model the owner runs themselves, through any OpenAI-compatible server. It runs the
 * same loop as the Muse provider (screenshot → model → actions, repeated) on the same ActionExecutor, guard,
 * prompts, and report parser, so a local model is a setting rather than a second way of working.
 *
 * Two things differ from the Muse loop, and both come from Chat Completions rather than from the model. A tool
 * message carries no image, so a picture follows its tool result in a user message. And tool arguments arrive as
 * a JSON string, so a model that writes malformed JSON is answered with an error instead of ending the task.
 *
 * A third difference comes from the models themselves. A small local model does not reliably ask for the screen,
 * and it drives the Mac blind when nobody gives it one, so this loop takes the screenshot instead of waiting to
 * be asked: once before the first turn, and again after any turn whose own actions returned no picture.
 */
export class LocalComputerUseProvider implements ExecutionProvider {
  constructor(
    private readonly components: LocalComputerUseComponents,
    private readonly options: LocalComputerUseOptions,
  ) {}

  /**
   * Executes the instruction end to end. Stops when the model calls `submit_task_report` alone, `task.maxSteps`
   * turns have run, the model stops calling tools, or `signal` aborts (which returns a failed result).
   * Missing macOS permissions and server errors are thrown, so the backend's Task processor can fail or escalate.
   */
  async runTask(task: ExecutionTask, signal?: AbortSignal): Promise<ExecutionResult> {
    await this.assertPermissions();
    const geometry = await this.measureGeometry();
    const { screenshotSize } = geometry;
    const desk: TaskDesk = {
      tools: new ComputerTools(
        screenshotSize,
        this.components.desktop.pointer.maxClickCount >= 3,
        this.options.dialect.toScreenshotPoint,
      ),
      executor: new ActionExecutor(this.components.desktop, geometry, this.options.settleDelayMs),
    };
    const system = `${this.options.dialect.systemPreamble(screenshotSize)}
${buildSystemPrompt({ date: new Date(), maxSteps: task.maxSteps })}`;
    const conversation = new LocalConversation(system, buildTaskPrompt(task), LIMITS, (image) => this.shrink(image));
    const definitions = [...desk.tools.schemas(), TASK_REPORT_SCHEMA].map(asFunctionTool);
    const secrets = task.credentials === null ? [] : [task.credentials.password];

    const opening = await this.captureScreen(geometry);
    if (opening !== null) await conversation.addScreen(opening);

    let stepsTaken = 0;
    let nudges = 0;
    let lastMessage: OpenAI.Chat.Completions.ChatCompletionMessage | null = null;
    let report: unknown = null;
    try {
      while (stepsTaken < task.maxSteps && report === null) {
        const completion = await this.components.client.chat.completions.create(
          {
            model: this.options.modelId,
            max_tokens: this.options.maxTokens,
            messages: [...conversation.messages],
            tools: definitions,
            ...this.thinkingParams(),
          },
          { signal },
        );
        const message = completion.choices[0]?.message;
        if (message === undefined) throw new Error(`${this.options.dialect.name} returned no reply.`);
        stepsTaken += 1;
        lastMessage = message;
        this.options.onTurn?.(this.turnOf(stepsTaken, message, completion.usage, secrets));
        conversation.addModelTurn(message);

        const calls = (message.tool_calls ?? []).filter(isFunctionCall);
        if (calls.length === 0) {
          if (nudges >= MAX_NUDGES) break;
          nudges += 1;
          conversation.addUserText(NUDGE);
          continue;
        }
        report = this.reportOf(calls, stepsTaken === task.maxSteps);
        if (report === null) {
          const { results, screens } = await this.perform(calls, desk, signal);
          const seen = screens.length > 0 ? screens : await this.currentScreen(geometry);
          await conversation.addToolResults(results, seen, stepsTaken === task.maxSteps - 1 ? LAST_TURN_NOTE : undefined);
        }
      }
    } catch (error) {
      if (signal?.aborted) return this.cancelled(stepsTaken);
      throw error;
    }

    const state = this.components.reportParser.parse({
      report: report === null ? null : normalizeLooseReport(report),
      finalText: lastMessage?.content ?? null,
      isStoppedAtStepLimit: report === null && (lastMessage?.tool_calls?.length ?? 0) > 0,
      secrets,
    });
    if (task.returnsScreenshot !== true) return { ...state, stepsTaken };
    const finalScreenshot = await this.captureFinalScreen(geometry);
    return finalScreenshot === null ? { ...state, stepsTaken } : { ...state, stepsTaken, finalScreenshot };
  }

  /**
   * How a request switches the model's thinking off. Qwen reasons before every answer unless its chat template
   * is told otherwise, and llama.cpp takes that instruction through `chat_template_kwargs`. No OpenAI field
   * covers it, so the parameter is cast in. A server that does not know the field ignores it.
   */
  private thinkingParams(): Record<string, unknown> {
    return this.options.isThinkingEnabled ? {} : { chat_template_kwargs: { enable_thinking: false } };
  }

  /** Runs one turn's calls in order. After the first failure, the rest are skipped, since they assumed it worked. */
  private async perform(
    calls: readonly FunctionCall[],
    desk: TaskDesk,
    signal?: AbortSignal,
  ): Promise<{ results: ToolMessage[]; screens: CapturedScreen[] }> {
    const results: ToolMessage[] = [];
    const screens: CapturedScreen[] = [];
    let hasFailed = false;
    for (const call of calls) {
      if (hasFailed) {
        results.push(errorResult(call, SKIPPED));
        continue;
      }
      const outcome = await this.performOne(call, desk, signal);
      hasFailed = outcome.isError;
      results.push(outcome.result);
      if (outcome.screen !== null) screens.push(outcome.screen);
    }
    return { results, screens };
  }

  private async performOne(call: FunctionCall, desk: TaskDesk, signal?: AbortSignal): Promise<PerformedCall> {
    const { tools, executor } = desk;
    const { name } = call.function;
    if (name === TASK_REPORT_SCHEMA.name) return failed(call, REPORT_WITH_ACTIONS);
    let input: unknown;
    try {
      input = call.function.arguments === '' ? {} : JSON.parse(call.function.arguments);
    } catch {
      return failed(call, `The arguments of ${name} were not valid JSON. Send them again as a JSON object.`);
    }
    try {
      const toolCall = tools.toToolCall(name, input);
      if (!(await this.components.guard.allows(toolCall))) return failed(call, DECLINED);
      return this.outcomeResult(call, await executor.perform(toolCall, signal));
    } catch (error) {
      if (signal?.aborted) throw error;
      if (error instanceof ActionRefusedError) return failed(call, error.message);
      // Desktop errors can carry local paths and command output; the model only needs to know it failed.
      return failed(call, `The ${name} action failed on the desktop. Take a screenshot to see the current state.`);
    }
  }

  private outcomeResult(call: FunctionCall, outcome: ActionOutcome): PerformedCall {
    switch (outcome.kind) {
      case 'image':
        return {
          result: textResult(call, IMAGE_FOLLOWS),
          screen: {
            label: `The image from your ${call.function.name} call:`,
            mediaType: outcome.image.mediaType,
            base64: outcome.image.data.toString('base64'),
          },
          isError: false,
        };
      case 'cursor':
        return { result: textResult(call, `[${outcome.position.x}, ${outcome.position.y}]`), screen: null, isError: false };
      case 'done':
        return { result: textResult(call, 'Done.'), screen: null, isError: false };
    }
  }

  /**
   * The report arguments when the turn's only tool call is `submit_task_report`; otherwise null. On the last turn
   * a report sent with actions counts too, and the actions are skipped, since no later turn could report them.
   */
  private reportOf(calls: readonly FunctionCall[], isLastTurn: boolean): unknown {
    const reports = calls.filter((call) => call.function.name === TASK_REPORT_SCHEMA.name);
    if (reports.length === 0) return null;
    if (calls.length > 1 && !isLastTurn) return null;
    try {
      return JSON.parse(reports[0].function.arguments);
    } catch {
      return null;
    }
  }

  private cancelled(stepsTaken: number): ExecutionResult {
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

  /** The pixel spaces for one task, measured from the display right now. */
  private async measureGeometry(): Promise<DisplayGeometry> {
    return DisplayGeometry.fit(await this.components.desktop.pointer.getDisplaySize(), this.options.maxScreenshotSize);
  }

  /**
   * The view the loop adds after a turn that took no picture of its own, so the model always sees what its
   * actions did. An empty list when the capture fails: the model still has the tool results and can ask.
   */
  private async currentScreen(geometry: DisplayGeometry): Promise<CapturedScreen[]> {
    const screen = await this.captureScreen(geometry);
    return screen === null ? [] : [screen];
  }

  /** The screen right now, or null when the capture fails, so no single failed picture ends a task. */
  private async captureScreen(geometry: DisplayGeometry): Promise<CapturedScreen | null> {
    const screen = await this.captureFinalScreen(geometry);
    return screen === null ? null : { label: CURRENT_SCREEN, ...screen };
  }

  /** The screen as the task ended. A failed capture returns null, so a finished task is never lost for want of its picture. */
  private async captureFinalScreen(geometry: DisplayGeometry): Promise<Screenshot | null> {
    const { screen, images } = this.components.desktop;
    try {
      const image = await images.resize(await screen.capture(), geometry.screenshotSize);
      return { mediaType: image.mediaType, base64: image.data.toString('base64') };
    } catch {
      return null;
    }
  }

  /**
   * Shrinks one screenshot that the conversation no longer shows as the current screen. A failed re-encode
   * returns the picture unchanged, since a larger history is better than a lost one.
   */
  private async shrink(image: ScreenImage): Promise<ScreenImage> {
    try {
      const data = await this.components.desktop.images.toJpeg(
        { data: Buffer.from(image.base64, 'base64'), mediaType: 'image/png' },
        HISTORY_IMAGE,
      );
      return { mediaType: 'image/jpeg', base64: data.toString('base64') };
    } catch {
      return image;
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

  private turnOf(
    turn: number,
    message: OpenAI.Chat.Completions.ChatCompletionMessage,
    usage: OpenAI.Completions.CompletionUsage | undefined,
    secrets: readonly string[],
  ): ExecutionTurn {
    const toolCalls = (message.tool_calls ?? [])
      .filter(isFunctionCall)
      .map((call) => redactSecrets(`${call.function.name} ${call.function.arguments}`, secrets));
    return {
      turn,
      text: redactSecrets(message.content ?? '', secrets),
      toolCalls,
      usage: {
        inputTokens: usage?.prompt_tokens ?? 0,
        outputTokens: usage?.completion_tokens ?? 0,
        cacheReadTokens: usage?.prompt_tokens_details?.cached_tokens ?? 0,
        cacheWriteTokens: 0,
        clearedTokens: 0,
      },
    };
  }
}

interface PerformedCall {
  readonly result: ToolMessage;
  readonly screen: CapturedScreen | null;
  readonly isError: boolean;
}

/** What one task's tool calls act on: built once in `runTask`, then passed down unchanged. */
interface TaskDesk {
  readonly tools: ComputerTools;
  readonly executor: ActionExecutor;
}

/**
 * `submit_task_report` with the same name, description, and schema the Claude loop sends. `strict` is left out:
 * no local server enforces it, so the loop repairs and checks the report itself.
 */
const { name, description, input_schema } = TASK_REPORT_TOOL as unknown as {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
};
const TASK_REPORT_SCHEMA: ComputerToolSchema = { name, description, parameters: input_schema };

const asFunctionTool = ({ name, description, parameters }: ComputerToolSchema): OpenAI.Chat.Completions.ChatCompletionTool => ({
  type: 'function',
  function: { name, description, parameters },
});

function isFunctionCall(call: ToolCallMessage): call is FunctionCall {
  return call.type === 'function';
}

function textResult(call: FunctionCall, content: string): ToolMessage {
  return { role: 'tool', tool_call_id: call.id, content };
}

function failed(call: FunctionCall, content: string): PerformedCall {
  return { result: textResult(call, content), screen: null, isError: true };
}

function errorResult(call: FunctionCall, content: string): ToolMessage {
  return textResult(call, content);
}
