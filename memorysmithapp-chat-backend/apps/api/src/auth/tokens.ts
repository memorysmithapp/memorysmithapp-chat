/**
 * Who a token names. The chat accepts only an access token of the MemorySmith
 * of its own environment: signed by its pool, issued to the client of its MCP
 * server (ADR-007). A token of the other environment has another issuer, and
 * is refused (RN-AUTH-002).
 */

import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export interface Identity {
  /** The `sub` of the MemorySmith account. */
  readonly personId: string;
  readonly email: string;
  /** When the token stops being valid, in seconds since the epoch. */
  readonly expiresAt: number;
}

export interface TokenVerifier {
  verify(token: string): Promise<Identity | null>;
}

export function tokenVerifierOf(issuer: string, clientId: string, keys?: JWTVerifyGetKey): TokenVerifier {
  const jwks = keys ?? createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
  return {
    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, jwks, { issuer });
        if (payload['token_use'] !== 'access') return null;
        if (payload['client_id'] !== clientId) return null;
        if (typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return null;
        return {
          personId: payload.sub,
          email: typeof payload['email'] === 'string' ? payload['email'] : '',
          expiresAt: payload.exp,
        };
      } catch {
        return null;
      }
    },
  };
}
