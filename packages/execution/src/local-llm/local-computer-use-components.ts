import type OpenAI from 'openai';
import type { ActionGuard } from '../actions/action-guard';
import type { DesktopDriver } from '../driver/desktop-driver';
import type { TaskReportParser } from '../task-report/task-report-parser';

/** The collaborators of LocalComputerUseProvider, so tests can supply a fake server and a fake desktop. */
export interface LocalComputerUseComponents {
  readonly client: OpenAI;
  readonly desktop: DesktopDriver;
  readonly guard: ActionGuard;
  readonly reportParser: TaskReportParser;
}
