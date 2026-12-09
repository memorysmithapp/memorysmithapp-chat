import { describe, expect, it } from 'vitest';
import { REQUEST_HEADER, SESSION_COOKIE, SIGN_IN_COOKIE, VERSION_HEADER } from './app.js';
import { hashOf } from './auth/client.js';
import { SETTING_VARIABLES, settingsOf } from './settings.js';
import { FakeProfiles, settings, subscriptionOf, world } from './test-support.js';

const cookieValue = (response: Response, name: string) =>
  response.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))?.split(';')[0]?.slice(name.length + 1);

describe('the health of the API', () => {
  it('says what the environment serves and the MemorySmith it pairs with', async () => {
    const { app } = await world();
    const response = await app.request('/api/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: 'ok',
      environment: 'staging',
      version: '0.1.0',
      commit: 'abc1234',
      memorysmith: 'https://stg.memorysmith.app',
    });
    expect(response.headers.get(VERSION_HEADER)).toBe('0.1.0');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('serves nothing outside /api', async () => {
    const { app } = await world();
    expect((await app.request('/health')).status).toBe(404);
  });
});

describe('the settings of the function', () => {
  const env = Object.fromEntries(Object.entries(SETTING_VARIABLES).map(([key, variable]) => [variable, key === 'modelProfiles' ? '{"a":"b"}' : `value-${key}`]));

  it('are read from its variables', () => {
    expect(settingsOf(env).modelProfiles).toEqual({ a: 'b' });
  });

  it.each(Object.values(SETTING_VARIABLES))('refuse to start without %s', (name) => {
    expect(() => settingsOf({ ...env, [name]: ' ' })).toThrow(`The function has no ${name}.`);
  });
});

describe('the sign-in, as a connector of MemorySmith (RN-AUTH-001)', () => {
  it('serves its client metadata document, whose client_id is its own URL', async () => {
    const { app } = await world();
    const body = (await (await app.request('/api/oauth/client.json')).json()) as Record<string, unknown>;
    expect(body['client_id']).toBe('https://chat.stg.memorysmith.app/api/oauth/client.json');
    expect(body['redirect_uris']).toEqual(['https://chat.stg.memorysmith.app/api/auth/callback']);
    expect(body['client_name']).toBe('MemorySmith Chat (staging)');
    expect(body['token_endpoint_auth_method']).toBe('none');
  });

  it('sends the person to the MemorySmith of its environment, with PKCE', async () => {
    const { app } = await world();
    const response = await app.request('/api/auth/sign-in');
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get('location')!);
    expect(location.origin).toBe('https://mcp.stg.memorysmith.app');
    expect(location.pathname).toBe('/authorize');
    expect(location.searchParams.get('client_id')).toBe('https://chat.stg.memorysmith.app/api/oauth/client.json');
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    expect(location.searchParams.get('state')).toBe(cookieValue(response, SIGN_IN_COOKIE));
  });

  it('opens a session kept by the chat, the browser holding only a cookie', async () => {
    const { app, tables } = await world();
    const start = await app.request('/api/auth/sign-in');
    const state = cookieValue(start, SIGN_IN_COOKIE)!;
    const callback = await app.request(`/api/auth/callback?code=c1&state=${state}`, { headers: { cookie: `${SIGN_IN_COOKIE}=${state}` } });
    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe('/');
    const secret = cookieValue(callback, SESSION_COOKIE)!;
    const setCookie = callback.headers.getSetCookie().find((c) => c.startsWith(SESSION_COOKIE))!;
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/Secure/);
    // The table keeps the hash of the secret, never the secret.
    expect(tables.sessions.items.has(`SESSION#${hashOf(secret)}\u0000SESSION`)).toBe(true);
    const me = await app.request('/api/me', { headers: { cookie: `${SESSION_COOKIE}=${secret}` } });
    expect(me.status).toBe(200);
    expect(((await me.json()) as Record<string, unknown>)['email']).toBe('ana@example.com');

    const out = await app.request('/api/auth/sign-out', { method: 'POST', headers: { cookie: `${SESSION_COOKIE}=${secret}`, [REQUEST_HEADER]: '1' } });
    expect(out.status).toBe(200);
    expect((await app.request('/api/me', { headers: { cookie: `${SESSION_COOKIE}=${secret}` } })).status).toBe(401);
  });

  it('refuses a callback from a browser that did not start the sign-in', async () => {
    const { app } = await world();
    const start = await app.request('/api/auth/sign-in');
    const state = cookieValue(start, SIGN_IN_COOKIE)!;
    const callback = await app.request(`/api/auth/callback?code=c1&state=${state}`, { headers: { cookie: `${SIGN_IN_COOKIE}=other` } });
    expect(callback.headers.get('location')).toBe('/?sign-in=invalid_state');
    expect(cookieValue(callback, SESSION_COOKIE)).toBeUndefined();
  });

  it('uses a pending sign-in once', async () => {
    const { app } = await world();
    const state = cookieValue(await app.request('/api/auth/sign-in'), SIGN_IN_COOKIE)!;
    const headers = { cookie: `${SIGN_IN_COOKIE}=${state}` };
    await app.request(`/api/auth/callback?code=c1&state=${state}`, { headers });
    const again = await app.request(`/api/auth/callback?code=c1&state=${state}`, { headers });
    expect(again.headers.get('location')).toBe('/?sign-in=expired');
  });
});

