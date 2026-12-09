/**
 * What the function knows about where it runs, from the variables the API
 * stack gives it: the environment, the version and the commit it serves, the
 * MemorySmith of the same environment, the only one it reaches (ADR-003), the
 * issuer and client of the tokens it accepts (ADR-007), and the tables, the
 * bucket, the guardrail and the models it works with.
 */

export interface Settings {
  readonly environment: string;
  readonly version: string;
  readonly commit: string;
  /** The origin of the MemorySmith this environment pairs with. */
  readonly memorysmith: string;
  /** Where the chat itself answers: its page, and its API under `/api`. */
  readonly chatOrigin: string;
  /** The origin of the MCP server of the same MemorySmith, which is also its authorization server. */
  readonly memorysmithMcp: string;
  /** The origin of the API of the same MemorySmith, where the person's face and name are read. */
  readonly memorysmithApi: string;
  /** The issuer of the tokens of the same MemorySmith: its user pool. */
  readonly tokenIssuer: string;
  /** The client every token of MemorySmith's MCP server is issued to. */
  readonly tokenClientId: string;
  readonly sessionsTable: string;
  readonly subscriptionsTable: string;
  readonly dataTable: string;
  readonly attachmentsBucket: string;
  /** The guardrail every model call goes through (ADR-010); empty, and no model is called. */
  readonly guardrailId: string;
  readonly guardrailVersion: string;
  /** The model of the catalog → the application inference profile the environment calls it through. */
  readonly modelProfiles: Readonly<Record<string, string>>;
}

const VARIABLES = {
  environment: 'CHAT_ENVIRONMENT',
  version: 'CHAT_VERSION',
  commit: 'CHAT_COMMIT',
  memorysmith: 'MEMORYSMITH_ORIGIN',
  chatOrigin: 'CHAT_ORIGIN',
  memorysmithMcp: 'MEMORYSMITH_MCP_ORIGIN',
  memorysmithApi: 'MEMORYSMITH_API_ORIGIN',
  tokenIssuer: 'MEMORYSMITH_TOKEN_ISSUER',
  tokenClientId: 'MEMORYSMITH_TOKEN_CLIENT_ID',
  sessionsTable: 'SESSIONS_TABLE',
  subscriptionsTable: 'SUBSCRIPTIONS_TABLE',
  dataTable: 'DATA_TABLE',
  attachmentsBucket: 'ATTACHMENTS_BUCKET',
  guardrailId: 'GUARDRAIL_ID',
  guardrailVersion: 'GUARDRAIL_VERSION',
  modelProfiles: 'MODEL_PROFILES',
} as const satisfies Record<keyof Settings, string>;

export const SETTING_VARIABLES = VARIABLES;

/** Reads every setting, and refuses to start without one. */
export function settingsOf(env: Record<string, string | undefined>): Settings {
  const read = (key: keyof Settings): string => {
    const value = env[VARIABLES[key]]?.trim();
    if (!value) throw new Error(`The function has no ${VARIABLES[key]}.`);
    return value;
  };
  let modelProfiles: Record<string, string>;
  const profiles = read('modelProfiles');
  try {
    const parsed: unknown = JSON.parse(profiles);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error();
    modelProfiles = Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    );
  } catch {
    throw new Error(`The function's ${VARIABLES.modelProfiles} is not an object of strings.`);
  }
  return {
    environment: read('environment'),
    version: read('version'),
    commit: read('commit'),
    memorysmith: read('memorysmith'),
    chatOrigin: read('chatOrigin'),
    memorysmithMcp: read('memorysmithMcp'),
    memorysmithApi: read('memorysmithApi'),
    tokenIssuer: read('tokenIssuer'),
    tokenClientId: read('tokenClientId'),
    sessionsTable: read('sessionsTable'),
    subscriptionsTable: read('subscriptionsTable'),
    dataTable: read('dataTable'),
    attachmentsBucket: read('attachmentsBucket'),
    guardrailId: read('guardrailId'),
    guardrailVersion: read('guardrailVersion'),
    modelProfiles,
  };
}
