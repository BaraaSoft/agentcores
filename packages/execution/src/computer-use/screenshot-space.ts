import type { Point } from '../driver/types/point';
import type { Size } from '../driver/types/size';

/**
 * Converts one point from the space a model answers in into screenshot pixels. A hosted model is trained on
 * the computer-use tools and answers in pixels already, so it needs `samePoint`. A local model often answers
 * on a normalized grid instead, and its dialect supplies the conversion.
 */
export type PointConverter = (point: Point, screenshotSize: Size) => Point;

/** The model already answers in screenshot pixels. */
export const samePoint: PointConverter = (point) => point;

/**
 * The screenshot that one task's coordinates refer to. Every coordinate a tool reads passes through here, so
 * a tool never has to know which space its model answered in, and a new tool is converted without being told.
 */
export interface ScreenshotSpace {
  /** One `[x, y]` as the model sent it, as a point on the screenshot. */
  readonly point: (pair: readonly number[]) => Point;
  /** The same, kept inside the screenshot, for a corner a model may overshoot. */
  readonly clamped: (pair: readonly number[]) => Point;
}

export function screenshotSpaceOf(size: Size, convert: PointConverter): ScreenshotSpace {
  const point = ([x, y]: readonly number[]): Point => convert({ x, y }, size);
  return {
    point,
    clamped: (pair) => clampTo(point(pair), size),
  };
}

const clampTo = ({ x, y }: Point, { width, height }: Size): Point => ({
  x: Math.min(Math.max(Math.round(x), 0), width - 1),
  y: Math.min(Math.max(Math.round(y), 0), height - 1),
});
