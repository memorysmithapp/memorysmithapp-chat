import { describe, expect, it } from 'vitest';
import { PICTURE_LIMIT, profileOfSession, profilesOf } from './profile.js';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

const answering = (status: number, body: unknown, seen: { url?: string; authorization?: string | null } = {}): typeof fetch =>
  (async (input: string | URL | Request, init?: RequestInit) => {
    seen.url = String(input);
    seen.authorization = new Headers(init?.headers).get('authorization');
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

describe('the profile in MemorySmith\'s session (RN-AUTH-004)', () => {
  it('takes the name, the source and the picture', () => {
    expect(profileOfSession({ user: { name: ' Ana Souza ', avatar: 'upload', picture: PNG } })).toEqual({ name: 'Ana Souza', avatar: 'upload', picture: PNG });
    expect(profileOfSession({ user: { name: 'Ana', avatar: 'initials', picture: null } })).toEqual({ name: 'Ana', avatar: 'initials', picture: null });
  });

  it('draws Gravatar for a source it does not know, or none', () => {
    expect(profileOfSession({ user: { name: 'Ana' } })?.avatar).toBe('gravatar');
    expect(profileOfSession({ user: { name: 'Ana', avatar: 'robot' } })?.avatar).toBe('gravatar');
  });

  it('passes on only a picture a browser draws without executing anything, and not past its limit', () => {
    const picture = (value: unknown) => profileOfSession({ user: { name: 'Ana', avatar: 'upload', picture: value } })?.picture;
    expect(picture('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();
    expect(picture('https://example.com/a.png')).toBeNull();
    expect(picture('data:image/png;base64,"><script>')).toBeNull();
    expect(picture(`data:image/jpeg;base64,${'A'.repeat(PICTURE_LIMIT)}`)).toBeNull();
    expect(picture('data:image/webp;base64,UklGRg==')).toBe('data:image/webp;base64,UklGRg==');
  });

  it('holds no profile in a body with no user', () => {
    expect(profileOfSession(null)).toBeNull();
    expect(profileOfSession({ code: 'FORBIDDEN' })).toBeNull();
  });
});

describe('reading MemorySmith\'s session', () => {
  it('asks the API of its environment with the person\'s token', async () => {
    const seen: { url?: string; authorization?: string | null } = {};
    const profile = await profilesOf('https://api.stg.memorysmith.app', answering(200, { user: { name: 'Ana', avatar: 'gravatar', picture: null } }, seen)).of('token-1');
    expect(profile).toEqual({ name: 'Ana', avatar: 'gravatar', picture: null });
    expect(seen.url).toBe('https://api.stg.memorysmith.app/access/session');
    expect(seen.authorization).toBe('Bearer token-1');
  });

  it('answers none when MemorySmith refuses or cannot be reached', async () => {
    expect(await profilesOf('https://api.stg.memorysmith.app', answering(403, { code: 'FORBIDDEN' })).of('t')).toBeNull();
    const offline = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    expect(await profilesOf('https://api.stg.memorysmith.app', offline).of('t')).toBeNull();
  });
});
