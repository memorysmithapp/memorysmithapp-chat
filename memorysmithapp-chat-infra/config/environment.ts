/**
 * The two environments of the chat, staging and production, each in the AWS
 * account cdk.json names for it (ADR-021) and in the region of MemorySmith,
 * each paired with the MemorySmith environment of the same name (ADR-003).
 *
 * The account and the region are read from cdk.json and never from the
 * credentials, so the CDK refuses to deploy an environment into any account but
 * the one named for it.
 */

export interface ContextReader {
  tryGetContext(key: string): unknown;
}

export const ENVIRONMENT_NAMES = ['staging', 'production'] as const;
export type EnvironmentName = (typeof ENVIRONMENT_NAMES)[number];

export interface ChatEnvironment {
  readonly name: EnvironmentName;
  readonly account: string;
  readonly region: string;
  /** Where the chat answers: its page, and its API under `/api` (ADR-004). */
  readonly domainName: string;
  /** The zone the records are written in, as records of the chat's own stack: its own zone, in staging (ADR-021). */
  readonly hostedZoneName: string;
  readonly hostedZoneId: string;
  /** The origin of the MemorySmith of the same environment, the only one the chat reaches. */
  readonly memorysmith: string;
  /** Its MCP server, which is also the authorization server the chat signs people in with (ADR-007). */
  readonly memorysmithMcp: string;
  /** The API of the same MemorySmith, where the chat reads the person's face and name; always `https://api.<host>`. */
  readonly memorysmithApi: string;
  /** The user pool of that MemorySmith, whose tokens the chat accepts and no other's. */
  readonly memorysmithUserPoolId: string;
  /** The client of the pool every token of MemorySmith's MCP server is issued to. */
  readonly memorysmithTokenClientId: string;
}

export interface Repository {
  /** `owner/name`: the one repository whose runs may deliver. */
  readonly name: string;
  /** What the `sub` of its OIDC tokens starts with, ids included, as GitHub signs them. */
  readonly subject: string;
}

/** The issuer of the tokens GitHub Actions signs. */
export const GITHUB_ISSUER = 'token.actions.githubusercontent.com';

/** The hosts of MemorySmith production, which no other environment may name. */
export const MEMORYSMITH_PRODUCTION = 'memorysmith.app';

const STACK_PREFIX = 'MemorysmithChat';

/** The name of a stack of an environment, from the part it holds: `MemorysmithChatStagingApi`. */
export function stackId(environment: EnvironmentName, part: string): string {
  return `${STACK_PREFIX}${environment[0]!.toUpperCase()}${environment.slice(1)}${part}`;
}

/** The name of a stack of the account, which no environment owns: `MemorysmithChatGithubDelivery`. */
export function accountStackId(part: string): string {
  return `${STACK_PREFIX}${part}`;
}

const text = (value: unknown, key: string): string => {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`cdk.json has no "${key}".`);
  return value.trim();
};

/** The region every stack is deployed to. */
export function regionOf(node: ContextReader): string {
  return text(node.tryGetContext('region'), 'region');
}

/** The account and the region the stacks of one environment are deployed to (ADR-021). */
export function accountOf(node: ContextReader, name: EnvironmentName): { account: string; region: string } {
  const all = node.tryGetContext('environments') as Record<string, Record<string, unknown>> | undefined;
  const account = text(all?.[name]?.['account'], `environments.${name}.account`);
  if (!/^\d{12}$/.test(account)) {
    throw new Error(`cdk.json names "${account}" as the account of ${name}, which is not an account id.`);
  }
  return { account, region: regionOf(node) };
}

export function repositoryOf(node: ContextReader): Repository {
  return {
    name: text(node.tryGetContext('repository'), 'repository'),
    subject: text(node.tryGetContext('repositorySubject'), 'repositorySubject'),
  };
}

/**
 * One environment, as cdk.json declares it. Staging never names a host of
 * MemorySmith production: an environment reaches only its own (ADR-003).
 */
export function environmentOf(node: ContextReader, name: EnvironmentName): ChatEnvironment {
  const all = node.tryGetContext('environments') as Record<string, Record<string, unknown>> | undefined;
  const raw = all?.[name];
  if (!raw) throw new Error(`cdk.json declares no environment "${name}".`);
  const field = (key: string): string => text(raw[key], `environments.${name}.${key}`);
  const memorysmith = field('memorysmith');
  let host: string;
  try {
    const url = new URL(memorysmith);
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash) throw new Error();
    host = url.host;
  } catch {
    throw new Error(`environments.${name}.memorysmith must be an https origin, not "${memorysmith}".`);
  }
  const isProduction = host === MEMORYSMITH_PRODUCTION;
  if (name === 'production' && !isProduction) {
    throw new Error(`The production of the chat pairs with MemorySmith production, not with ${host}.`);
  }
  if (name !== 'production' && (isProduction || !host.endsWith(`.${MEMORYSMITH_PRODUCTION}`))) {
    throw new Error(`The ${name} of the chat pairs with the ${name} of MemorySmith, not with ${host}.`);
  }
  const memorysmithMcp = field('memorysmithMcp');
  if (memorysmithMcp !== `https://mcp.${host}`) {
    throw new Error(`The ${name} of the chat signs in through https://mcp.${host}, the MCP server of its own MemorySmith, not ${memorysmithMcp}.`);
  }
  const { account, region } = accountOf(node, name);
  const memorysmithUserPoolId = field('memorysmithUserPoolId');
  if (!new RegExp(`^${region}_[A-Za-z0-9]+$`).test(memorysmithUserPoolId)) {
    throw new Error(`environments.${name}.memorysmithUserPoolId "${memorysmithUserPoolId}" is not a user pool of ${region}.`);
  }
  return {
    name,
    account,
    region,
    domainName: field('domainName'),
    hostedZoneName: field('hostedZoneName'),
    hostedZoneId: field('hostedZoneId'),
    memorysmith: `https://${host}`,
    memorysmithMcp,
    memorysmithApi: `https://api.${host}`,
    memorysmithUserPoolId,
    memorysmithTokenClientId: field('memorysmithTokenClientId'),
  };
}
