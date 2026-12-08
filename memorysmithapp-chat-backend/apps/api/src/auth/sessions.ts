/**
 * Where the tokens of a person are kept: in the sessions table, never in the
 * browser (RN-AUTH-003). The browser holds only a random secret in an
 * HttpOnly cookie, and the table holds only its hash. A pending sign-in is
 * kept the same way, for ten minutes, holding the PKCE verifier.
 */

import type { Table } from '../store/table.js';

export interface Session {
  readonly personId: string;
  readonly email: string;
  readonly accessToken: string;
  readonly refreshToken: string | null;
  /** When the access token expires, in seconds since the epoch. */
  readonly accessExpiresAt: number;
  /** When the session ends, in seconds since the epoch: the life of a refresh token. */
  readonly expiresAt: number;
}

export interface PendingSignIn {
  readonly verifier: string;
  readonly expiresAt: number;
}

export const SESSION_SECONDS = 30 * 24 * 3600;
export const SIGN_IN_SECONDS = 600;

const now = () => Math.floor(Date.now() / 1000);

export class Sessions {
  constructor(private readonly table: Table) {}

  async get(hash: string): Promise<Session | undefined> {
    const item = await this.table.get(`SESSION#${hash}`, 'SESSION');
    if (!item || Number(item['expiresAt']) <= now()) return undefined;
    const { pk: _pk, sk: _sk, ...session } = item;
    return session as unknown as Session;
  }
  async put(hash: string, session: Session): Promise<void> {
    await this.table.put({ pk: `SESSION#${hash}`, sk: 'SESSION', ...session });
  }
  async delete(hash: string): Promise<void> {
    await this.table.delete(`SESSION#${hash}`, 'SESSION');
  }

  async putSignIn(hash: string, pending: PendingSignIn): Promise<void> {
    await this.table.put({ pk: `SIGNIN#${hash}`, sk: 'SIGNIN', ...pending });
  }
  /** Reads a pending sign-in once: a code can be exchanged only by the browser that asked for it, once. */
  async takeSignIn(hash: string): Promise<PendingSignIn | undefined> {
    const item = await this.table.get(`SIGNIN#${hash}`, 'SIGNIN');
    if (!item) return undefined;
    await this.table.delete(`SIGNIN#${hash}`, 'SIGNIN');
    if (Number(item['expiresAt']) <= now()) return undefined;
    return { verifier: String(item['verifier']), expiresAt: Number(item['expiresAt']) };
  }
}
