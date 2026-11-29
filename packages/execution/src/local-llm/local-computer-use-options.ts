import type { ComputerUseOptions } from '../computer-use/computer-use-options';
import type { LocalDialect } from './dialects/local-dialect';

/** Tuning for the local computer-use loop: the shared options, plus the rules the served model needs. */
export interface LocalComputerUseOptions extends ComputerUseOptions {
  readonly dialect: LocalDialect;
}
