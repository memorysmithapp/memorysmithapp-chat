/**
 * Whether the MemorySmith of an environment is deployed and serving, read from
 * the surfaces it already publishes, signing in to nothing and writing nothing
 * (ADR-006):
 *
 * - `<origin>/config.json` names the environment and the origins of its API and
 *   its connector, which must be hosts under the origin's own;
 * - `<api>/health` answers `ok` for the same environment;
 * - `POST <connector>/mcp` without a token answers 401 with the OAuth challenge
 *   `resource_metadata`, naming the same environment in `x-memorysmith-environment`.
 *
 * No dependency beyond `fetch`: the same code runs in the custom resource that
 * guards a deploy and in the preflight of a workflow.
 */

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 10_000;

function under(origin: URL, value: unknown): URL | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.host.endsWith(`.${origin.host}`) ? url : null;
  } catch {
    return null;
  }
}

const field = (body: unknown, key: string): unknown =>
  typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[key] : undefined;

/** Every way the MemorySmith of `origin` is not serving `environment`, as sentences; none means it is. */
export async function memorysmithProblems(
  environment: string,
  memorysmith: string,
  fetchImpl: Fetch = fetch,
): Promise<string[]> {
  const origin = new URL(memorysmith);
  const ask = async (url: string, init: RequestInit = {}): Promise<Response | string> => {
    try {
      return await fetchImpl(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      return `${url} could not be reached (${error instanceof Error ? error.message : String(error)})`;
    }
  };
  const json = (response: Response): Promise<unknown> => response.json().catch(() => null);

  const config = await ask(`${origin.origin}/config.json`);
  if (typeof config === 'string') return [`MemorySmith ${environment} is not serving: ${config}.`];
  if (config.status !== 200) return [`MemorySmith ${environment} is not serving: ${origin.origin}/config.json answered ${config.status}.`];
  const body = await json(config);
  if (field(body, 'environment') !== environment) {
    return [`${origin.origin}/config.json names the environment ${JSON.stringify(field(body, 'environment') ?? null)}, not ${environment}.`];
  }

  const problems: string[] = [];
  const api = under(origin, field(body, 'apiOrigin'));
  const connector = under(origin, field(body, 'connectorOrigin'));
  if (!api) problems.push(`${origin.origin}/config.json names no API under ${origin.host}.`);
  if (!connector) problems.push(`${origin.origin}/config.json names no connector under ${origin.host}.`);

  if (api) {
    const health = await ask(`${api.origin}/health`);
    if (typeof health === 'string') problems.push(`${health}.`);
    else if (health.status !== 200) problems.push(`${api.origin}/health answered ${health.status}.`);
    else {
      const answer = await json(health);
      if (field(answer, 'status') !== 'ok' || field(answer, 'environment') !== environment) {
        problems.push(`${api.origin}/health does not answer ok for ${environment}.`);
      }
    }
  }

  if (connector) {
    const mcp = await ask(`${connector.origin}/mcp`, { method: 'POST' });
    if (typeof mcp === 'string') problems.push(`${mcp}.`);
    else if (mcp.status !== 401 || !mcp.headers.get('www-authenticate')?.includes('resource_metadata')) {
      problems.push(`${connector.origin}/mcp answered ${mcp.status} without the OAuth challenge.`);
    } else if (mcp.headers.get('x-memorysmith-environment') !== environment) {
      problems.push(`${connector.origin}/mcp names the environment ${JSON.stringify(mcp.headers.get('x-memorysmith-environment'))}, not ${environment}.`);
    }
  }
  return problems;
}
