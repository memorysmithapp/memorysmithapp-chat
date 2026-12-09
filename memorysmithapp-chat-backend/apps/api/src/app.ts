/**
 * The routes of the API, all under `/api`, the path the distribution sends to
 * this function (ADR-004).
 *
 * - `/api/health`, which the smoke of a delivery reads;
 * - the sign-in, as a connector of the MemorySmith of the environment (ADR-007);
 * - everything else, for a person signed in whose chat subscription admits
 *   them (RN-SUB-002), on the data of that subscription only (INV-09).
 */

import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { streamSSE } from 'hono/streaming';
import { teamInputOf, type Team } from './domain/teams.js';
import { attachmentTypeOf, MAX_READ_ATTACHMENTS, UPLOAD_SECONDS } from './domain/attachments.js';
import { CATALOG, modelOf } from './domain/catalog.js';
import { newId } from './domain/keys.js';
import { admissionOf, mayUse, type Subscription } from './domain/subscription.js';
import { inferenceOf, MAX_READ_NOTEBOOKS } from './domain/notebooks.js';
import { monthOf, renewalOf } from './domain/usage.js';
import { authorizeUrlOf, clientMetadataOf, hashOf, newSecret, type TokenEndpoint } from './auth/client.js';
import { SESSION_SECONDS, SIGN_IN_SECONDS, type Sessions } from './auth/sessions.js';
import type { Profiles } from './auth/profile.js';
import type { Identity, TokenVerifier } from './auth/tokens.js';
import type { Model } from './bedrock/model.js';
import type { Mcp } from './mcp/client.js';
import type { Attachment, Conversation, Project, SubscriptionData } from './store/data.js';
import type { Objects } from './store/objects.js';
import type { Subscriptions } from './store/subscriptions.js';
import { run, type RunEvent } from './run/loop.js';
import { contextOf } from './run/context.js';
import type { Settings } from './settings.js';

/** The header every answer carries, so a client can tell which version answered. */
export const VERSION_HEADER = 'x-memorysmith-chat-version';
/** The header every request that changes something carries: a page of another site cannot send it. */
export const REQUEST_HEADER = 'x-memorysmith-chat';
export const SESSION_COOKIE = '__Host-chat-session';
export const SIGN_IN_COOKIE = '__Host-chat-sign-in';

export interface Deps {
  readonly sessions: Sessions;
  readonly verifier: TokenVerifier;
  readonly tokens: TokenEndpoint;
  readonly subscriptions: Subscriptions;
  readonly dataOf: (subscriptionId: string) => SubscriptionData;
  readonly objects: Objects;
  readonly model: Model;
  readonly mcp: Mcp;
  readonly profiles: Profiles;
}

type Env = {
  Variables: {
    identity: Identity;
    accessToken: string;
    subscription: Subscription;
    data: SubscriptionData;
  };
};

const now = () => Math.floor(Date.now() / 1000);

const cookieOptions = (maxAge: number) =>
  ({ path: '/', secure: true, httpOnly: true, sameSite: 'Lax', maxAge }) as const;

