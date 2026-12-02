import type { StrategyWorkType } from '../../../api/types/strategy-work-type';
import { DEFAULT_MACHINE, DEFAULT_RESOURCES } from '../../util/run-defaults';

/** The form as the owner fills it in. Numbers stay numbers; text fields keep what was typed. */
export interface StrategyDraft {
  readonly name: string;
  readonly objective: string;
  readonly workType: StrategyWorkType;
  readonly maxAttempts: number;
  readonly versionCount: number;
  readonly owner: string;
  readonly machineId: string;
  readonly maxConcurrentJobs: number;
  readonly budgetLimit: string;
}

/** The backend's limits for each field, so the form stops at the same place the API would. */
export const DRAFT_LIMITS = {
  nameLength: 200,
  objectiveLength: 5_000,
  ownerLength: 100,
  machineIdLength: 100,
  attempts: { min: 1, max: 10 },
  versions: { min: 1, max: 10 },
  concurrentJobs: { min: 1, max: 10 },
} as const;

/** A new form: one-off work with three iterations, on the default machine and the default resources. */
export const EMPTY_STRATEGY_DRAFT: StrategyDraft = {
  name: '',
  objective: '',
  workType: 'one_off',
  maxAttempts: 3,
  versionCount: 3,
  owner: 'Admin',
  machineId: DEFAULT_MACHINE,
  maxConcurrentJobs: DEFAULT_RESOURCES.maxConcurrentJobs,
  budgetLimit: String(DEFAULT_RESOURCES.budgetLimit),
};
