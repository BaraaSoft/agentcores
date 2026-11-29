import type { ExecutionTask } from '@agentcores/agent-core';
import type Anthropic from '@anthropic-ai/sdk';
import type { BetaContentBlock, BetaMessage } from '@anthropic-ai/sdk/resources/beta';
import { PermissiveActionGuard } from '../../actions/permissive-action-guard';
import type { TaskReport } from '../../task-report/task-report.schema';
import { TaskReportParser } from '../../task-report/task-report-parser';
import { FakeDesktopDriver } from '../../driver/testing/fake-desktop-driver';
import { ComputerUseProvider } from '../computer-use.provider';
import type { ExecutionTurn } from '../types/execution-turn';

/** What the API reports for every mocked reply, and what `turnUsageOf` should make of it. */
const reportedUsage = { input_tokens: 120, output_tokens: 30, cache_read_input_tokens: 4_000, cache_creation_input_tokens: 0 };
const turnUsage = { inputTokens: 120, outputTokens: 30, cacheReadTokens: 4_000, cacheWriteTokens: 0, clearedTokens: 0 };

const message = (stopReason: BetaMessage['stop_reason'], content: Partial<BetaContentBlock>[]): BetaMessage =>
  ({ role: 'assistant', stop_reason: stopReason, content, usage: reportedUsage }) as unknown as BetaMessage;

const text = (value: string): Partial<BetaContentBlock> => ({ type: 'text', text: value });

const toolUse = (name: string, input: unknown): Partial<BetaContentBlock> => ({ type: 'tool_use', id: name, name, input });

const reportCall = (report: TaskReport, ...others: Partial<BetaContentBlock>[]): BetaMessage =>
  message('tool_use', [text('Reporting.'), ...others, toolUse('submit_task_report', report)]);

/**
 * A client whose tool runner yields `messages` and records the request it was given. Its tool responses answer
 * every call with "Done.", and the messages pushed into the runner go to `pushed`.
 */
const fakeClient = (messages: BetaMessage[], requests: unknown[], pushed: unknown[] = []): Anthropic =>
  ({
    beta: {
      messages: {
        toolRunner: (params: unknown) => {
          requests.push(params);
          let current: BetaMessage | undefined;
          return {
            async *[Symbol.asyncIterator]() {
              for (current of messages) yield current;
            },
            generateToolResponse: async () => ({
              role: 'user',
              content: (current?.content ?? []).flatMap((block) =>
                block.type === 'tool_use' ? [{ type: 'tool_result', tool_use_id: block.id, content: 'Done.' }] : [],
              ),
            }),
            pushMessages: (...added: unknown[]) => pushed.push(...added),
          };
        },
      },
    },
  }) as unknown as Anthropic;

