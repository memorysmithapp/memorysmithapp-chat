/**
 * What the smoke of a delivery expects of an environment, as a pure function of
 * what its two surfaces answered: the page's `/config.json` and the API's
 * `/api/health`, both on the chat's own host.
 */

export interface Expected {
  /** Where the chat answers, which its client id names. */
  readonly chatOrigin?: string;
  readonly environment: string;
  readonly version: string;
  readonly commit: string;
  readonly memorysmith: string;
}

export interface SurfaceAnswers {
  readonly page: { readonly status: number; readonly body: unknown };
  readonly api: { readonly status: number; readonly body: unknown; readonly version: string | null };
  /** The client metadata document MemorySmith reads before it signs anyone in to the chat (ADR-007). */
  readonly client?: { readonly status: number; readonly body: unknown };
}

const FIELDS = ['environment', 'version', 'commit', 'memorysmith'] as const;

/** Every way the answers differ from what was delivered; none means the environment serves it. */
export function smokeProblems(expected: Expected, answers: SurfaceAnswers): string[] {
  const problems: string[] = [];
  const compare = (surface: string, status: number, body: unknown, ok: number = 200): void => {
    if (status !== ok) {
      problems.push(`${surface} answered ${status}.`);
      return;
    }
    const fields = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
    for (const field of FIELDS) {
      if (fields[field] !== expected[field]) {
        problems.push(`${surface} says ${field} ${JSON.stringify(fields[field])}, not ${JSON.stringify(expected[field])}.`);
      }
    }
  };
  compare('/config.json', answers.page.status, answers.page.body);
  compare('/api/health', answers.api.status, answers.api.body);
  if (answers.api.status === 200 && answers.api.version !== expected.version) {
    problems.push(`/api/health carries the version header ${JSON.stringify(answers.api.version)}.`);
  }
  if (answers.client) {
    const url = `${expected.chatOrigin}/api/oauth/client.json`;
    const body = (typeof answers.client.body === 'object' && answers.client.body !== null ? answers.client.body : {}) as Record<string, unknown>;
    if (answers.client.status !== 200) problems.push(`/api/oauth/client.json answered ${answers.client.status}.`);
    else if (body['client_id'] !== url) problems.push(`/api/oauth/client.json names the client ${JSON.stringify(body['client_id'])}, not its own URL.`);
  }
  return problems;
}
