import type { Point } from '../driver/types/point';
import type { Size } from '../driver/types/size';

/**
 * The computer-tool arguments that carry a point, as `[x, y]`. They are our own schema's field names, so this
 * list changes only when a tool does.
 */
const POINT_FIELDS = ['coordinate', 'start_coordinate'];
/** The `zoom` region, as `[x0, y0, x1, y1]`: two points in one field. */
const REGION_FIELD = 'region';

type Convert = (point: Point, screenshotSize: Size) => Point;

/**
 * Rewrites every coordinate in one tool call's arguments from the space the model answers in into screenshot
 * pixels. Anything that is not a coordinate field passes through untouched, and so does a field whose value is
 * the wrong shape: a malformed call is the schema's problem to report, not this function's to hide.
 */
export function toScreenshotSpace(input: unknown, convert: Convert, screenshotSize: Size): unknown {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return input;
  const entries = Object.entries(input as Record<string, unknown>).map(([key, value]) => {
    if (POINT_FIELDS.includes(key)) return [key, convertPair(value, convert, screenshotSize)];
    if (key === REGION_FIELD) return [key, convertRegion(value, convert, screenshotSize)];
    return [key, value];
  });
  return Object.fromEntries(entries);
}

function convertPair(value: unknown, convert: Convert, screenshotSize: Size): unknown {
  if (!isNumbers(value, 2)) return value;
  const { x, y } = convert({ x: value[0], y: value[1] }, screenshotSize);
  return [x, y];
}

function convertRegion(value: unknown, convert: Convert, screenshotSize: Size): unknown {
  if (!isNumbers(value, 4)) return value;
  const from = convert({ x: value[0], y: value[1] }, screenshotSize);
  const to = convert({ x: value[2], y: value[3] }, screenshotSize);
  return [from.x, from.y, to.x, to.y];
}

function isNumbers(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length && value.every((entry) => typeof entry === 'number');
}
