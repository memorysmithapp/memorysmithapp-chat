/**
 * Gravatar, as MemorySmith asks it (RN-AUTH-004): the face keyed by the
 * SHA-256 of the trimmed, lowercased e-mail, an identicon for an address with
 * none, and the display name of the public profile.
 */

export async function gravatarHash(email: string): Promise<string> {
  const data = new TextEncoder().encode(email.trim().toLowerCase());
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function avatarUrl(email: string, size: number): Promise<string> {
  return `https://www.gravatar.com/avatar/${await gravatarHash(email)}?d=identicon&s=${size}`;
}

const CACHE_PREFIX = 'memorysmith-chat.gravatar.';

/**
 * The name on the person's public Gravatar profile, or null when there is
 * none. Asked only when MemorySmith knows no name: a name the person gave
 * always wins over one a third party knows about them. Remembered for the
 * tab, so the menu does not ask again on every opening.
 */
export async function gravatarDisplayName(email: string): Promise<string | null> {
  const hash = await gravatarHash(email);
  try {
    const cached = sessionStorage.getItem(CACHE_PREFIX + hash);
    if (cached !== null) return cached || null;
  } catch {
    // No storage: ask every time.
  }
  try {
    const response = await fetch(`https://api.gravatar.com/v3/profiles/${hash}`);
    const profile = response.ok ? ((await response.json()) as { display_name?: unknown }) : {};
    const name = typeof profile.display_name === 'string' ? profile.display_name.trim() : '';
    try {
      sessionStorage.setItem(CACHE_PREFIX + hash, name);
    } catch {
      // Nothing to remember it in.
    }
    return name || null;
  } catch {
    return null;
  }
}
