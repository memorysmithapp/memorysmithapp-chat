/**
 * The person's face and name as MemorySmith keeps them (RN-AUTH-004), read
 * from the session its own page reads, `GET /access/session` of the API of the
 * same environment, with the person's own token. MemorySmith answers a token
 * of its connector for reads, and the chat's token is one.
 *
 * The chat keeps none of it: every `/api/me` asks again, so a face changed in
 * MemorySmith is the face the chat shows on its next load.
 */

/** Where the face comes from, spelled as MemorySmith spells it (RN-ACC-022 there). */
export type AvatarSource = 'gravatar' | 'initials' | 'upload';

export interface Profile {
  /** The name MemorySmith shows, which is the e-mail when the account has none. */
  readonly name: string;
  readonly avatar: AvatarSource;
  /** The uploaded picture, or the identity provider's, as a data URL; null when there is none. */
  readonly picture: string | null;
}

export interface Profiles {
  /** The person's profile, or null when MemorySmith does not answer one. */
  of(accessToken: string): Promise<Profile | null>;
}

/** How long `/api/me` waits for MemorySmith before drawing the face without it. */
export const PROFILE_TIMEOUT_MS = 3000;

/** The largest picture passed on: MemorySmith bounds an upload well below it. */
export const PICTURE_LIMIT = 1_500_000;

const SOURCES: ReadonlySet<string> = new Set<AvatarSource>(['gravatar', 'initials', 'upload']);

/** Only a picture every browser draws without executing anything, as MemorySmith keeps them. */
const PICTURE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

/** The profile in a body of `/access/session`, or null when it holds none the chat can draw. */
export function profileOfSession(body: unknown): Profile | null {
  if (typeof body !== 'object' || body === null) return null;
  const user = (body as Record<string, unknown>)['user'];
  if (typeof user !== 'object' || user === null) return null;
  const { name, avatar, picture } = user as Record<string, unknown>;
  const source = typeof avatar === 'string' && SOURCES.has(avatar) ? (avatar as AvatarSource) : 'gravatar';
  const drawn =
    typeof picture === 'string' && picture.length <= PICTURE_LIMIT && PICTURE.test(picture) ? picture : null;
  return { name: typeof name === 'string' ? name.trim() : '', avatar: source, picture: drawn };
}

export function profilesOf(apiOrigin: string, fetcher: typeof fetch = fetch): Profiles {
  return {
    async of(accessToken) {
      try {
        const response = await fetcher(new URL('/access/session', apiOrigin), {
          headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
          signal: AbortSignal.timeout(PROFILE_TIMEOUT_MS),
        });
        if (!response.ok) return null;
        return profileOfSession(await response.json());
      } catch {
        // Offline, slow or refused: the page draws the face it draws for anybody who chose none.
        return null;
      }
    },
  };
}
