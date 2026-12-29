/** The code, and where problems are reported. */
export const SOURCE_URL = 'https://github.com/haseebahmad60/movetrace';

/**
 * Haseeb's Buy me a coffee page. Empty until he makes one: the link stays hidden rather
 * than sending people to the Buy me a coffee home page (D-077).
 */
export const BUY_ME_A_COFFEE_URL = '';

/** The game on Chess.com, or null for a demo game, which was never played there (D-570). */
export const chessComLink = (game: { url: string } | null | undefined): string | null =>
  game?.url.startsWith('https://www.chess.com/') ? game.url : null;