describe('ComputerUseProvider', () => {
  const task: ExecutionTask = {
    taskId: 't1',
    instruction: 'Upvote the top post.',
    context: 'Subreddit: r/AICompanion',
    maxSteps: 10,
    credentials: null,
  };
  const options = {
    modelId: 'claude-sonnet-5-5',
    maxTokens: 1024,
    maxScreenshotSize: { width: 1280, height: 800 },
    settleDelayMs: 0,
    onTurn: null,
  };
  const done: TaskReport = {
    status: 'done',
    summary: 'Top post upvoted.',
    locationPath: 'reddit.com/r/AICompanion/comments/abc123',
    locationDetails: '',
    blocker: null,
    metricReadings: [{ name: 'upvotes', value: 42 }],
  };

  const createProvider = (desktop: FakeDesktopDriver, messages: BetaMessage[], requests: unknown[] = [], pushed: unknown[] = []) =>
    new ComputerUseProvider(
      { client: fakeClient(messages, requests, pushed), desktop, guard: new PermissiveActionGuard(), reportParser: new TaskReportParser() },
      options,
    );

  it('returns the submitted report and the number of model turns', async () => {
    const requests: unknown[] = [];
    const provider = createProvider(
      new FakeDesktopDriver(),
      [message('tool_use', [text('Taking a screenshot.'), toolUse('computer', {})]), reportCall(done)],
      requests,
    );

    const result = await provider.runTask(task);

    expect(result).toEqual({
      status: 'done',
      summary: 'Top post upvoted.',
      locationPath: 'reddit.com/r/AICompanion/comments/abc123',
      locationDetails: '',
      blocker: null,
      stepsTaken: 2,
      metricReadings: { upvotes: 42 },
    });
    expect(requests[0]).toMatchObject({
      model: 'claude-sonnet-5-5',
      max_iterations: 10,
      tools: [expect.anything(), { name: 'submit_task_report', strict: true }],
    });
    expect(JSON.stringify(requests[0])).toContain('Upvote the top post.');
    expect(JSON.stringify(requests[0])).not.toContain('robot_credentials>\\nusername');
  });

  it('asks the API to cache the prompt and to clear old tool results', async () => {
    const requests: unknown[] = [];
    await createProvider(new FakeDesktopDriver(), [reportCall(done)], requests).runTask(task);

    expect(requests[0]).toMatchObject({
      betas: ['context-management-2025-06-27'],
      cache_control: { type: 'ephemeral' },
      context_management: {
        edits: [
          { type: 'clear_thinking_20251015', keep: 'all' },
          { type: 'clear_tool_uses_20250919', keep: { type: 'tool_uses', value: 30 } },
        ],
      },
    });
  });

  it('returns no screenshot unless the task asks for one', async () => {
    const desktop = new FakeDesktopDriver();
    const result = await createProvider(desktop, [reportCall(done)]).runTask(task);

    expect(result.finalScreenshot).toBeUndefined();
    expect(desktop.calls).not.toContain('capture');
  });

  it('captures the final screen at the task screenshot size when the task asks for it', async () => {
    const desktop = new FakeDesktopDriver();
    const result = await createProvider(desktop, [reportCall(done)]).runTask({ ...task, returnsScreenshot: true });

    expect(desktop.calls.slice(-2)).toEqual(['capture', 'resize 1280x800']);
    expect(result.finalScreenshot).toEqual({
      mediaType: 'image/png',
      base64: Buffer.from('resized 1280x800').toString('base64'),
    });
  });

  it('still returns the result when the final capture fails', async () => {
    const desktop = new FakeDesktopDriver();
    jest.spyOn(desktop.screen, 'capture').mockRejectedValueOnce(new Error('display asleep'));

    const result = await createProvider(desktop, [reportCall(done)]).runTask({ ...task, returnsScreenshot: true });

    expect(result).toMatchObject({ status: 'done', summary: 'Top post upvoted.' });
    expect(result.finalScreenshot).toBeUndefined();
  });

  it('stops the loop at the report', async () => {
    const provider = createProvider(new FakeDesktopDriver(), [reportCall(done), message('end_turn', [text('Anything else?')])]);
    expect(await provider.runTask(task)).toMatchObject({ status: 'done', stepsTaken: 1 });
  });

  it('keeps going when the report comes with other actions in the same turn', async () => {
    const provider = createProvider(new FakeDesktopDriver(), [
      reportCall(done, toolUse('computer', {})),
      reportCall({ ...done, summary: 'Confirmed after a screenshot.' }),
    ]);
    expect(await provider.runTask(task)).toMatchObject({ summary: 'Confirmed after a screenshot.', stepsTaken: 2 });
  });

  it('passes credentials to the model and redacts the password from the result', async () => {
    const requests: unknown[] = [];
    const provider = createProvider(
      new FakeDesktopDriver(),
      [
        reportCall({
          status: 'blocked',
          summary: 'Signed in with s3cret-pass, then a code was asked.',
          locationPath: 'reddit.com/login',
          locationDetails: '',
          blocker: { kind: 'verification_code', detail: 'Email code prompt.' },
          metricReadings: [],
        }),
      ],
      requests,
    );

    const result = await provider.runTask({
      ...task,
      credentials: { platform: 'reddit.com', username: 'ahe_bot', password: 's3cret-pass' },
    });

    expect(JSON.stringify(requests[0])).toContain('<robot_credentials site=\\"reddit.com\\">');
    expect(result.status).toBe('blocked');
    expect(result.blocker).toEqual({ kind: 'verification_code', detail: 'Email code prompt.' });
    expect(JSON.stringify(result)).not.toContain('s3cret-pass');
  });

  it('reports every turn as redacted text to onTurn', async () => {
    const turns: ExecutionTurn[] = [];
    const provider = new ComputerUseProvider(
      {
        client: fakeClient([message('tool_use', [text('Typing the password.'), toolUse('computer', { text: 's3cret-pass' })]), reportCall(done)], []),
        desktop: new FakeDesktopDriver(),
        guard: new PermissiveActionGuard(),
        reportParser: new TaskReportParser(),
      },
      { ...options, onTurn: (turn) => turns.push(turn) },
    );

    await provider.runTask({ ...task, credentials: { platform: 'reddit.com', username: 'ahe_bot', password: 's3cret-pass' } });

    expect(turns).toEqual([
      { turn: 1, text: 'Typing the password.', toolCalls: ['computer {"text":"[redacted]"}'], usage: turnUsage },
      { turn: 2, text: 'Reporting.', toolCalls: [expect.stringMatching(/^submit_task_report /)], usage: turnUsage },
    ]);
  });

  it('reports failure when the step limit ends the loop', async () => {
    const provider = createProvider(new FakeDesktopDriver(), [message('tool_use', [text('Still scrolling.'), toolUse('computer', {})])]);
    expect(await provider.runTask(task)).toMatchObject({ status: 'failed', stepsTaken: 1 });
  });

  it('asks for a report before the last turn, with the tool results first', async () => {
    const pushed: unknown[] = [];
    const scrolling = () => message('tool_use', [text('Still scrolling.'), toolUse('computer', {})]);
    await createProvider(new FakeDesktopDriver(), [scrolling(), scrolling(), scrolling()], [], pushed).runTask({ ...task, maxSteps: 3 });

    expect(pushed).toEqual([
      { role: 'assistant', content: scrolling().content },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'computer', content: 'Done.' },
          { type: 'text', text: expect.stringContaining('This is your last turn.') },
        ],
      },
    ]);
  });

  it('accepts a report sent with actions on the last turn', async () => {
    const provider = createProvider(new FakeDesktopDriver(), [
      message('tool_use', [toolUse('computer', {})]),
      reportCall({ ...done, status: 'failed', summary: 'Found the file, but did not open it.' }, toolUse('computer', {})),
    ]);
    expect(await provider.runTask({ ...task, maxSteps: 2 })).toMatchObject({
      status: 'failed',
      summary: 'Found the file, but did not open it.',
      stepsTaken: 2,
    });
  });

  it('reports failure when the model ends its turn without a report', async () => {
    const provider = createProvider(new FakeDesktopDriver(), [message('end_turn', [text('All done!')])]);
    expect(await provider.runTask(task)).toMatchObject({ status: 'failed', summary: 'Finished without a task report: All done!' });
  });

  it('refuses to start without macOS permissions', async () => {
    const desktop = new FakeDesktopDriver();
    desktop.permissions = { canControlInput: true, canCaptureScreen: false };
    await expect(createProvider(desktop, []).runTask(task)).rejects.toThrow(/Screen Recording: false/);
  });
});
