/**
 * The chat as a connector of the MemorySmith of its environment (ADR-007): its
 * client id is the URL of its Client ID Metadata Document, which MemorySmith
 * fetches and validates before it sends the person to sign in, and its
 * redirect URI is the callback of its own API.
 */

import { createHash, randomBytes } from 'node:crypto';

export const clientIdOf = (chatOrigin: string) => `${chatOrigin}/api/oauth/client.json`;
export const redirectUriOf = (chatOrigin: string) => `${chatOrigin}/api/auth/callback`;

export function clientMetadataOf(chatOrigin: string, environment: string) {
  return {
    client_id: clientIdOf(chatOrigin),
    client_name: environment === 'production' ? 'MemorySmith Chat' : `MemorySmith Chat (${environment})`,
    client_uri: chatOrigin,
    redirect_uris: [redirectUriOf(chatOrigin)],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };
}

/** A secret for the browser, and the hash the chat keeps of it: a stolen table holds no usable cookie. */
export function newSecret(): string {
  return randomBytes(32).toString('base64url');
}
export function hashOf(secret: string): string {
  return createHash('sha256').update(secret).digest('base64url');
}
export function challengeOf(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function authorizeUrlOf(options: {
  memorysmithMcp: string;
  chatOrigin: string;
  state: string;
  verifier: string;
}): string {
  const url = new URL(`${options.memorysmithMcp}/authorize`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', clientIdOf(options.chatOrigin));
  url.searchParams.set('redirect_uri', redirectUriOf(options.chatOrigin));
  url.searchParams.set('code_challenge', challengeOf(options.verifier));
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', options.state);
  return url.toString();
}

export interface IssuedTokens {
  readonly accessToken: string;
  readonly refreshToken: string | null;
  /** Seconds the access token lives. */
  readonly expiresIn: number;
}

/** What the chat asks of MemorySmith's token endpoint: a code exchanged, or a token refreshed. */
export interface TokenEndpoint {
  exchange(code: string, verifier: string): Promise<IssuedTokens | null>;
  refresh(refreshToken: string): Promise<IssuedTokens | null>;
}

export function tokenEndpointOf(memorysmithMcp: string, chatOrigin: string, fetchImpl: typeof fetch = fetch): TokenEndpoint {
  const call = async (form: Record<string, string>): Promise<IssuedTokens | null> => {
    const response = await fetchImpl(`${memorysmithMcp}/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ client_id: clientIdOf(chatOrigin), ...form }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as Record<string, unknown>;
    if (typeof body['access_token'] !== 'string') return null;
    return {
      accessToken: body['access_token'],
      refreshToken: typeof body['refresh_token'] === 'string' ? body['refresh_token'] : null,
      expiresIn: typeof body['expires_in'] === 'number' ? body['expires_in'] : 3600,
    };
  };
  return {
    exchange: (code, verifier) =>
      call({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUriOf(chatOrigin) }),
    refresh: (refreshToken) => call({ grant_type: 'refresh_token', refresh_token: refreshToken }),
  };
}
