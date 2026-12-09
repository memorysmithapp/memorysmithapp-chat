/**
 * The conversations as the sidebar lists them: those the search matches,
 * newest first, grouped by the day they last changed.
 */

export type Group = 'today' | 'yesterday' | 'week' | 'older';

export const GROUPS: readonly Group[] = ['today', 'yesterday', 'week', 'older'];

/** The group of a moment, by the local calendar day of `now`. */
export function groupOf(at: Date, now: Date): Group {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return 'week';
  return 'older';
}

/** Whether a title matches a search, ignoring case and accents. */
export function matches(title: string, query: string): boolean {
  const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  const folded = fold(title);
  return words.every((word) => folded.includes(word));
}

export function groupsOf<T extends { title: string; updatedAt: string }>(items: readonly T[], query: string, now: Date): { group: Group; items: T[] }[] {
  const sorted = items.filter((item) => matches(item.title, query)).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  return GROUPS.map((group) => ({ group, items: sorted.filter((item) => groupOf(new Date(item.updatedAt), now) === group) })).filter((g) => g.items.length > 0);
}

/** The title the API gives a conversation before its first message, which the page shows in the person's language. */
export const UNTITLED = 'New conversation';

/** A conversation's title as the page shows it: an untitled one in the person's language. */
export const titleOf = (conversation: { title: string; messageCount: number }, untitled: string): string =>
  conversation.messageCount === 0 && conversation.title === UNTITLED ? untitled : conversation.title;
