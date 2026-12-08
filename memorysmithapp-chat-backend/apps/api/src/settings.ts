/**
 * What the function knows about where it runs, from the variables the API
 * stack gives it: the environment, the version and the commit it serves, and
 * the MemorySmith of the same environment, the only one it reaches (ADR-003).
 */

export interface Settings {
  readonly environment: string;
  readonly version: string;
  readonly commit: string;
  /** The origin of the MemorySmith this environment pairs with. */
  readonly memorysmith: string;
}

const VARIABLES = {
  environment: 'CHAT_ENVIRONMENT',
  version: 'CHAT_VERSION',
  commit: 'CHAT_COMMIT',
  memorysmith: 'MEMORYSMITH_ORIGIN',
} as const satisfies Record<keyof Settings, string>;

/** Reads every setting, and refuses to start without one. */
export function settingsOf(env: Record<string, string | undefined>): Settings {
  const read = (key: keyof Settings): string => {
    const value = env[VARIABLES[key]]?.trim();
    if (!value) throw new Error(`The function has no ${VARIABLES[key]}.`);
    return value;
  };
  return {
    environment: read('environment'),
    version: read('version'),
    commit: read('commit'),
    memorysmith: read('memorysmith'),
  };
}
