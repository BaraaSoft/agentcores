/**
 * Live grounding test of the local execution model, against a server that speaks the OpenAI API. It shows the
 * model a screen with a blue button at a known place and scores the click it asks for, so the two questions
 * that decide whether a local model can drive a Mac get numbers instead of opinions:
 *
 *   1. Which coordinate space does the model answer in, pixels or a normalized grid?
 *   2. Does its thinking make the click better or worse?
 *
 * Run with `pnpm --filter @agentcores/execution test:smoke`, after `pnpm llm:local`. It does nothing when no
 * server answers, so it never fails a machine that has no local model. It asserts nothing about accuracy: it
 * prints a line per setting, and only fails when the model will not call the tool at all.
 */
import { DEFAULT_LOCAL_BASE_URL } from '@agentcores/agent-core';
import OpenAI from 'openai';
import { QWEN_DIALECT } from '../src/local-llm/dialects/qwen.dialect';
import { type Box, distanceTo, hits, syntheticScreen } from './synthetic-screen';

const BASE_URL = process.env.EXECUTION_BASE_URL || DEFAULT_LOCAL_BASE_URL;
const MODEL_ID = process.env.EXECUTION_MODEL_ID || 'ai/qwen3.5:9b-q4_K_XL';
/** The size the backend sends, so a smaller screen can be scored before it is set in `.env`. */
const SCREEN = {
  width: Number(process.env.SCREENSHOT_MAX_WIDTH || 1280),
  height: Number(process.env.SCREENSHOT_MAX_HEIGHT || 800),
};
/** The grid the Qwen vision family was trained on, and the one it falls back to whatever the prompt says. */
const NORMALIZED = 1000;

/** The targets, in the 1280x800 space they were chosen in. `BOXES` scales them to whatever `SCREEN` is. */
const REFERENCE = { width: 1280, height: 800 };
const REFERENCE_BOXES: Box[] = [
  [391, 234, 591, 290],
  [464, 129, 664, 185],
  [134, 628, 334, 684],
  [156, 454, 356, 510],
  [656, 139, 856, 195],
  [991, 599, 1191, 655],
];

const BOXES: Box[] = REFERENCE_BOXES.map(([x0, y0, x1, y1]) => {
  const across = SCREEN.width / REFERENCE.width;
  const down = SCREEN.height / REFERENCE.height;
  return [Math.round(x0 * across), Math.round(y0 * down), Math.round(x1 * across), Math.round(y1 * down)];
});

const CLICK_TOOL: OpenAI.Chat.Completions.ChatCompletionTool = {
  type: 'function',
  function: {
    name: 'left_click',
    description: 'Left-click at a point.',
    parameters: {
      type: 'object',
      properties: { coordinate: { type: 'array', items: { type: 'integer' }, description: '[x, y] in screenshot pixels.' } },
      required: ['coordinate'],
    },
  },
};

/** The preamble the local provider really sends, so the test scores the prompt we ship. */
const SYSTEM = QWEN_DIALECT.systemPreamble(SCREEN);

const client = new OpenAI({ baseURL: BASE_URL, apiKey: 'not-needed', timeout: 600_000, maxRetries: 0 });

const serverAnswers = async (): Promise<boolean> => {
  try {
    const response = await fetch(`${BASE_URL}/models`, { signal: AbortSignal.timeout(5_000) });
    return response.ok;
  } catch {
    return false;
  }
};

interface Answer {
  readonly point: { x: number; y: number } | null;
  readonly seconds: number;
  readonly outputTokens: number;
  readonly promptTokens: number;
}

async function askForClick(base64: string, isThinking: boolean): Promise<Answer> {
  const startedAt = Date.now();
  const completion = await client.chat.completions.create({
    model: MODEL_ID,
    max_tokens: 600,
    tools: [CLICK_TOOL],
    messages: [
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Click the centre of the blue button.' },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${base64}` } },
        ],
      },
    ],
    // Qwen thinks before every answer unless the chat template is told not to. No SDK field covers this.
    ...(isThinking ? {} : { chat_template_kwargs: { enable_thinking: false } }),
  } as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming);

  const seconds = (Date.now() - startedAt) / 1000;
  const outputTokens = completion.usage?.completion_tokens ?? 0;
  const promptTokens = completion.usage?.prompt_tokens ?? 0;
  const call = completion.choices[0]?.message.tool_calls?.[0];
  if (call === undefined || call.type !== 'function') return { point: null, seconds, outputTokens, promptTokens };
  const { coordinate } = JSON.parse(call.function.arguments) as { coordinate: [number, number] };
  return { point: { x: coordinate[0], y: coordinate[1] }, seconds, outputTokens, promptTokens };
}

/** The conversion the shipped dialect applies, so a change there shows up in this score. */
const rescale = (point: { x: number; y: number }) => QWEN_DIALECT.toScreenshotPoint(point, SCREEN);

describe(`Local model grounding (${MODEL_ID} at ${SCREEN.width}x${SCREEN.height})`, () => {
  const screens = BOXES.map((box) => syntheticScreen(SCREEN.width, SCREEN.height, box));
  let isLive = false;

  beforeAll(async () => {
    isLive = await serverAnswers();
    if (!isLive) console.log(`No model server at ${BASE_URL}. Run \`pnpm llm:local\` first. Skipping.`);
  });

  it.each([
    ['on', true],
    ['off', false],
  ])('clicks a button it can see, with thinking %s', async (_label, isThinking) => {
    if (!isLive) return;
    const answers: Answer[] = [];
    for (const screen of screens) answers.push(await askForClick(screen.base64, isThinking));

    const answered = answers.filter((answer): answer is Answer & { point: { x: number; y: number } } => answer.point !== null);
    expect(answered).toHaveLength(screens.length);

    const asPixels = answered.filter((answer, i) => hits(answer.point, screens[i].box)).length;
    const asNormalized = answered.filter((answer, i) => hits(rescale(answer.point), screens[i].box)).length;
    const drift = answered.map((answer, i) => distanceTo(rescale(answer.point), screens[i].centre));
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

    // The two hit counts tell the coordinate spaces apart: a model answering in pixels scores on the first.
    console.log(
      `thinking ${isThinking ? 'on ' : 'off'}: ` +
        `hits as pixels ${asPixels}/${screens.length}, hits as 0-${NORMALIZED} grid ${asNormalized}/${screens.length}, ` +
        `mean miss once rescaled ${mean(drift).toFixed(0)} px, ` +
        `${mean(answers.map((answer) => answer.seconds)).toFixed(1)}s, ` +
        `${Math.round(mean(answers.map((answer) => answer.promptTokens)))} prompt and ` +
        `${Math.round(mean(answers.map((answer) => answer.outputTokens)))} output tokens per answer`,
    );
  });
});
