/** Fakes of every adapter, for the tests of the API: nothing here reaches AWS or MemorySmith. */

import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { appOf, REQUEST_HEADER, SESSION_COOKIE, type Deps } from './app.js';
import type { IssuedTokens, TokenEndpoint } from './auth/client.js';
import type { Profile, Profiles } from './auth/profile.js';
import { Sessions } from './auth/sessions.js';
import { tokenVerifierOf } from './auth/tokens.js';
import type { Model, ModelCall, ModelEvent } from './bedrock/model.js';
import type { Mcp, McpSession, McpTool, ToolOutcome } from './mcp/client.js';
import { SubscriptionData } from './store/data.js';
import { MemoryObjects } from './store/objects.js';
import { Subscriptions } from './store/subscriptions.js';
import { MemoryTable } from './store/table.js';
import type { Subscription } from './domain/subscription.js';
import type { Settings } from './settings.js';

export const ISSUER = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staging';
export const CLIENT_ID = 'mcp-proxy-client';

export const settings: Settings = {
  environment: 'staging',
  version: '0.1.0',
  commit: 'abc1234',
  memorysmith: 'https://stg.memorysmith.app',
  chatOrigin: 'https://chat.stg.memorysmith.app',
  memorysmithMcp: 'https://mcp.stg.memorysmith.app',
  memorysmithApi: 'https://api.stg.memorysmith.app',
  tokenIssuer: ISSUER,
  tokenClientId: CLIENT_ID,
  sessionsTable: 'sessions',
  subscriptionsTable: 'subscriptions',
  dataTable: 'data',
  attachmentsBucket: 'attachments',
  guardrailId: 'guardrail-1',
  guardrailVersion: '1',
  modelProfiles: {
    'amazon.nova-lite': 'arn:aws:bedrock:us-east-1:111111111111:application-inference-profile/lite',
    'amazon.nova-micro': 'arn:aws:bedrock:us-east-1:111111111111:application-inference-profile/micro',
    'amazon.nova-pro': 'arn:aws:bedrock:us-east-1:111111111111:application-inference-profile/pro',
  },
};

