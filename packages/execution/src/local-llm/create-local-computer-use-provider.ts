import { DEFAULT_LOCAL_BASE_URL } from '@agentcores/agent-core';
import OpenAI from 'openai';
import { PermissiveActionGuard } from '../actions/permissive-action-guard';
import type { ComputerUseProviderOptions } from '../computer-use-provider-options';
import { MacosDesktopDriver } from '../driver/macos/macos-desktop-driver';
import { TaskReportParser } from '../task-report/task-report-parser';
import { QWEN_DIALECT } from './dialects/qwen.dialect';
import { LocalComputerUseProvider } from './local-computer-use.provider';

/** A local server needs no key, but the SDK refuses to start without one, so it gets a placeholder. */
const NO_KEY = 'not-needed';

/** The window to assume when the owner does not say. It is what a 27B vision model fits on a 16 GB card. */
const DEFAULT_CONTEXT_SIZE = 16_384;

/**
 * Builds a LocalComputerUseProvider wired to the real Mac display and input, against the OpenAI-compatible
 * server at `options.baseUrl`. A local model answers slowly, so the request timeout is generous: a screenshot
 * takes seconds to prefill, and a turn that sends several actions waits for all of them.
 */
export function createLocalComputerUseProvider(options: ComputerUseProviderOptions): LocalComputerUseProvider {
  return new LocalComputerUseProvider(
    {
      client: new OpenAI({
        baseURL: options.baseUrl ?? DEFAULT_LOCAL_BASE_URL,
        apiKey: options.apiKey || NO_KEY,
        timeout: options.requestTimeoutMs ?? 300_000,
        maxRetries: 0,
      }),
      desktop: new MacosDesktopDriver(),
      guard: options.guard ?? new PermissiveActionGuard(),
      reportParser: new TaskReportParser(),
    },
    {
      modelId: options.modelId,
      // A reply is a few tool calls, so it never passes a few hundred tokens, and the reservation it forces
      // comes out of the same window the screenshots need.
      maxTokens: options.maxTokens ?? 1024,
      maxScreenshotSize: { width: options.maxScreenshotWidth ?? 1280, height: options.maxScreenshotHeight ?? 800 },
      settleDelayMs: options.settleDelayMs ?? 300,
      onTurn: options.onTurn ?? null,
      dialect: QWEN_DIALECT,
      isThinkingEnabled: options.isThinkingEnabled ?? false,
      contextSize: options.contextSize ?? DEFAULT_CONTEXT_SIZE,
    },
  );
}