describe('who the API accepts (RN-AUTH-002)', () => {
  it('refuses a request with no token', async () => {
    const { app } = await world();
    const response = await app.request('/api/me');
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: 'unauthenticated' });
  });

  it('refuses an expired token', async () => {
    const { app, keys } = await world();
    const token = await keys.sign({ sub: 'person-ana' }, { expiresIn: Math.floor(Date.now() / 1000) - 60 });
    expect((await app.request('/api/me', { headers: { authorization: `Bearer ${token}` } })).status).toBe(401);
  });

  it('refuses a token of the other environment', async () => {
    const { app, keys } = await world();
    const token = await keys.sign({ sub: 'person-ana' }, { issuer: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_production' });
    expect((await app.request('/api/me', { headers: { authorization: `Bearer ${token}` } })).status).toBe(401);
  });

  it('refuses a token issued to another client, or an id token', async () => {
    const { app, keys } = await world();
    for (const claims of [{ client_id: 'other' }, { token_use: 'id' }]) {
      const token = await keys.sign({ sub: 'person-ana', ...claims });
      expect((await app.request('/api/me', { headers: { authorization: `Bearer ${token}` } })).status).toBe(401);
    }
  });

  it('refreshes a session whose token is about to expire, through MemorySmith', async () => {
    const { app, deps, keys, tokens } = await world();
    await deps.sessions.put(hashOf('s1'), {
      personId: 'person-ana',
      email: 'ana@example.com',
      accessToken: await keys.sign({ sub: 'person-ana' }, { expiresIn: Math.floor(Date.now() / 1000) + 30 }),
      refreshToken: 'refresh-1',
      accessExpiresAt: Math.floor(Date.now() / 1000) + 30,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    });
    expect((await app.request('/api/me', { headers: { cookie: `${SESSION_COOKIE}=s1` } })).status).toBe(200);
    expect(tokens.refreshes).toBe(1);
  });

  it('ends a session whose refresh MemorySmith refuses', async () => {
    const { app, deps, keys, tokens } = await world();
    tokens.issue = async () => null;
    await deps.sessions.put(hashOf('s1'), {
      personId: 'person-ana',
      email: '',
      accessToken: await keys.sign({ sub: 'person-ana' }, { expiresIn: Math.floor(Date.now() / 1000) - 10 }),
      refreshToken: 'refresh-1',
      accessExpiresAt: Math.floor(Date.now() / 1000) - 10,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    });
    expect((await app.request('/api/me', { headers: { cookie: `${SESSION_COOKIE}=s1` } })).status).toBe(401);
    expect(await deps.sessions.get(hashOf('s1'))).toBeUndefined();
  });

  it('refuses a change without the request header, which another site cannot send', async () => {
    const { app, tokenOf } = await world();
    const response = await app.request('/api/projects', {
      method: 'POST',
      headers: { authorization: `Bearer ${await tokenOf()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'P' }),
    });
    expect(response.status).toBe(403);
  });
});

describe('the face and the name, as MemorySmith shows them (RN-AUTH-004)', () => {
  it('reads them from MemorySmith with the person\'s own token, at every load', async () => {
    const profiles = new FakeProfiles({ name: 'Ana Souza', avatar: 'upload', picture: 'data:image/png;base64,iVBORw0KGgo=' });
    const { as, tokenOf } = await world({ profiles });
    const me = (await (await as('/api/me')).json()) as { profile: unknown };
    expect(me.profile).toEqual({ name: 'Ana Souza', avatar: 'upload', picture: 'data:image/png;base64,iVBORw0KGgo=' });
    profiles.profile = { name: 'Ana Souza', avatar: 'initials', picture: null };
    expect(((await (await as('/api/me')).json()) as { profile: unknown }).profile).toEqual({ name: 'Ana Souza', avatar: 'initials', picture: null });
    expect(profiles.tokens).toHaveLength(2);
    expect(profiles.tokens[0]?.split('.')[1]).toBe((await tokenOf()).split('.')[1]);
  });

  it('answers no profile when MemorySmith does not, and the rest of the person still', async () => {
    const { as } = await world({ profiles: new FakeProfiles(null) });
    const response = await as('/api/me');
    expect(response.status).toBe(200);
    const me = (await response.json()) as { profile: unknown; email: string; subscription: unknown };
    expect(me.profile).toBeNull();
    expect(me.email).toBe('ana@example.com');
    expect(me.subscription).not.toBeNull();
  });
});

describe('the subscription admits the person (RN-SUB-002)', () => {
  it.each([
    ['no subscription', [], 'no_subscription'],
    ['a suspended one', [subscriptionOf({ status: 'suspended' })], 'subscription_suspended'],
    ['a canceled one', [subscriptionOf({ status: 'canceled' })], 'subscription_canceled'],
  ] as const)('refuses a person with %s, saying why', async (_, subscriptions, code) => {
    const { as } = await world({ subscriptions: [...subscriptions] });
    const me = (await (await as('/api/me')).json()) as Record<string, Record<string, string>>;
    expect(me['subscription']).toBeNull();
    expect(me['refusal']!['code']).toBe(code);
    const response = await as('/api/projects');
    expect(response.status).toBe(403);
    const body = (await response.json()) as Record<string, string>;
    expect(body['error']).toBe(code);
    expect(body['message']).toMatch(/owner of MemorySmith Chat/);
  });

  it('admits a trial', async () => {
    const { as } = await world({ subscriptions: [subscriptionOf({ status: 'trial' })] });
    expect((await as('/api/projects')).status).toBe(200);
  });

  it('lists only the models of the entitlement, and accepts no other (RN-SUB-003)', async () => {
    const { as } = await world();
    const { models } = (await (await as('/api/models')).json()) as { models: { id: string }[] };
    expect(models.map((m) => m.id).sort()).toEqual(['amazon.nova-lite', 'amazon.nova-micro']);
    const refused = await as('/api/conversations', { method: 'POST', json: { model: 'amazon.nova-pro' } });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: 'model_not_allowed' });
  });
});
