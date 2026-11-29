import type { LocalDialect } from './local-dialect';

/**
 * Qwen, the default local model, which covers Qwen3.5 and Qwen3-VL alike: Qwen3.5 reuses the Qwen3-VL vision
 * encoder, so both answer in absolute pixels of the image they were shown and their points need no scaling.
 * The rules below repeat that anyway, because a quantized model drifts towards the 0-1000 grid its base model
 * was trained on whenever the prompt leaves the question open.
 */
export const QWEN_DIALECT: LocalDialect = {
  name: 'qwen',

  systemPreamble: ({ width, height }) => `<SCREEN>
* Screenshots are ${width}x${height} pixels. Every coordinate you send, for clicks, drags, scrolls, and zoom regions, is in pixels of that screenshot: x from 0 to ${width - 1}, y from 0 to ${height - 1}. Never use a normalized 0-1000 scale.
* A zoom returns a magnified image of the region. Keep using full-screenshot pixels after it.
* A screenshot or zoom answers "Taken. The image is in the message that follows this one." That is normal: the image comes in the next message, never in the tool result. Read it there, and do not call the tool again only because its tool result held no picture. If the next message truly has no image, ask for a new screenshot.
* Every turn calls at least one tool. A turn with only text does not end the task; only submit_task_report does.
* Name the thing you are about to click before you give its coordinate, then check the next screenshot to see whether you hit it.
</SCREEN>

<PACE>
* Every turn is slow, so do as much as you safely can in each one. Actions return no image; only screenshot and zoom do.
* Group the actions whose result you can predict, and end the group with a screenshot call in the same turn. For example: left_click on a field, type the text, key Return, screenshot. Most turns send 2 to 6 actions.
* Never send one action alone and the screenshot in the next turn: that spends two turns on one action.
* An action you cannot predict or cannot undo, such as a submit, a publish, or opening a page you have not seen, ends its turn: put it last, then the screenshot.
</PACE>
`,
};
