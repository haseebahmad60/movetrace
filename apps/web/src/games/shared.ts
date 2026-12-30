import { gameIdIn } from '@movetrace/core';
import { hrefFor } from '../ui/nav';

/*
 * A game that comes from outside (D-613, learn note 123). The installed app stands in the share
 * list of Android and Windows (`share_target` in the manifest). A share opens the site with the
 * shared text behind the address. Android puts a link into the text, so all three are read.
 */
export const SHARED = ['shared-title', 'shared-text', 'shared-url'] as const;

/** Where shared or pasted text leads: to the game, or to a page that says what is missing. */
export function hrefForShared(text: string): string {
  const id = gameIdIn(text);
  return hrefFor('open', id ? { game: id } : { text: text.trim().slice(0, 300) });
}

/** Turns the address of a share into one of the app's own, before the first page is drawn. */
export function takeShared() {
  const params = new URLSearchParams(location.search);
  if (!SHARED.some((name) => params.has(name))) return;
  const text = SHARED.map((name) => params.get(name) ?? '').join('\n');
  history.replaceState(null, '', `/${hrefForShared(text)}`);
}