export async function keysOf() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
  const sign = (claims: Record<string, unknown>, options: { issuer?: string; expiresIn?: string | number } = {}) =>
    new SignJWT({ token_use: 'access', client_id: CLIENT_ID, ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(options.issuer ?? ISSUER)
      .setIssuedAt()
      .setExpirationTime(options.expiresIn ?? '1h')
      .sign(privateKey);
  return { jwks: createLocalJWKSet({ keys: [jwk] }), sign };
}

/** A model that answers each call with the next script, and records what it was asked. */
export class ScriptedModel implements Model {
  readonly calls: ModelCall[] = [];
  constructor(private readonly scripts: (ModelEvent[] | Error)[]) {}
  async *stream(call: ModelCall): AsyncIterable<ModelEvent> {
    this.calls.push(structuredClone(call));
    const script = this.scripts.shift() ?? [{ type: 'text', text: 'done' }, { type: 'stop', reason: 'end_turn' }];
    if (script instanceof Error) throw script;
    for (const event of script) yield event;
  }
}

export const usage = (inputTokens = 1000, outputTokens = 500): ModelEvent => ({
  type: 'usage',
  usage: { inputTokens, outputTokens, cacheReadTokens: 0, cacheWriteTokens: 0 },
  guardrailUnits: 1,
});

export const answer = (text: string, tokens?: [number, number]): ModelEvent[] => [
  { type: 'text', text },
  { type: 'stop', reason: 'end_turn' },
  usage(...(tokens ?? [])),
];

export const toolUse = (name: string, input: unknown, id = `tu-${name}`): ModelEvent[] => [
  { type: 'toolUse', toolUseId: id, name, input },
  { type: 'stop', reason: 'tool_use' },
  usage(),
];

export class FakeMcp implements Mcp {
  readonly calls: { name: string; args: unknown }[] = [];
  readonly tokens: string[] = [];
  constructor(
    readonly tools: McpTool[] = [
      { name: 'whoami', description: 'Who', inputSchema: { type: 'object' }, readOnly: true },
      { name: 'get_notebook_context', description: 'Context', inputSchema: { type: 'object' }, readOnly: true },
      { name: 'get_agent_profile', description: 'Profile', inputSchema: { type: 'object' }, readOnly: true },
      { name: 'begin_work', description: 'Begin', inputSchema: { type: 'object' }, readOnly: false },
      { name: 'create_note', description: 'Create', inputSchema: { type: 'object' }, readOnly: false },
      { name: 'get_skill', description: 'Skill', inputSchema: { type: 'object' }, readOnly: true },
      { name: 'list_notebooks', description: 'List', inputSchema: { type: 'object' }, readOnly: true },
      { name: 'list_agent_profiles', description: 'Profiles', inputSchema: { type: 'object' }, readOnly: true },
    ],
    readonly answers: Record<string, (args: unknown) => ToolOutcome | Promise<ToolOutcome>> = {},
  ) {}
  async open(accessToken: string): Promise<McpSession> {
    this.tokens.push(accessToken);
    return {
      instructions: 'MemorySmith hosts notebooks.',
      tools: this.tools,
      call: async (name, args) => {
        this.calls.push({ name, args });
        const answer = this.answers[name];
        if (answer) return answer(args);
        if (name === 'whoami') return { text: 'You act as ana@example.com through MemorySmith Chat (staging).', isError: false };
        if (name === 'get_notebook_context') return { text: 'GUIDANCE: write in short notes.', isError: false };
        if (name === 'get_agent_profile') return { text: 'ROLE: an editor.', isError: false };
        if (name === 'list_notebooks') return { text: JSON.stringify([{ notebookId: 'nb1', name: 'Notes' }]), isError: false };
        return { text: `${name} ok`, isError: false };
      },
    };
  }
}

/** MemorySmith's session as the chat reads it: the profile it answers, and the tokens it was asked with. */
export class FakeProfiles implements Profiles {
  readonly tokens: string[] = [];
  constructor(public profile: Profile | null = { name: 'Ana Souza', avatar: 'gravatar', picture: null }) {}
  async of(accessToken: string) {
    this.tokens.push(accessToken);
    return this.profile;
  }
}

export class FakeTokens implements TokenEndpoint {
  refreshes = 0;
  constructor(public issue: () => Promise<IssuedTokens | null>) {}
  exchange() {
    return this.issue();
  }
  refresh() {
    this.refreshes += 1;
    return this.issue();
  }
}

export const subscriptionOf = (overrides: Partial<Subscription> = {}): Subscription => ({
  id: 'sub-ana-0001',
  personId: 'person-ana',
  email: 'ana@example.com',
  status: 'active',
  models: ['amazon.nova-lite', 'amazon.nova-micro'],
  storageQuotaBytes: 10_000_000,
  usageQuotaUsd: 5,
  subagents: { maxDepth: 2, maxConcurrent: 2 },
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
});

export async function world(options: { model?: Model; mcp?: FakeMcp; subscriptions?: Subscription[]; profiles?: FakeProfiles } = {}) {
  const keys = await keysOf();
  const tables = { sessions: new MemoryTable(), subscriptions: new MemoryTable(), data: new MemoryTable() };
  const subscriptions = new Subscriptions(tables.subscriptions);
  for (const subscription of options.subscriptions ?? [subscriptionOf()]) await subscriptions.put(subscription);
  const tokens = new FakeTokens(async () => ({ accessToken: await keys.sign({ sub: 'person-ana', email: 'ana@example.com' }), refreshToken: 'refresh-1', expiresIn: 3600 }));
  const objects = new MemoryObjects();
  const mcp = options.mcp ?? new FakeMcp();
  const model = options.model ?? new ScriptedModel([]);
  const profiles = options.profiles ?? new FakeProfiles();
  const deps: Deps = {
    sessions: new Sessions(tables.sessions),
    verifier: tokenVerifierOf(ISSUER, CLIENT_ID, keys.jwks),
    tokens,
    subscriptions,
    dataOf: (id) => new SubscriptionData(tables.data, id),
    objects,
    model,
    mcp,
    profiles,
  };
  const app = appOf(settings, deps);
  const tokenOf = (sub = 'person-ana', email = 'ana@example.com') => keys.sign({ sub, email });
  /** A request as a signed-in person, with a bearer token. */
  const as = async (path: string, init: RequestInit & { json?: unknown } = {}, sub = 'person-ana') => {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${await tokenOf(sub)}`);
    headers.set(REQUEST_HEADER, '1');
    let body = init.body;
    if (init.json !== undefined) {
      headers.set('content-type', 'application/json');
      body = JSON.stringify(init.json);
    }
    return app.request(path, { ...init, headers, body });
  };
  return { app, deps, keys, tables, tokens, objects, mcp, model, profiles, as, tokenOf, cookie: SESSION_COOKIE };
}

/** The events of a stream of server-sent events, in order. */
export async function eventsOf(response: Response): Promise<{ event: string; data: Record<string, unknown> }[]> {
  const text = await response.text();
  return text
    .split('\n\n')
    .map((chunk) => {
      const event = /^event: (.*)$/m.exec(chunk)?.[1];
      const data = /^data: (.*)$/m.exec(chunk)?.[1];
      return event && data ? { event, data: JSON.parse(data) as Record<string, unknown> } : null;
    })
    .filter((e): e is { event: string; data: Record<string, unknown> } => e !== null);
}
