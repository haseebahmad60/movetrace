import type { Color } from './eval';
import type { Game, GameResult, TimeClass } from './game';

/** The parts of a Chess.com game (from the monthly archive endpoint) we use. */
export interface ChessComGame {
  url: string;
  pgn?: string;
  time_control: string;
  end_time: number;
  rated?: boolean;
  uuid?: string;
  time_class: string;
  rules: string;
  white: ChessComPlayer;
  black: ChessComPlayer;
  eco?: string;
}

interface ChessComPlayer {
  username: string;
  rating?: number;
  result: string;
}

const API = 'https://api.chess.com/pub';

/** Chess.com results that count as a draw. Everything else that isn't "win" is a loss. */
const DRAW_RESULTS = new Set([
  'agreed',
  'repetition',
  'stalemate',
  'insufficient',
  '50move',
  'timevsinsufficient',
]);

export function archivesUrl(username: string): string {
  return `${API}/player/${encodeURIComponent(username.toLowerCase())}/games/archives`;
}

/**
 * Keeps the monthly archive URLs that overlap [from, to].
 * Archive URLs end in /YYYY/MM, so we can filter months without downloading them.
 */
export function archivesInRange(archives: string[], from?: Date, to?: Date): string[] {
  const fromKey = from ? from.getUTCFullYear() * 100 + from.getUTCMonth() + 1 : -Infinity;
  const toKey = to ? to.getUTCFullYear() * 100 + to.getUTCMonth() + 1 : Infinity;
  return archives.filter((url) => {
    const m = /\/(\d{4})\/(\d{2})$/.exec(url);
    if (!m) return false;
    const key = Number(m[1]) * 100 + Number(m[2]);
    return key >= fromKey && key <= toKey;
  });
}

/**
 * The number of the game in something a player shared or pasted (D-613): a link, a sentence
 * with a link in it, a PGN, or only the number. Chess.com writes the same game as
 * /game/live/7, /live/game/7, /game/7, /analysis/game/live/7/review and live#g=7.
 */
export function gameIdIn(text: string): string | null {
  const link = /chess\.com\/(?:[a-z-]+\/)*(?:game\/(?:live\/|daily\/)?|live\/?#g=)(\d+)/i;
  return link.exec(text)?.[1] ?? /^\s*(\d{6,})\s*$/.exec(text)?.[1] ?? null;
}

function resultFor(own: string): GameResult {
  if (own === 'win') return 'win';
  if (DRAW_RESULTS.has(own)) return 'draw';
  return 'loss';
}

function ecoCode(pgn: string): string | null {
  return /\[ECO "([A-E]\d\d)"\]/.exec(pgn)?.[1] ?? null;
}

/** Does the PGN have at least one move? A game can end before anyone moves. */
function hasMoves(pgn: string): boolean {
  const movetext = pgn.replace(/^\s*\[.*\]\s*$/gm, '');
  return /\d\.+\s*[a-zA-Z]/.test(movetext);
}

/**
 * Turns a raw Chess.com game into our Game, from `username`'s point of view.
 * Returns null for games we can't analyze: variants (Chess960 etc.), no PGN, or no moves.
 */
export function fromChessCom(raw: ChessComGame, username: string): Game | null {
  if (raw.rules !== 'chess' || !raw.pgn || !hasMoves(raw.pgn)) return null;
  const me = username.toLowerCase();
  let color: Color;
  if (raw.white.username.toLowerCase() === me) color = 'white';
  else if (raw.black.username.toLowerCase() === me) color = 'black';
  else return null;

  const own = raw[color];
  const opp = raw[color === 'white' ? 'black' : 'white'];
  const id = raw.url.split('/').pop() || raw.uuid || raw.url;

  return {
    id: `chesscom:${id}`,
    platform: 'chesscom',
    platformGameId: id,
    account: me,
    url: raw.url,
    pgn: raw.pgn,
    playedAt: raw.end_time * 1000,
    timeClass: raw.time_class as TimeClass,
    timeControl: raw.time_control,
    color,
    result: resultFor(own.result),
    opponent: opp.username,
    playerRating: own.rating ?? null,
    opponentRating: opp.rating ?? null,
    openingEco: ecoCode(raw.pgn),
  };
}

/*
 * Two players, one game (D-272). A stored game is one player's view: their color, result and
 * mistakes. The first view of a game has the id "chesscom:<game>". When both players are
 * imported, the second one is "chesscom:<game>@<account>". So no game that was saved before
 * D-272 ever gets another id. The server keeps views apart by account and never sees the "@".
 */

/** The id of `account`'s view when the plain id belongs to the other player. */
export function otherViewId(id: string, account: string): string {
  return `${plainId(id)}@${account.toLowerCase()}`;
}

/** A game or puzzle id without the account: "chesscom:7@bob:12" is "chesscom:7:12". */
export function plainId(id: string): string {
  return id.replace(/@[^:]+/, '');
}

/** The same game as the opponent sees it, with the plain id. */
export function otherView(g: Game): Game {
  const them: Color = g.color === 'white' ? 'black' : 'white';
  const tag = g.color === 'white' ? 'White' : 'Black';
  const name = new RegExp(`\\[${tag} "([^"]*)"\\]`).exec(g.pgn)?.[1];
  return {
    ...g,
    id: plainId(g.id),
    account: g.opponent.toLowerCase(),
    color: them,
    result: g.result === 'win' ? 'loss' : g.result === 'loss' ? 'win' : 'draw',
    opponent: name?.toLowerCase() === g.account ? name : g.account,
    playerRating: g.opponentRating,
    opponentRating: g.playerRating,
  };
}
