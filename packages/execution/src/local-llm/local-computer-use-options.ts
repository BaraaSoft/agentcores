import type { ComputerUseOptions } from '../computer-use/computer-use-options';
import type { LocalDialect } from './dialects/local-dialect';

/** Tuning for the local computer-use loop: the shared options, plus the rules the served model needs. */
export interface LocalComputerUseOptions extends ComputerUseOptions {
  readonly dialect: LocalDialect;

  /**
   * Whether the model may think before it answers. Off by default, because the thinking is what makes a local
   * turn slow: measured on Qwen3.5 9B, it costs about six times the output tokens and it did not place a click
   * any better. `EXECUTION_THINKING=on` turns it back on for a model that needs it.
   */
  readonly isThinkingEnabled: boolean;

  /**
   * The context window the server was started with. Only a self-hosted model needs it: a hosted API trims a
   * long history for you, and a local server answers one with an error instead.
   */
  readonly contextSize: number;
}
