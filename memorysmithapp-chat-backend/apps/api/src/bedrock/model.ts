/**
 * The one way the chat calls a model: Amazon Bedrock's ConverseStream, through
 * the application inference profile of the environment, always under its
 * guardrail (INV-10). A call without a guardrail is refused here, before it
 * reaches Bedrock, whatever called it.
 */

import {
  BedrockRuntimeClient,
  ConverseStreamCommand,
  type ContentBlock,
  type Message,
  type SystemContentBlock,
  type Tool,
} from '@aws-sdk/client-bedrock-runtime';
import type { TokenUsage } from '../domain/catalog.js';

export type { ContentBlock, Message, SystemContentBlock, Tool };

export interface Guardrail {
  readonly id: string;
  readonly version: string;
}

export interface ModelCall {
  /** The application inference profile to call. */
  readonly modelId: string;
  readonly system: SystemContentBlock[];
  readonly messages: Message[];
  readonly tools: Tool[];
  readonly maxTokens: number;
  /** The conversation's own settings, sent beside the ceiling of output tokens (RN-CHAT-005). */
  readonly temperature?: number;
  readonly topP?: number;
  readonly stopSequences?: readonly string[];
}

export type ModelEvent =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'toolUse'; readonly toolUseId: string; readonly name: string; readonly input: unknown }
  | { readonly type: 'stop'; readonly reason: string }
  | { readonly type: 'usage'; readonly usage: TokenUsage; readonly guardrailUnits: number };

export interface Model {
  stream(call: ModelCall, signal?: AbortSignal): AsyncIterable<ModelEvent>;
}

/** Why a call failed, in a code the page words for the person (RN-CHAT-003). */
export type ModelErrorCode = 'throttled' | 'model_unavailable' | 'context_too_long' | 'unavailable' | 'no_guardrail' | 'model_error';

export class ModelError extends Error {
  constructor(readonly code: ModelErrorCode, message: string) {
    super(message);
  }
}

export const MODEL_ERROR_MESSAGES: Record<ModelErrorCode, string> = {
  throttled: 'The model is receiving too many requests right now. Wait a moment and send again.',
  model_unavailable: 'This model is not enabled for MemorySmith Chat yet. Pick another model, or ask the owner to enable it.',
  context_too_long: 'This conversation is too long for the model. Start a new conversation, or pick a model with a larger context.',
  unavailable: 'Amazon Bedrock is unavailable right now. Try again in a minute.',
  no_guardrail: 'No guardrail is configured, so MemorySmith Chat calls no model.',
  model_error: 'The model failed to answer. Try again, or pick another model.',
};

export function modelErrorOf(error: unknown): ModelError {
  if (error instanceof ModelError) return error;
  const name = (error as { name?: string })?.name ?? '';
  const message = (error as { message?: string })?.message ?? '';
  const code: ModelErrorCode =
    /Throttling|TooManyRequests/i.test(name) || /too many requests|rate exceeded/i.test(message)
      ? 'throttled'
      : /AccessDenied|ResourceNotFound/i.test(name) || /not available for this account|use case|access/i.test(message)
        ? 'model_unavailable'
        : /Validation/i.test(name) && /too long|too many tokens|context|maximum.*tokens|input length/i.test(message)
          ? 'context_too_long'
          : /ServiceUnavailable|InternalServer/i.test(name)
            ? 'unavailable'
            : 'model_error';
  return new ModelError(code, message || MODEL_ERROR_MESSAGES[code]);
}

type Assessment = { invocationMetrics?: { usage?: Record<string, number | undefined> } };

