/**
 * The read-only smoke that closes a delivery.
 *
 *   pnpm -C memorysmithapp-chat-infra smoke --environment staging --commit <sha>
 *
 * It reads the environment from cdk.json and the version from the root
 * `package.json`, as the delivery did, and asks the chat's host for its page's
 * `/config.json`, its API's `/api/health` and the client metadata document
 * MemorySmith reads to sign people in. CloudFront takes a moment to drop
 * the entry document of the previous release, so a disagreement is asked
 * again, for up to five minutes, before it fails.
 */

import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { ENVIRONMENT_NAMES, environmentOf, type EnvironmentName } from '../config/environment.js';
import { deploymentOf } from '../constructs/deployment.js';
import { smokeProblems, type SurfaceAnswers } from './lib/smoke.js';
import cdk from '../cdk.json' with { type: 'json' };

const { values } = parseArgs({ options: { environment: { type: 'string' }, commit: { type: 'string' } } });
const name = values.environment as EnvironmentName | undefined;
if (!name || !ENVIRONMENT_NAMES.includes(name) || !values.commit) {
  console.error(`smoke needs --environment (${ENVIRONMENT_NAMES.join(' or ')}) and --commit.`);
  process.exit(1);
}

const context = { tryGetContext: (key: string): unknown => (cdk.context as Record<string, unknown>)[key] };
const environment = environmentOf(context, name);
const deployment = deploymentOf({ tryGetContext: () => undefined });
const origin = `https://${environment.domainName}`;
const expected = {
  chatOrigin: origin,
  environment: name,
  version: deployment.version,
  commit: values.commit,
  memorysmith: environment.memorysmith,
};

const json = (response: Response): Promise<unknown> => response.json().catch(() => null);

async function collect(): Promise<SurfaceAnswers> {
  const page = await fetch(`${origin}/config.json`, { cache: 'no-store' });
  const api = await fetch(`${origin}/api/health`, { cache: 'no-store' });
  const client = await fetch(`${origin}/api/oauth/client.json`, { cache: 'no-store' });
  return {
    page: { status: page.status, body: await json(page) },
    api: { status: api.status, body: await json(api), version: api.headers.get('x-memorysmith-chat-version') },
    client: { status: client.status, body: await json(client) },
  };
}

const deadline = Date.now() + 5 * 60 * 1000;
let problems: string[];
do {
  try {
    problems = smokeProblems(expected, await collect());
  } catch (error) {
    problems = [`${origin} could not be reached: ${error instanceof Error ? error.message : String(error)}`];
  }
  if (problems.length === 0) break;
  console.error(`Not yet: ${problems.join(' ')}`);
  await sleep(15_000);
} while (Date.now() < deadline);

if (problems.length > 0) {
  console.error(`The delivery of ${expected.version} to ${name} is not what ${origin} serves:`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
process.stdout.write(`${origin} serves ${expected.version} at ${expected.commit.slice(0, 7)} in ${name}.\n`);
