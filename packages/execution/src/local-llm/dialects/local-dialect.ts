import type { Point } from '../../driver/types/point';
import type { Size } from '../../driver/types/size';

/**
 * What one local model needs that the others do not. The loop around it is the same for every local model,
 * because they all answer on the same OpenAI-compatible endpoint.
 */
export interface LocalDialect {
  /** The model family this dialect serves, for error messages and the step log. */
  readonly name: string;

  /**
   * Rules put before the shared execution system prompt. A small model needs its coordinate space and its pace
   * stated plainly, because it has no computer-use training to fall back on.
   */
  readonly systemPreamble: (screenshotSize: Size) => string;

  /**
   * Converts one point from the space the model answers in into screenshot pixels. A model trained on a
   * normalized grid keeps using it however the prompt is worded, so the conversion belongs here, next to the
   * prompt that describes it. A model that already answers in pixels returns the point unchanged.
   *
   * It applies to every coordinate a tool call carries, so it must not depend on which tool asked.
   */
  readonly toScreenshotPoint: (point: Point, screenshotSize: Size) => Point;
}