/** The text units of the guardrail's priced policies a call consumed, from its trace. */
export function guardrailUnitsOf(trace: unknown): number {
  const guardrail = (trace as { guardrail?: { inputAssessment?: Record<string, Assessment>; outputAssessments?: Record<string, Assessment[]> } })?.guardrail;
  if (!guardrail) return 0;
  const assessments: Assessment[] = [
    ...Object.values(guardrail.inputAssessment ?? {}),
    ...Object.values(guardrail.outputAssessments ?? {}).flat(),
  ];
  let units = 0;
  for (const assessment of assessments) {
    const usage = assessment.invocationMetrics?.usage ?? {};
    units += Number(usage['contentPolicyUnits'] ?? 0) + Number(usage['topicPolicyUnits'] ?? 0);
  }
  return units;
}

export function bedrockModelOf(guardrail: Guardrail, client = new BedrockRuntimeClient({})): Model {
  return {
    async *stream(call, signal) {
      if (!guardrail.id || !guardrail.version) throw new ModelError('no_guardrail', MODEL_ERROR_MESSAGES.no_guardrail);
      let output;
      try {
        output = await client.send(
          new ConverseStreamCommand({
            modelId: call.modelId,
            system: call.system,
            messages: call.messages,
            ...(call.tools.length > 0 ? { toolConfig: { tools: call.tools } } : {}),
            inferenceConfig: {
              maxTokens: call.maxTokens,
              ...(call.temperature !== undefined ? { temperature: call.temperature } : {}),
              ...(call.topP !== undefined ? { topP: call.topP } : {}),
              ...(call.stopSequences?.length ? { stopSequences: [...call.stopSequences] } : {}),
            },
            guardrailConfig: {
              guardrailIdentifier: guardrail.id,
              guardrailVersion: guardrail.version,
              trace: 'enabled',
              streamProcessingMode: 'sync',
            },
          }),
          { abortSignal: signal },
        );
      } catch (error) {
        throw modelErrorOf(error);
      }
      const tools = new Map<number, { toolUseId: string; name: string; input: string }>();
      try {
        for await (const event of output.stream ?? []) {
          if (event.contentBlockStart?.start?.toolUse) {
            const { toolUseId = '', name = '' } = event.contentBlockStart.start.toolUse;
            tools.set(event.contentBlockStart.contentBlockIndex ?? 0, { toolUseId, name, input: '' });
          } else if (event.contentBlockDelta?.delta) {
            const { delta, contentBlockIndex = 0 } = event.contentBlockDelta;
            if (typeof delta.text === 'string') yield { type: 'text', text: delta.text };
            else if (delta.toolUse?.input !== undefined) {
              const tool = tools.get(contentBlockIndex);
              if (tool) tool.input += delta.toolUse.input;
            }
          } else if (event.contentBlockStop) {
            const tool = tools.get(event.contentBlockStop.contentBlockIndex ?? 0);
            if (tool) {
              let input: unknown = {};
              try {
                input = tool.input ? JSON.parse(tool.input) : {};
              } catch {
                input = { _unparsed: tool.input };
              }
              yield { type: 'toolUse', toolUseId: tool.toolUseId, name: tool.name, input };
              tools.delete(event.contentBlockStop.contentBlockIndex ?? 0);
            }
          } else if (event.messageStop) {
            yield { type: 'stop', reason: event.messageStop.stopReason ?? 'end_turn' };
          } else if (event.metadata) {
            const usage = event.metadata.usage;
            yield {
              type: 'usage',
              usage: {
                inputTokens: usage?.inputTokens ?? 0,
                outputTokens: usage?.outputTokens ?? 0,
                cacheReadTokens: usage?.cacheReadInputTokens ?? 0,
                cacheWriteTokens: usage?.cacheWriteInputTokens ?? 0,
              },
              guardrailUnits: guardrailUnitsOf(event.metadata.trace),
            };
          } else {
            const failure =
              event.internalServerException ??
              event.modelStreamErrorException ??
              event.validationException ??
              event.throttlingException ??
              event.serviceUnavailableException;
            if (failure) throw modelErrorOf(failure);
          }
        }
      } catch (error) {
        throw modelErrorOf(error);
      }
    },
  };
}
