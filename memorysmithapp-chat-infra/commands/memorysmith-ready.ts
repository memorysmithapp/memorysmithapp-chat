/**
 * The preflight of a delivery: whether the MemorySmith of the environment is
 * deployed and serving, before anything is deployed (ADR-006).
 *
 *   pnpm -C memorysmithapp-chat-infra memorysmith-ready --environment staging
 *
 * The same check guards the deploy itself, as a custom resource of the API
 * stack; this one fails in seconds, before a deploy starts, and says why.
 */

import { parseArgs } from 'node:util';
import { ENVIRONMENT_NAMES, environmentOf, type EnvironmentName } from '../config/environment.js';
import { memorysmithProblems } from '../guard/memorysmith-ready.js';
import cdk from '../cdk.json' with { type: 'json' };

const { values } = parseArgs({ options: { environment: { type: 'string' } } });
const name = values.environment as EnvironmentName | undefined;
if (!name || !ENVIRONMENT_NAMES.includes(name)) {
  console.error(`memorysmith-ready needs --environment (${ENVIRONMENT_NAMES.join(' or ')}).`);
  process.exit(1);
}
const environment = environmentOf(
  { tryGetContext: (key: string): unknown => (cdk.context as Record<string, unknown>)[key] },
  name,
);
const problems = await memorysmithProblems(name, environment.memorysmith);
if (problems.length > 0) {
  console.error(`The chat ${name} is not delivered while MemorySmith ${name} is not serving:`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
process.stdout.write(`MemorySmith ${name} is serving at ${environment.memorysmith}.\n`);
