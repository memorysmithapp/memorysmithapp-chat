import { describe, expect, it } from 'vitest';
import { groupOf, groupsOf, matches, titleOf } from './conversations';
import { themeOf } from './preferences';

describe('the conversations of the sidebar', () => {
  const now = new Date(2026, 11, 9, 15, 0);
  it.each([
    [new Date(2026, 11, 9, 0, 5), 'today'],
    [new Date(2026, 11, 8, 23, 59), 'yesterday'],
    [new Date(2026, 11, 3, 12, 0), 'week'],
    [new Date(2026, 11, 2, 12, 0), 'older'],
  ] as const)('puts %s in %s', (at, group) => {
    expect(groupOf(at, now)).toBe(group);
  });

  it('finds a title by its words, whatever their case and accents', () => {
    expect(matches('Plano de migração dos anexos', 'MIGRACAO anexos')).toBe(true);
    expect(matches('Plano de migração dos anexos', 'orçamento')).toBe(false);
  });

  it('lists the matches newest first, in groups', () => {
    const items = [
      { title: 'Old plan', updatedAt: new Date(2026, 10, 1).toISOString() },
      { title: 'Plan today', updatedAt: new Date(2026, 11, 9, 10).toISOString() },
      { title: 'Other', updatedAt: new Date(2026, 11, 9, 11).toISOString() },
      { title: 'Plan later today', updatedAt: new Date(2026, 11, 9, 12).toISOString() },
    ];
    expect(groupsOf(items, 'plan', now).map((g) => [g.group, g.items.map((i) => i.title)])).toEqual([
      ['today', ['Plan later today', 'Plan today']],
      ['older', ['Old plan']],
    ]);
  });
});

describe('the theme', () => {
  it.each([
    ['light', true, 'light'],
    ['dark', false, 'dark'],
    ['system', true, 'dark'],
    ['system', false, 'light'],
  ] as const)('%s with a dark system %s is %s', (choice, dark, theme) => {
    expect(themeOf(choice, dark)).toBe(theme);
  });
});

describe('the title of a conversation', () => {
  it('shows an untitled one in the person\'s language, and any other as it is', () => {
    expect(titleOf({ title: 'New conversation', messageCount: 0 }, 'Nova conversa')).toBe('Nova conversa');
    expect(titleOf({ title: 'New conversation', messageCount: 2 }, 'Nova conversa')).toBe('New conversation');
    expect(titleOf({ title: 'Plano', messageCount: 0 }, 'Nova conversa')).toBe('Plano');
  });
});
