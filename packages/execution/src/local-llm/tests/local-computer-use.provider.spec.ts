import type { ExecutionTask } from '@agentcores/agent-core';
import type OpenAI from 'openai';
import type { ActionGuard } from '../../actions/action-guard';
import { PermissiveActionGuard } from '../../actions/permissive-action-guard';
import { FakeDesktopDriver } from '../../driver/testing/fake-desktop-driver';
import { TaskReportParser } from '../../task-report/task-report-parser';
import { QWEN_DIALECT } from '../dialects/qwen.dialect';
import { LocalComputerUseProvider } from '../local-computer-use.provider';

type Request = {
  model: string;
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  tools: { function: { name: string } }[];
  chat_template_kwargs?: { enable_thinking: boolean };
};

let nextId = 0;
const call = (name: string, args: unknown = {}) => ({
  id: `call_${++nextId}`,
  type: 'function' as const,
  function: { name, arguments: JSON.stringify(args) },
});

const turn = (content: string | null, ...tool_calls: ReturnType<typeof call>[]) => ({
  choices: [{ message: { role: 'assistant', content, refusal: null, ...(tool_calls.length > 0 ? { tool_calls } : {}) } }],
  usage: { prompt_tokens: 9_000, completion_tokens: 120 },
});

const report = {
  status: 'done',
  summary: 'Signed in.',
  locationPath: 'portal.acme.test/welcome',
  locationDetails: '',
  blocker: 'null',
  metricReadings: [{ name: 'unread', value: '3' }],
};
const reportTurn = (overrides: Partial<typeof report> = {}, ...others: ReturnType<typeof call>[]) =>
  turn('Reporting.', ...others, call('submit_task_report', { ...report, ...overrides }));

/** A server that answers with `turns` in order and keeps a copy of every request. */
const fakeClient = (turns: unknown[], requests: Request[]) =>
  ({
    chat: {
      completions: {
        create: async (params: Request, options?: { signal?: AbortSignal }) => {
          if (options?.signal?.aborted) throw new Error('aborted');
          requests.push(structuredClone(params));
          const next = turns.shift();
          if (next === undefined) throw new Error('No more scripted turns.');
          return next;
        },
      },
    },
  }) as unknown as OpenAI;

/** The tool messages of one request, in order. */
const toolResultsIn = (request: Request) => request.messages.filter((message) => message.role === 'tool');

