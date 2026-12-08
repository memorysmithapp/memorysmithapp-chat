/**
 * The custom resource that guards a deploy of an environment (ADR-006): on
 * create and on update it fails, and with it the deploy, when the MemorySmith
 * of the environment is not deployed and serving. On delete it always
 * succeeds, so taking the chat down never waits on MemorySmith.
 *
 * It answers CloudFormation itself, with a PUT to the presigned ResponseURL,
 * so the stack needs no provider framework beside it.
 */

import { memorysmithProblems } from './memorysmith-ready.js';

interface CustomResourceEvent {
  readonly RequestType: 'Create' | 'Update' | 'Delete';
  readonly ResponseURL: string;
  readonly StackId: string;
  readonly RequestId: string;
  readonly LogicalResourceId: string;
  readonly PhysicalResourceId?: string;
  readonly ResourceProperties: { readonly Environment: string; readonly MemorySmith: string };
}

export async function decide(
  event: CustomResourceEvent,
  check: typeof memorysmithProblems = memorysmithProblems,
): Promise<{ status: 'SUCCESS' | 'FAILED'; reason: string }> {
  if (event.RequestType === 'Delete') return { status: 'SUCCESS', reason: 'Nothing to check on delete.' };
  const { Environment, MemorySmith } = event.ResourceProperties;
  try {
    const problems = await check(Environment, MemorySmith);
    return problems.length === 0
      ? { status: 'SUCCESS', reason: `MemorySmith ${Environment} is serving at ${MemorySmith}.` }
      : { status: 'FAILED', reason: `The chat is not deployed where MemorySmith is not: ${problems.join(' ')}`.slice(0, 3_500) };
  } catch (error) {
    return { status: 'FAILED', reason: `The check of MemorySmith failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export async function handler(event: CustomResourceEvent): Promise<void> {
  const { status, reason } = await decide(event);
  console.log(JSON.stringify({ operation: 'memorysmith-ready', requestType: event.RequestType, status, reason }));
  const response = await fetch(event.ResponseURL, {
    method: 'PUT',
    headers: { 'content-type': '' },
    body: JSON.stringify({
      Status: status,
      Reason: reason,
      PhysicalResourceId: event.PhysicalResourceId ?? `memorysmith-ready-${event.ResourceProperties.Environment}`,
      StackId: event.StackId,
      RequestId: event.RequestId,
      LogicalResourceId: event.LogicalResourceId,
    }),
  });
  if (!response.ok) throw new Error(`CloudFormation refused the answer: ${response.status}.`);
}
