import type { LaunchStepStatus } from './launch-step-status';

/** One step of a launch, as both the launch panel of the form and the run steps of a Workflow draw it. */
export interface LaunchStep {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly status: LaunchStepStatus;
  readonly error: string | null;
}