describe('LocalComputerUseProvider', () => {
  const task: ExecutionTask = { taskId: 't1', instruction: 'Sign in to the portal.', context: '', maxSteps: 10, credentials: null };
  const options = {
    modelId: 'ai/qwen3.5:9b-q4_K_XL',
    maxTokens: 1024,
    maxScreenshotSize: { width: 1280, height: 800 },
    settleDelayMs: 0,
    onTurn: null,
    dialect: QWEN_DIALECT,
    isThinkingEnabled: false,
    contextSize: 16_384,
  };

  const createProvider = (
    desktop: FakeDesktopDriver,
    turns: unknown[],
    requests: Request[] = [],
    guard: ActionGuard = new PermissiveActionGuard(),
  ) =>
    new LocalComputerUseProvider({ client: fakeClient(turns, requests), desktop, guard, reportParser: new TaskReportParser() }, options);

  it('runs the loop on the desktop and returns the repaired report', async () => {
    const desktop = new FakeDesktopDriver();
    const requests: Request[] = [];
    const provider = createProvider(
      desktop,
      [
        turn('Starting.', call('screenshot')),
        // [500, 500] on the model's 0-1000 grid is the centre: 640,400 of the screenshot, 720,450 of the display.
        turn(null, call('left_click', { coordinate: [500, 500] }), call('type', { text: 'demo@acme.test' }), call('screenshot')),
        reportTurn(),
      ],
      requests,
    );

    const result = await provider.runTask(task);

    expect(result).toEqual({
      status: 'done',
      summary: 'Signed in.',
      locationPath: 'portal.acme.test/welcome',
      locationDetails: '',
      blocker: null,
      metricReadings: { unread: 3 },
      stepsTaken: 3,
    });
    expect(desktop.calls).toEqual([
      // The opening view, taken before the first turn, so the model never acts blind.
      'capture',
      'resize 1280x800',
      'capture',
      'resize 1280x800',
      'moveTo 720,450',
      'click left x1',
      'type demo@acme.test',
      'capture',
      'resize 1280x800',
    ]);
    expect(requests[0].model).toBe('ai/qwen3.5:9b-q4_K_XL');
    expect(requests[0].messages[0]).toMatchObject({ role: 'system', content: expect.stringContaining('Screenshots are 1280x800 pixels') });
    expect(requests[0].tools.map((tool) => tool.function.name)).toEqual(
      expect.arrayContaining(['screenshot', 'left_click', 'submit_task_report']),
    );
  });

  it('answers a screenshot call with text and sends the picture in the next user message', async () => {
    const requests: Request[] = [];
    await createProvider(new FakeDesktopDriver(), [turn(null, call('screenshot')), reportTurn()], requests).runTask(task);

    expect(toolResultsIn(requests[1])).toEqual([
      { role: 'tool', tool_call_id: expect.any(String), content: 'Taken. The image is in the message that follows this one.' },
    ]);
    expect(requests[1].messages.at(-1)).toMatchObject({
      role: 'user',
      content: [
        { type: 'text', text: 'The image from your screenshot call:' },
        { type: 'image_url', image_url: { url: expect.stringContaining('data:image/png;base64,') } },
      ],
    });
    expect(requests[0].messages[0].content).toContain('do not call the tool again only because its tool result held no picture');
  });

  it('switches the model thinking off, since it costs the owner seconds and placed no click better', async () => {
    const requests: Request[] = [];
    await createProvider(new FakeDesktopDriver(), [reportTurn()], requests).runTask(task);

    expect(requests[0].chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it('sends no thinking parameter when the owner turns thinking back on', async () => {
    const requests: Request[] = [];
    const desktop = new FakeDesktopDriver();
    const components = { client: fakeClient([reportTurn()], requests), desktop, guard: new PermissiveActionGuard(), reportParser: new TaskReportParser() };
    await new LocalComputerUseProvider(components, { ...options, isThinkingEnabled: true }).runTask(task);

    expect(requests[0].chat_template_kwargs).toBeUndefined();
  });

  it('shows the screen before the first turn, so the model never chooses its first action blind', async () => {
    const requests: Request[] = [];
    await createProvider(new FakeDesktopDriver(), [reportTurn()], requests).runTask(task);

    expect(requests[0].messages.at(-1)).toMatchObject({
      role: 'user',
      content: [
        { type: 'text', text: 'The screen now:' },
        { type: 'image_url', image_url: { url: expect.stringContaining('data:image/png;base64,') } },
      ],
    });
  });

  it('takes the screen itself after a turn whose actions returned no picture', async () => {
    const requests: Request[] = [];
    await createProvider(new FakeDesktopDriver(), [turn(null, call('left_click', { coordinate: [10, 10] })), reportTurn()], requests).runTask(
      task,
    );

    expect(toolResultsIn(requests[1])).toEqual([{ role: 'tool', tool_call_id: expect.any(String), content: 'Done.' }]);
    expect(requests[1].messages.at(-1)).toMatchObject({
      role: 'user',
      content: [{ type: 'text', text: 'The screen now:' }, { type: 'image_url', image_url: expect.anything() }],
    });
  });

  it('does not add a second picture when the turn already took one', async () => {
    const requests: Request[] = [];
    await createProvider(new FakeDesktopDriver(), [turn(null, call('screenshot')), reportTurn()], requests).runTask(task);

    const images = requests[1].messages.filter((message) => Array.isArray(message.content));
    expect(images.at(-1)).toMatchObject({ content: [{ text: 'The image from your screenshot call:' }, expect.anything()] });
    expect(images).toHaveLength(2);
  });

  it('answers malformed tool arguments with an error instead of ending the task', async () => {
    const requests: Request[] = [];
    const broken = turn(null, { id: 'call_x', type: 'function' as const, function: { name: 'left_click', arguments: '{oops' } });
    await createProvider(new FakeDesktopDriver(), [broken, reportTurn()], requests).runTask(task);

    expect(toolResultsIn(requests[1])[0]).toMatchObject({ content: expect.stringContaining('not valid JSON') });
  });

  it('skips the rest of a turn after an action fails', async () => {
    const requests: Request[] = [];
    const guard: ActionGuard = { allows: async (toolCall) => toolCall.kind !== 'click' };
    await createProvider(
      new FakeDesktopDriver(),
      [turn(null, call('left_click', { coordinate: [10, 10] }), call('type', { text: 'hi' })), reportTurn()],
      requests,
      guard,
    ).runTask(task);

    expect(toolResultsIn(requests[1]).map((result) => result.content)).toEqual([
      'This action was declined by the safety policy. Choose another way.',
      'Skipped, because an earlier action in this turn failed.',
    ]);
  });

  it('nudges the model when it ends a turn in plain text, then accepts the report', async () => {
    const requests: Request[] = [];
    await createProvider(new FakeDesktopDriver(), [turn('I found the code.'), reportTurn()], requests).runTask(task);

    expect(requests[1].messages.at(-1)).toEqual({ role: 'user', content: expect.stringContaining('call submit_task_report alone now') });
  });

  it('refuses a report sent together with actions, except on the last turn', async () => {
    const requests: Request[] = [];
    const result = await createProvider(
      new FakeDesktopDriver(),
      [reportTurn({}, call('screenshot')), reportTurn()],
      requests,
    ).runTask(task);

    expect(toolResultsIn(requests[1]).map((result) => result.content)).toContain(
      'Report not accepted: it was sent together with computer actions. Check their outcome with a screenshot, then call submit_task_report alone.',
    );
    expect(result).toMatchObject({ status: 'done', stepsTaken: 2 });
  });

  it('tells the model it is repeating itself, without refusing the action', async () => {
    const requests: Request[] = [];
    const stuck = () => turn(null, call('left_click', { coordinate: [500, 500] }));
    const desktop = new FakeDesktopDriver();
    await createProvider(desktop, [stuck(), stuck(), stuck(), reportTurn()], requests).runTask(task);

    expect(requests[3].messages.at(-1)).toEqual({ role: 'user', content: expect.stringContaining('repeated the same set of actions') });
    // The third click still ran: the nudge is advice, not a block.
    expect(desktop.calls.filter((entry) => entry.startsWith('click'))).toHaveLength(3);
  });

  it('says nothing when the model retries a turn once, since a retry is not a loop', async () => {
    const requests: Request[] = [];
    const stuck = () => turn(null, call('left_click', { coordinate: [500, 500] }));
    await createProvider(new FakeDesktopDriver(), [stuck(), stuck(), reportTurn()], requests).runTask(task);

    expect(requests[2].messages.at(-1)).not.toMatchObject({ role: 'user', content: expect.stringContaining('repeated') });
  });

  it('reports the token counts of each turn', async () => {
    const turns: { turn: number; usage: unknown }[] = [];
    const provider = new LocalComputerUseProvider(
      {
        client: fakeClient([reportTurn()], []),
        desktop: new FakeDesktopDriver(),
        guard: new PermissiveActionGuard(),
        reportParser: new TaskReportParser(),
      },
      { ...options, onTurn: ({ turn, usage }) => turns.push({ turn, usage }) },
    );

    await provider.runTask(task);

    expect(turns).toEqual([
      { turn: 1, usage: { inputTokens: 9_000, outputTokens: 120, cacheReadTokens: 0, cacheWriteTokens: 0, clearedTokens: 0 } },
    ]);
  });

  it('reports what the steering saw, so a loop shows up in the log before it is answered', async () => {
    const steering: (unknown | undefined)[] = [];
    const stuck = () => turn(null, call('left_click', { coordinate: [500, 500] }));
    const provider = new LocalComputerUseProvider(
      {
        client: fakeClient([stuck(), stuck(), stuck(), reportTurn()], []),
        desktop: new FakeDesktopDriver(),
        guard: new PermissiveActionGuard(),
        reportParser: new TaskReportParser(),
      },
      { ...options, onTurn: (executionTurn) => steering.push(executionTurn.steering) },
    );

    await provider.runTask(task);

    expect(steering).toEqual([
      undefined,
      { patternTurns: 1, runs: 2, nudge: null },
      { patternTurns: 1, runs: 3, nudge: expect.any(String) },
      undefined,
    ]);
  });
});
