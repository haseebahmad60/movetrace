import { describe, expect, it } from 'vitest';
import { GROUPS, menuPage, PAGE_IDS, parseHash } from '../src/nav';

describe('the menu (D-279)', () => {
  const inMenu = GROUPS.flatMap((g) => g.pages.map((p) => p.id));

  it('has every page once, and a review counts as a game', () => {
    expect(new Set(inMenu).size).toBe(inMenu.length);
    for (const id of PAGE_IDS) expect(inMenu).toContain(menuPage(id));
    expect(menuPage('review')).toBe('games');
  });

  it('leaves every old address as it was', () => {
    for (const id of PAGE_IDS) expect(parseHash(`#/${id}?game=x`).page).toBe(id);
    expect(parseHash('#/account').page).toBe('settings');
    expect(parseHash('#/mistakes?clock=lt10').params.get('clock')).toBe('lt10');
  });
});