const jsonOf = async (c: Context): Promise<Record<string, unknown>> => {
  try {
    const body: unknown = await c.req.json();
    return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** The identifiers of a list of notebooks a request sends, each once. */
const notebookListOf = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string').map((v) => v.trim().slice(0, 64)).filter(Boolean))] : [];

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** Reads a JSON list a MemorySmith tool answered with, keeping objects only. */
const listOf = (raw: string): Record<string, unknown>[] => {
  try {
    const parsed: unknown = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : Array.isArray((parsed as Record<string, unknown>)?.['profiles']) ? (parsed as Record<string, unknown[]>)['profiles']! : [];
    return list.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null);
  } catch {
    return [];
  }
};

/** A notebook as the conversation's settings show it, from what `list_notebooks` answers. */
export interface NotebookEntry {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly noteCount: number;
  readonly ownership: 'own' | 'shared';
  readonly owner: string | null;
  readonly access: 'own' | 'reader' | 'content-editor' | 'notebook-editor';
  /** Whether it may be a conversation's main notebook: a notebook shared as `reader` writes nothing. */
  readonly writable: boolean;
  readonly tags: string[];
  readonly personalTags: string[];
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

export function notebooksOf(raw: string): NotebookEntry[] {
  return listOf(raw)
    .map((n): NotebookEntry => {
      const ownership = n['ownership'] === 'shared' ? 'shared' : 'own';
      const granted = String(n['access'] ?? '');
      const access = ownership === 'own' ? 'own' : granted === 'notebook-editor' || granted === 'content-editor' ? granted : 'reader';
      const owner = n['owner'];
      return {
        id: String(n['notebookId'] ?? n['id'] ?? ''),
        name: String(n['name'] ?? ''),
        description: String(n['description'] ?? ''),
        noteCount: Number(n['noteCount'] ?? 0),
        ownership,
        owner: typeof owner === 'string' ? owner : typeof owner === 'object' && owner !== null ? String((owner as Record<string, unknown>)['email'] ?? (owner as Record<string, unknown>)['name'] ?? '') || null : null,
        access,
        writable: access !== 'reader',
        tags: strings(n['tags']),
        personalTags: strings(n['personalTags']),
      };
    })
    .filter((n) => n.id);
}

export function appOf(settings: Settings, deps: Deps): Hono<Env> {
  const app = new Hono<Env>().basePath('/api');

  app.use('*', async (c, next) => {
    await next();
    c.header(VERSION_HEADER, settings.version);
    if (!c.res.headers.get('content-type')?.includes('text/event-stream')) c.header('cache-control', 'no-store');
  });

  // A page of another site cannot set this header without a preflight the API never answers.
  app.use('*', async (c, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && c.req.header(REQUEST_HEADER) !== '1') {
      return c.json({ error: 'forbidden', message: `A request that changes something carries ${REQUEST_HEADER}: 1.` }, 403);
    }
    await next();
  });

  app.get('/health', (c) =>
    c.json({
      status: 'ok',
      environment: settings.environment,
      version: settings.version,
      commit: settings.commit,
      memorysmith: settings.memorysmith,
    }),
  );

  // ---- Sign-in (ADR-007) ------------------------------------------------------

  app.get('/oauth/client.json', (c) => c.json(clientMetadataOf(settings.chatOrigin, settings.environment)));

  app.get('/auth/sign-in', async (c) => {
    const state = newSecret();
    const verifier = newSecret();
    await deps.sessions.putSignIn(hashOf(state), { verifier, expiresAt: now() + SIGN_IN_SECONDS });
    setCookie(c, SIGN_IN_COOKIE, state, cookieOptions(SIGN_IN_SECONDS));
    return c.redirect(authorizeUrlOf({ memorysmithMcp: settings.memorysmithMcp, chatOrigin: settings.chatOrigin, state, verifier }), 302);
  });

  app.get('/auth/callback', async (c) => {
    const fail = (reason: string) => {
      deleteCookie(c, SIGN_IN_COOKIE, { path: '/', secure: true });
      return c.redirect(`/?sign-in=${encodeURIComponent(reason)}`, 302);
    };
    const { code, state, error } = c.req.query();
    if (error) return fail(error);
    // The browser that finishes the sign-in is the one that started it.
    if (!code || !state || getCookie(c, SIGN_IN_COOKIE) !== state) return fail('invalid_state');
    const pending = await deps.sessions.takeSignIn(hashOf(state));
    if (!pending) return fail('expired');
    const issued = await deps.tokens.exchange(code, pending.verifier);
    if (!issued) return fail('refused');
    const identity = await deps.verifier.verify(issued.accessToken);
    if (!identity) return fail('invalid_token');
    const secret = newSecret();
    await deps.sessions.put(hashOf(secret), {
      personId: identity.personId,
      email: identity.email,
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
      accessExpiresAt: identity.expiresAt,
      expiresAt: now() + SESSION_SECONDS,
    });
    deleteCookie(c, SIGN_IN_COOKIE, { path: '/', secure: true });
    setCookie(c, SESSION_COOKIE, secret, cookieOptions(SESSION_SECONDS));
    return c.redirect('/', 302);
  });

  app.post('/auth/sign-out', async (c) => {
    const secret = getCookie(c, SESSION_COOKIE);
    if (secret) await deps.sessions.delete(hashOf(secret));
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
    return c.json({ signedOut: true });
  });

  // ---- Who is asking (RN-AUTH-002) ---------------------------------------------

  /** The person a request comes from: a bearer token of this environment, or a session kept by the chat. */
  const authenticate = async (c: Context<Env>): Promise<{ identity: Identity; accessToken: string } | null> => {
    const authorization = c.req.header('authorization');
    if (authorization?.startsWith('Bearer ')) {
      const accessToken = authorization.slice('Bearer '.length);
      const identity = await deps.verifier.verify(accessToken);
      return identity ? { identity, accessToken } : null;
    }
    const secret = getCookie(c, SESSION_COOKIE);
    if (!secret) return null;
    const hash = hashOf(secret);
    let session = await deps.sessions.get(hash);
    if (!session) return null;
    if (session.accessExpiresAt - now() < 300) {
      const issued = session.refreshToken ? await deps.tokens.refresh(session.refreshToken) : null;
      const identity = issued ? await deps.verifier.verify(issued.accessToken) : null;
      if (!issued || !identity || identity.personId !== session.personId) {
        await deps.sessions.delete(hash);
        return null;
      }
      session = {
        ...session,
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken ?? session.refreshToken,
        accessExpiresAt: identity.expiresAt,
      };
      await deps.sessions.put(hash, session);
    }
    const identity = await deps.verifier.verify(session.accessToken);
    return identity ? { identity, accessToken: session.accessToken } : null;
  };

  const signedIn = new Hono<Env>();
  signedIn.use('*', async (c, next) => {
    const who = await authenticate(c);
    if (!who) return c.json({ error: 'unauthenticated', message: 'Sign in with your MemorySmith account.' }, 401);
    c.set('identity', who.identity);
    c.set('accessToken', who.accessToken);
    await next();
  });

  const summaryOf = async (subscription: Subscription, data: SubscriptionData) => {
    const today = new Date();
    const usage = await data.usage(monthOf(today));
    return {
      status: subscription.status,
      models: CATALOG.filter((model) => subscription.models.includes(model.id)).map(({ id, name, provider, price, documents, images }) => ({
        id,
        name,
        provider,
        price,
        documents,
        images,
      })),
      storage: { usedBytes: await data.storageUsed(), quotaBytes: subscription.storageQuotaBytes },
      usage: { month: monthOf(today), costUsd: usage.costUsd, quotaUsd: subscription.usageQuotaUsd, renewsOn: renewalOf(today) },
      subagents: subscription.subagents,
    };
  };

  signedIn.get('/me', async (c) => {
    const identity = c.get('identity');
    const [subscription, profile] = await Promise.all([
      deps.subscriptions.ofPerson(identity.personId),
      deps.profiles.of(c.get('accessToken')),
    ]);
    const admission = admissionOf(subscription);
    return c.json({
      email: identity.email,
      // The face and the name MemorySmith shows, read now and kept nowhere (RN-AUTH-004).
      profile,
      environment: settings.environment,
      memorysmith: settings.memorysmith,
      subscription: admission.ok ? await summaryOf(admission.subscription, deps.dataOf(admission.subscription.id)) : null,
      refusal: admission.ok ? null : { code: admission.code, message: admission.message },
    });
  });

  // ---- Everything else needs an admitted subscription (RN-SUB-002) -----------

  const admitted = new Hono<Env>();
  admitted.use('*', async (c, next) => {
    const admission = admissionOf(await deps.subscriptions.ofPerson(c.get('identity').personId));
    if (!admission.ok) return c.json({ error: admission.code, message: admission.message }, 403);
    c.set('subscription', admission.subscription);
    // The one place the data is opened: with the subscription the token resolved to (INV-09).
    c.set('data', deps.dataOf(admission.subscription.id));
    await next();
  });

  /** Whether the person reaches the notebooks a conversation names, and may write in its main one; null when they do. */
  const notebooksRefused = async (
    accessToken: string,
    main: string | null,
    read: readonly string[],
  ): Promise<{ body: { error: string; message: string }; status: 400 | 502 } | null> => {
    if (!main && read.length === 0) return null;
    const session = await deps.mcp.open(accessToken);
    const outcome = await session.call('list_notebooks', {});
    if (outcome.isError) return { body: { error: 'memorysmith', message: outcome.text }, status: 502 };
    const reached = new Map(notebooksOf(outcome.text).map((n) => [n.id, n]));
    const missing = [...(main ? [main] : []), ...read].find((id) => !reached.has(id));
    if (missing) return { body: { error: 'invalid', message: `You do not reach the notebook ${missing} in MemorySmith.` }, status: 400 };
    if (main && !reached.get(main)!.writable) {
      return { body: { error: 'invalid', message: `The notebook ${reached.get(main)!.name} is shared with you to read only: it can only be an auxiliary notebook.` }, status: 400 };
    }
    return null;
  };

  admitted.get('/models', (c) => {
    const subscription = c.get('subscription');
    return c.json({ models: CATALOG.filter((model) => mayUse(subscription, model.id)).map(({ id, name, provider }) => ({ id, name, provider })) });
  });

  // ---- MemorySmith, read live (RN-CTX-002) -------------------------------------

  admitted.get('/memorysmith/notebooks', async (c) => {
    const session = await deps.mcp.open(c.get('accessToken'));
    const outcome = await session.call('list_notebooks', {});
    if (outcome.isError) return c.json({ error: 'memorysmith', message: outcome.text }, 502);
    return c.json({ notebooks: notebooksOf(outcome.text) });
  });

  admitted.get('/memorysmith/notebooks/:notebook/profiles', async (c) => {
    const session = await deps.mcp.open(c.get('accessToken'));
    const outcome = await session.call('list_agent_profiles', { notebook: c.req.param('notebook') });
    if (outcome.isError) return c.json({ error: 'memorysmith', message: outcome.text }, 502);
    return c.json({
      profiles: listOf(outcome.text).map((p) => ({ name: String(p['name'] ?? ''), description: String(p['description'] ?? '') })).filter((p) => p.name),
    });
  });

  admitted.get('/memorysmith/whoami', async (c) => {
    const session = await deps.mcp.open(c.get('accessToken'));
    const outcome = await session.call('whoami', {});
    return c.json({ text: outcome.text, isError: outcome.isError });
  });

  // ---- Projects (RN-STO-004) ---------------------------------------------------

  admitted.get('/projects', async (c) => c.json({ projects: await c.get('data').projects() }));

  admitted.post('/projects', async (c) => {
    const body = await jsonOf(c);
    const name = text(body['name'], 120);
    if (!name) return c.json({ error: 'invalid', message: 'A project has a name.' }, 400);
    const at = new Date().toISOString();
    const project: Project = { id: newId(), name, instructions: text(body['instructions'], 20_000), createdAt: at, updatedAt: at };
    await c.get('data').putProject(project);
    return c.json({ project }, 201);
  });

  admitted.put('/projects/:id', async (c) => {
    const data = c.get('data');
    const project = await data.project(c.req.param('id'));
    if (!project) return c.json({ error: 'not_found' }, 404);
    const body = await jsonOf(c);
    const next: Project = {
      ...project,
      name: text(body['name'], 120) || project.name,
      instructions: typeof body['instructions'] === 'string' ? text(body['instructions'], 20_000) : project.instructions,
      updatedAt: new Date().toISOString(),
    };
    await data.putProject(next);
    return c.json({ project: next });
  });

  const deleteObjects = async (data: SubscriptionData, attachments: readonly Attachment[]) => {
    for (const attachment of attachments) await deps.objects.delete(data.objectKeyOf(attachment.id));
  };

  admitted.delete('/projects/:id', async (c) => {
    const data = c.get('data');
    const id = c.req.param('id');
    if (!(await data.project(id))) return c.json({ error: 'not_found' }, 404);
    for (const conversation of (await data.conversations()).filter((conv) => conv.projectId === id)) {
      await deleteObjects(data, (await data.deleteConversation(conversation.id)).attachments);
    }
    for (const attachment of (await data.attachments()).filter((a) => a.projectId === id)) {
      await data.deleteAttachment(attachment);
      await deleteObjects(data, [attachment]);
    }
    await data.deleteProject(id);
    return c.json({ deleted: true });
  });

  // ---- Conversations -------------------------------------------------------------

  admitted.get('/conversations', async (c) => {
    const conversations = (await c.get('data').conversations()).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    return c.json({ conversations });
  });

  admitted.post('/conversations', async (c) => {
    const data = c.get('data');
    const subscription = c.get('subscription');
    const body = await jsonOf(c);
    const projectId = text(body['projectId'], 64) || null;
    if (projectId && !(await data.project(projectId))) return c.json({ error: 'not_found', message: 'There is no such project.' }, 404);
    const teamId = text(body['teamId'], 64) || null;
    const team = teamId ? await data.team(teamId) : undefined;
    if (teamId && !team) return c.json({ error: 'not_found', message: 'There is no such team.' }, 404);
    // A team runs on the model its lead runs on; one agent, on the model chosen (RN-CHAT-001).
    const model = team ? team.lead.model : text(body['model'], 100) || subscription.models[0] || '';
    if (!mayUse(subscription, model)) {
      return c.json({ error: 'model_not_allowed', message: `The model ${model} is not allowed here.` }, 403);
    }
    const notebook = team?.lead.profile?.notebook ?? (text(body['notebook'], 64) || null);
    const readNotebooks = notebookListOf(body['readNotebooks']).filter((id) => id !== notebook);
    if (readNotebooks.length > MAX_READ_NOTEBOOKS) return c.json({ error: 'invalid', message: `A conversation reads at most ${MAX_READ_NOTEBOOKS} auxiliary notebooks.` }, 400);
    const inference = inferenceOf(body['inference']);
    if (!inference.ok) return c.json({ error: 'invalid', message: inference.reason }, 400);
    const refused = await notebooksRefused(c.get('accessToken'), team?.lead.profile ? null : notebook, readNotebooks);
    if (refused) return c.json(refused.body, refused.status);
    const at = new Date().toISOString();
    const conversation: Conversation = {
      id: newId(),
      title: text(body['title'], 120) || 'New conversation',
      projectId,
      teamId,
      notebook,
      readNotebooks,
      inference: inference.settings,
      profile: team ? (team.lead.profile?.name ?? null) : text(body['profile'], 120) || null,
      model,
      messageCount: 0,
      bytes: 0,
      costUsd: 0,
      createdAt: at,
      updatedAt: at,
    };
    await data.putConversation(conversation);
    return c.json({ conversation }, 201);
  });

  admitted.get('/conversations/:id', async (c) => {
    const data = c.get('data');
    const conversation = await data.conversation(c.req.param('id'));
    if (!conversation) return c.json({ error: 'not_found' }, 404);
    return c.json({ conversation, messages: await data.messages(conversation.id) });
  });

  admitted.put('/conversations/:id', async (c) => {
    const data = c.get('data');
    const conversation = await data.conversation(c.req.param('id'));
    if (!conversation) return c.json({ error: 'not_found' }, 404);
    const body = await jsonOf(c);
    const subscription = c.get('subscription');
    let next: Conversation = { ...conversation, title: text(body['title'], 120) || conversation.title, updatedAt: new Date().toISOString() };

    // The settings of the gear (RN-CHAT-001, RN-NBK-001, RN-CHAT-005): each one changes only when the body names it.
    if ('teamId' in body) {
      const teamId = text(body['teamId'], 64) || null;
      const chosen = teamId ? await data.team(teamId) : undefined;
      if (teamId && !chosen) return c.json({ error: 'not_found', message: 'There is no such team.' }, 404);
      next = { ...next, teamId };
      // Under a team, the lead says the model, the main notebook and the profile.
      if (chosen) {
        next = { ...next, model: chosen.lead.model, profile: chosen.lead.profile?.name ?? null, ...(chosen.lead.profile ? { notebook: chosen.lead.profile.notebook } : {}) };
      }
    }
    const team = next.teamId ? await data.team(next.teamId) : undefined;
    if ('model' in body) {
      const model = text(body['model'], 100);
      if (team && model !== team.lead.model) {
        return c.json({ error: 'model_not_allowed', message: `A conversation answered by the team ${team.name} runs on ${team.lead.model}, the model its lead runs on.` }, 403);
      }
      next = { ...next, model };
    }
    if (!mayUse(subscription, next.model)) {
      return c.json({ error: 'model_not_allowed', message: `The model ${next.model} is not allowed here.` }, 403);
    }
    const notebookChanged = 'notebook' in body && !team?.lead.profile;
    if (notebookChanged) {
      const notebook = text(body['notebook'], 64) || null;
      next = { ...next, notebook, ...(notebook !== conversation.notebook ? { profile: null } : {}) };
    }
    if ('profile' in body && !team) next = { ...next, profile: text(body['profile'], 120) || null };
    if ('readNotebooks' in body || notebookChanged) {
      const readNotebooks = ('readNotebooks' in body ? notebookListOf(body['readNotebooks']) : [...(next.readNotebooks ?? [])]).filter((id) => id !== next.notebook);
      if (readNotebooks.length > MAX_READ_NOTEBOOKS) return c.json({ error: 'invalid', message: `A conversation reads at most ${MAX_READ_NOTEBOOKS} auxiliary notebooks.` }, 400);
      next = { ...next, readNotebooks };
    }
    if ('inference' in body) {
      const inference = inferenceOf(body['inference']);
      if (!inference.ok) return c.json({ error: 'invalid', message: inference.reason }, 400);
      next = { ...next, inference: inference.settings };
    }
    const added = (next.readNotebooks ?? []).filter((id) => !(conversation.readNotebooks ?? []).includes(id));
    const mainChanged = notebookChanged && next.notebook !== conversation.notebook ? next.notebook : null;
    if (mainChanged || added.length > 0) {
      const refused = await notebooksRefused(c.get('accessToken'), mainChanged, added);
      if (refused) return c.json(refused.body, refused.status);
    }
    await data.putConversation(next);
    return c.json({ conversation: next });
  });

  /** The model calls of a conversation, as the gear shows them: what was sent and what came back, without their text. */
  admitted.get('/conversations/:id/calls', async (c) => {
    const data = c.get('data');
    const conversation = await data.conversation(c.req.param('id'));
    if (!conversation) return c.json({ error: 'not_found' }, 404);
    return c.json({ calls: await data.callsOf(conversation) });
  });

  /** The context a run of the conversation would start with now, read from MemorySmith and kept nowhere (RN-CTX-002). */
  admitted.get('/conversations/:id/context', async (c) => {
    const data = c.get('data');
    const conversation = await data.conversation(c.req.param('id'));
    if (!conversation) return c.json({ error: 'not_found' }, 404);
    const team = conversation.teamId ? ((await data.team(conversation.teamId)) ?? null) : null;
    const model = modelOf(conversation.model);
    if (!model) return c.json({ error: 'model_not_allowed', message: `The model ${conversation.model} is not in the catalog.` }, 409);
    const project = conversation.projectId ? await data.project(conversation.projectId) : undefined;
    try {
      const session = await deps.mcp.open(c.get('accessToken'));
      const sections = await contextOf({
        session,
        environment: settings.environment,
        email: c.get('identity').email,
        model,
        notebook: team?.lead.profile?.notebook ?? conversation.notebook,
        readNotebooks: conversation.readNotebooks ?? [],
        profile: team ? (team.lead.profile?.name ?? null) : conversation.profile,
        projectInstructions: project?.instructions ?? null,
        team,
        today: new Date().toISOString().slice(0, 10),
        attachmentNote: null,
      });
      return c.json({ sections, tools: session.tools.map(({ name, readOnly }) => ({ name, readOnly })) });
    } catch (error) {
      return c.json({ error: 'memorysmith', message: error instanceof Error ? error.message : 'MemorySmith did not answer.' }, 502);
    }
  });

  admitted.delete('/conversations/:id', async (c) => {
    const data = c.get('data');
    if (!(await data.conversation(c.req.param('id')))) return c.json({ error: 'not_found' }, 404);
    await deleteObjects(data, (await data.deleteConversation(c.req.param('id'))).attachments);
    return c.json({ deleted: true });
  });

  // ---- A run: the person's message answered, streamed (RN-CHAT-001) -------------

  admitted.post('/conversations/:id/messages', async (c) => {
    const data = c.get('data');
    const subscription = c.get('subscription');
    const identity = c.get('identity');
    let conversation = await data.conversation(c.req.param('id'));
    if (!conversation) return c.json({ error: 'not_found' }, 404);
    const body = await jsonOf(c);
    const message = text(body['text'], 100_000);
    if (!message) return c.json({ error: 'invalid', message: 'The message is empty.' }, 400);
    const model = text(body['model'], 100) || conversation.model;
    if ((await data.storageUsed()) >= subscription.storageQuotaBytes) {
      return c.json({ error: 'storage_quota', message: 'Your subscription has no storage left. Delete conversations or attachments to make room.' }, 403);
    }
    const team: Team | null = conversation.teamId ? ((await data.team(conversation.teamId)) ?? null) : null;
    if (conversation.teamId && !team) return c.json({ error: 'not_found', message: 'The team of this conversation was deleted.' }, 409);
    const project = conversation.projectId ? await data.project(conversation.projectId) : undefined;
    const attachments = (await data.attachments())
      .filter((a) => a.state === 'ready' && (a.conversationId === conversation!.id || (project && a.projectId === project.id)))
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
      .slice(0, MAX_READ_ATTACHMENTS);

    if (conversation.messageCount === 0 && conversation.title === 'New conversation') {
      conversation = { ...conversation, title: message.replace(/\s+/g, ' ').slice(0, 60) };
    }
    if (model !== conversation.model && modelOf(model)) conversation = { ...conversation, model };
    await data.putConversation(conversation);

    const runId = newId();
    await data.startRun(runId);
    const controller = new AbortController();
    const started = conversation;

    return streamSSE(c, async (stream) => {
      stream.onAbort(() => controller.abort());
      const send = (event: string, payload: unknown) => stream.writeSSE({ event, data: JSON.stringify(payload) }).catch(() => {});
      // A comment every ten seconds keeps the distribution reading while a tool or a subagent works.
      const ping = setInterval(() => void stream.write(': ping\n\n').catch(() => {}), 10_000);
      try {
        await send('run', { runId, conversation: started });
        let session;
        try {
          session = await deps.mcp.open(c.get('accessToken'));
        } catch (error) {
          await send('error', { code: 'memorysmith', message: error instanceof Error ? error.message : 'MemorySmith did not answer.', depth: 0, delegation: null });
          await send('done', { stopReason: 'error', conversation: started, costUsd: 0 });
          return;
        }
        const outcome = await run(
          {
            runId,
            environment: settings.environment,
            email: identity.email,
            subscription,
            conversation: started,
            projectInstructions: project?.instructions ?? null,
            attachments,
            team,
            model,
            text: message,
            modelProfiles: settings.modelProfiles,
            guardrail: { id: settings.guardrailId, version: settings.guardrailVersion },
          },
          {
            model: deps.model,
            session,
            data,
            reader: { read: (attachment) => deps.objects.read(data.objectKeyOf(attachment.id)) },
            emit: (event: RunEvent) => void send(event.type, event),
            signal: controller.signal,
          },
        );
        await send('done', outcome);
      } finally {
        clearInterval(ping);
      }
    });
  });

  admitted.post('/runs/:id/stop', async (c) => c.json({ stopping: await c.get('data').stopRun(c.req.param('id')) }));

  // ---- Attachments (RN-STO-002, RN-STO-003) ------------------------------------

  /** Gives back the room of uploads that never finished. */
  const sweep = async (data: SubscriptionData, attachments: Attachment[]): Promise<Attachment[]> => {
    const kept: Attachment[] = [];
    for (const attachment of attachments) {
      if (attachment.state === 'pending' && attachment.expiresAt && attachment.expiresAt < new Date().toISOString()) {
        await deps.objects.delete(data.objectKeyOf(attachment.id));
        await data.deleteAttachment(attachment);
      } else kept.push(attachment);
    }
    return kept;
  };

  admitted.get('/attachments', async (c) => {
    const data = c.get('data');
    const { projectId, conversationId } = c.req.query();
    const all = await sweep(data, await data.attachments());
    return c.json({
      attachments: all.filter(
        (a) => (!projectId || a.projectId === projectId) && (!conversationId || a.conversationId === conversationId),
      ),
    });
  });

  admitted.post('/attachments', async (c) => {
    const data = c.get('data');
    const subscription = c.get('subscription');
    const body = await jsonOf(c);
    const name = text(body['name'], 200);
    const size = typeof body['size'] === 'number' && Number.isInteger(body['size']) ? body['size'] : -1;
    const type = attachmentTypeOf(name);
    if (!type) return c.json({ error: 'unsupported', message: 'The model reads PDF, Word, Excel, CSV, HTML, text and Markdown documents, and PNG, JPEG, GIF and WebP images.' }, 400);
    if (size <= 0 || size > type.maxBytes) {
      return c.json({ error: 'too_large', message: `A ${type.kind} the model reads has at most ${(type.maxBytes / 1_000_000).toFixed(2)} MB.` }, 400);
    }
    const projectId = text(body['projectId'], 64) || null;
    const conversationId = text(body['conversationId'], 64) || null;
    if (Number(Boolean(projectId)) + Number(Boolean(conversationId)) !== 1) {
      return c.json({ error: 'invalid', message: 'An attachment belongs to one project or one conversation.' }, 400);
    }
    if (projectId && !(await data.project(projectId))) return c.json({ error: 'not_found' }, 404);
    if (conversationId && !(await data.conversation(conversationId))) return c.json({ error: 'not_found' }, 404);
    const existing = (await sweep(data, await data.attachments())).filter(
      (a) => (projectId && a.projectId === projectId) || (conversationId && a.conversationId === conversationId),
    );
    if (existing.length >= MAX_READ_ATTACHMENTS) {
      return c.json({ error: 'too_many', message: `A project or a conversation holds at most ${MAX_READ_ATTACHMENTS} attachments, what a model reads at once.` }, 400);
    }
    // The room is taken before a byte is sent, and the upload's policy allows exactly this size.
    if (!(await data.reserve(size, subscription.storageQuotaBytes))) {
      return c.json({ error: 'storage_quota', message: 'This file does not fit in the storage your subscription has left.' }, 403);
    }
    const attachment: Attachment = {
      id: newId(),
      name,
      format: type.format,
      kind: type.kind,
      size,
      projectId,
      conversationId,
      state: 'pending',
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + UPLOAD_SECONDS * 1000).toISOString(),
    };
    await data.putAttachment(attachment);
    const upload = await deps.objects.presignUpload(data.objectKeyOf(attachment.id), size, type.mediaType);
    return c.json({ attachment, upload }, 201);
  });

  admitted.post('/attachments/:id/complete', async (c) => {
    const data = c.get('data');
    const attachment = await data.attachment(c.req.param('id'));
    if (!attachment) return c.json({ error: 'not_found' }, 404);
    if (attachment.state === 'ready') return c.json({ attachment });
    const size = await deps.objects.sizeOf(data.objectKeyOf(attachment.id));
    if (size !== attachment.size) return c.json({ error: 'not_uploaded', message: 'The file has not arrived yet.' }, 409);
    const ready: Attachment = { ...attachment, state: 'ready', expiresAt: null };
    await data.putAttachment(ready);
    return c.json({ attachment: ready });
  });

  admitted.get('/attachments/:id/download', async (c) => {
    const data = c.get('data');
    const attachment = await data.attachment(c.req.param('id'));
    if (!attachment || attachment.state !== 'ready') return c.json({ error: 'not_found' }, 404);
    return c.json({ url: await deps.objects.downloadUrl(data.objectKeyOf(attachment.id), attachment.name) });
  });

  admitted.delete('/attachments/:id', async (c) => {
    const data = c.get('data');
    const attachment = await data.attachment(c.req.param('id'));
    if (!attachment) return c.json({ error: 'not_found' }, 404);
    await deps.objects.delete(data.objectKeyOf(attachment.id));
    await data.deleteAttachment(attachment);
    return c.json({ deleted: true });
  });

  // ---- Teams (RN-AGT-001, RN-AGT-002) -----------------------------------------------

  admitted.get('/teams', async (c) => c.json({ teams: await c.get('data').teams() }));

  const saveTeam = async (c: Context<Env>, existing?: Team) => {
    const data = c.get('data');
    const result = teamInputOf(await jsonOf(c), c.get('subscription'));
    if (!result.ok) return c.json({ error: 'invalid', message: result.errors.join(' '), errors: result.errors }, 400);
    if ((await data.teams()).some((t) => t.name.toLowerCase() === result.input.name.toLowerCase() && t.id !== existing?.id)) {
      return c.json({ error: 'invalid', message: `There is already a team named ${result.input.name}.` }, 400);
    }
    const at = new Date().toISOString();
    const team: Team = { ...result.input, id: existing?.id ?? newId(), createdAt: existing?.createdAt ?? at, updatedAt: at };
    await data.putTeam(team);
    return c.json({ team }, existing ? 200 : 201);
  };

  admitted.post('/teams', (c) => saveTeam(c));

  admitted.put('/teams/:id', async (c) => {
    const existing = await c.get('data').team(c.req.param('id'));
    if (!existing) return c.json({ error: 'not_found' }, 404);
    return saveTeam(c, existing);
  });

  admitted.delete('/teams/:id', async (c) => {
    const data = c.get('data');
    if (!(await data.team(c.req.param('id')))) return c.json({ error: 'not_found' }, 404);
    await data.deleteTeam(c.req.param('id'));
    return c.json({ deleted: true });
  });

  // ---- Usage (RN-USE-003) ----------------------------------------------------------

  admitted.get('/usage', async (c) => {
    const data = c.get('data');
    const month = /^\d{4}-\d{2}$/.test(c.req.query('month') ?? '') ? c.req.query('month')! : monthOf(new Date());
    const calls = await data.calls(month);
    const byConversation: Record<string, { costUsd: number; calls: number }> = {};
    const byProject: Record<string, { costUsd: number; calls: number }> = {};
    for (const call of calls) {
      const conv = (byConversation[call.conversationId] ??= { costUsd: 0, calls: 0 });
      conv.costUsd += call.costUsd;
      conv.calls += 1;
      const key = call.projectId ?? '';
      const proj = (byProject[key] ??= { costUsd: 0, calls: 0 });
      proj.costUsd += call.costUsd;
      proj.calls += 1;
    }
    return c.json({
      month,
      quotaUsd: c.get('subscription').usageQuotaUsd,
      renewsOn: renewalOf(new Date(`${month}-01T00:00:00Z`)),
      total: await data.usage(month),
      byModel: await data.usageByModel(month),
      byConversation,
      byProject,
    });
  });

  signedIn.route('/', admitted);
  app.route('/', signedIn);

  app.notFound((c) => c.json({ error: 'not_found' }, 404));

  return app;
}
