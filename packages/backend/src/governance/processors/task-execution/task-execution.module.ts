import type { ExecutionProvider } from '@agentcores/agent-core';
import { createExecutionProvider, type ExecutionTurn, type SteeringLog } from '@agentcores/execution';
import { Logger, Module } from '@nestjs/common';
import { ConfigModule, type ConfigType } from '@nestjs/config';
import { IdentityModule } from '../../../identity/identity.module';
import { MemoryModule } from '../../../memory/memory.module';
import { JOB_EXECUTION_QUEUE, TASK_EXECUTION_QUEUE } from '../../../queue/queue.constants';
import { registerQueues } from '../../../queue/register-queues';
import { ReasoningModule } from '../../../reasoning/reasoning.module';
import { ReportingModule } from '../../../reporting/reporting.module';
import { GovernanceModule } from '../../governance.module';
import { ExecutionPaceMeter } from './execution-pace-meter';
import { executionConfig } from './execution.config';
import { TaskExecutionProcessor } from './task-execution.processor';
import { EXECUTION_PROVIDER } from './task-execution.tokens';

const executionLogger = new Logger('Execution');

/**
 * One turn's token counts, for the step log. `input` is what we pay full price for, and `cached` is what the
 * prompt cache covered, so a healthy run shows `cached` far above `input` from the second turn on.
 */
const describeUsage = ({ inputTokens, cacheReadTokens, cacheWriteTokens, outputTokens, clearedTokens }: ExecutionTurn['usage']): string => {
  const counts = `input ${inputTokens}, cached ${cacheReadTokens}, wrote ${cacheWriteTokens}, output ${outputTokens}`;
  return clearedTokens === 0 ? counts : `${counts}, cleared ${clearedTokens}`;
};

/** Enough of a tool call or a reply to recognise it in the log, on one line. */
const shorten = (text: string, limit: number): string => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length <= limit ? line : `${line.slice(0, limit)}…`;
};

/**
 * What the model did this turn. A turn without a tool call is the one that stalls a run, so it logs the start
 * of the reply instead: that text is the only evidence of why the model stopped acting.
 */
const describeTurn = ({ toolCalls, text }: ExecutionTurn): string =>
  toolCalls.length === 0
    ? `no tool call, said "${shorten(text, 160)}"`
    : toolCalls.map((call) => shorten(call, 110)).join(' | ');

/**
 * What the steering made of this turn, when it found the model repeating itself. It logs every repeat and not
 * only the ones it answers, so a run shows how near the model came to looping even when it got out by itself.
 */
const describeSteering = ({ patternTurns, runs, nudge }: SteeringLog): string => {
  const pattern = patternTurns === 1 ? 'the same turn' : `the same ${patternTurns} turns`;
  return `repeated ${pattern}, run ${runs}${nudge === null ? '' : ', nudged'}`;
};

/**
 * Task level of governance: the worker that loops Task reasoning against the execution layer.
 * This is the only module that knows about `@agentcores/execution`. It is its own module, not part of
 * `GovernanceModule`, because it needs `ReportingModule`, which itself imports `GovernanceModule`.
 */
@Module({
  imports: [
    ConfigModule.forFeature(executionConfig),
    registerQueues(TASK_EXECUTION_QUEUE, JOB_EXECUTION_QUEUE),
    GovernanceModule,
    IdentityModule,
    MemoryModule,
    ReasoningModule,
    ReportingModule,
  ],
  providers: [
    {
      provide: EXECUTION_PROVIDER,
      inject: [executionConfig.KEY, ExecutionPaceMeter],
      useFactory: (config: ConfigType<typeof executionConfig>, paceMeter: ExecutionPaceMeter): ExecutionProvider => {
        executionLogger.log(`Computer use runs on ${config.providerName} (${config.modelId})`);
        return createExecutionProvider({
          ...config,
          onTurn: (executionTurn) => {
            const { turn, toolCalls, usage, steering } = executionTurn;
            paceMeter.recordTurn(toolCalls);
            executionLogger.debug(`Turn ${turn}: ${describeTurn(executionTurn)} [${describeUsage(usage)}]`);
            // Its own line, and at warn, because a loop is the one thing a run cannot recover from by itself.
            if (steering !== undefined) executionLogger.warn(`Turn ${turn}: ${describeSteering(steering)}`);
          },
        });
      },
    },
    ExecutionPaceMeter,
    TaskExecutionProcessor,
  ],
})
export class TaskExecutionModule {}
