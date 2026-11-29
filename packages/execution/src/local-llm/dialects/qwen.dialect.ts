import type { LocalDialect } from './local-dialect';

/**
 * The grid Qwen answers on. The vision family is trained to place things on a 0-1000 square whatever the size
 * of the picture, and a quantized model keeps doing it even when the prompt forbids it in plain words. Measured
 * on `ai/qwen3.5:9b-q4_K_XL`: told to click a button on a 1280x800 screen, it never once answered in pixels,
 * and the space its answers implied came out between 920 and 1029 on every axis.
 *
 * See `test/local-grounding.smoke-spec.ts`, which scores the same answers both ways against a known target.
 */
const QWEN_GRID = 1000;

/**
 * Qwen, the default local model, which covers Qwen3.5 and Qwen3-VL alike: Qwen3.5 reuses the Qwen3-VL vision
 * encoder, so both place things the same way. The preamble asks for the grid the model already uses, rather
 * than arguing for pixels and losing, and `toScreenshotPoint` does the conversion the model will not do.
 */
export const QWEN_DIALECT: LocalDialect = {
  name: 'qwen',

  toScreenshotPoint: ({ x, y }, { width, height }) => ({
    x: Math.round((x / QWEN_GRID) * width),
    y: Math.round((y / QWEN_GRID) * height),
  }),

  systemPreamble: ({ width, height }) => `<SCREEN>
* Screenshots are ${width}x${height} pixels, and they are shown to you whole.
* Every coordinate you send, for clicks, drags, scrolls, and zoom regions, is on the normalized 0-${QWEN_GRID} grid: x from 0 to ${QWEN_GRID} across the full width, y from 0 to ${QWEN_GRID} down the full height. The left edge is x=0, the right edge is x=${QWEN_GRID}, the top is y=0, the bottom is y=${QWEN_GRID}. Never answer in screen pixels.
* You are shown the screen every turn, under "The screen now:". You never have to call screenshot to see what your actions did. Always decide from the newest image, not from what you expected to happen.
* Call screenshot only for an extra look within the same turn. Call zoom to read small text before you act near it; it returns a magnified image of the region, and you keep using full-screen coordinates after it.
* A screenshot or zoom answers "Taken. The image is in the message that follows this one." That is normal: the image comes in the next message, never in the tool result. Read it there, and do not call the tool again only because its tool result held no picture.
* Every turn calls at least one tool. A turn with only text does not end the task; only submit_task_report does.
* Name the thing you are about to click before you give its coordinate, then check the next screen to see whether you hit it.
</SCREEN>

<PACE>
* Every turn is slow, so do as much as you safely can in each one. Most turns send 2 to 6 actions.
* Group the actions whose result you can predict into one turn. For example: left_click on a field, type the text, key Return. The screen follows by itself, so do not spend a tool call on it.
* Never send one action alone when you could predict the next two: that spends three turns on one move.
* An action you cannot predict or cannot undo, such as a submit, a publish, or opening a page you have not seen, ends its turn: put it last.
</PACE>
`,
};
