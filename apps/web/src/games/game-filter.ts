import type { Color, Game, GameResult, TimeClass } from '@movetrace/core';

/*
 * The filters of the Games page (D-443). They live in the address, so Back from a review
 * returns to the same list. "Analyze" takes its games from the same list.
 */

export interface GameFilter {
  timeClass?: TimeClass;
  /** "slipped": the player was winning and didn't win (D-510). */
  result?: GameResult | 'slipped';
  /** The player's own color. */
  color?: Color;
  analyzed?: boolean;
  /** Either player made a brilliant move (D-645). */
  brilliant?: true;
  /** A part of the opponent's name. */
  opponent?: string;
}

const TIME_CLASSES: readonly string[] = ['bullet', 'blitz', 'rapid', 'daily'] satisfies TimeClass[];
const RESULTS: readonly string[] = [
  'win',
  'draw',
  'loss',
  'slipped',
] satisfies GameFilter['result'][];

/** Reads the address. Anything unknown in it is left out. */
export function gameFilterFrom(params: URLSearchParams): GameFilter {
  const f: GameFilter = {};
  const [tc, result, analyzed] = ['tc', 'result', 'analyzed'].map((k) => params.get(k) ?? '');
  if (TIME_CLASSES.includes(tc!)) f.timeClass = tc as TimeClass;
  if (RESULTS.includes(result!)) f.result = result as GameFilter['result'];
  const color = params.get('color');
  if (color === 'white' || color === 'black') f.color = color;
  if (analyzed === 'yes' || analyzed === 'no') f.analyzed = analyzed === 'yes';
  if (analyzed === 'brilliant') f.brilliant = true;
  const opponent = params.get('vs');
  if (opponent) f.opponent = opponent;
  return f;
}

export function gameFilterParams(f: GameFilter): Record<string, string> {
  return {
    ...(f.timeClass && { tc: f.timeClass }),
    ...(f.result && { result: f.result }),
    ...(f.color && { color: f.color }),
    ...(f.analyzed !== undefined && { analyzed: f.analyzed ? 'yes' : 'no' }),
    ...(f.brilliant && { analyzed: 'brilliant' }),
    ...(f.opponent && { vs: f.opponent }),
  };
}

export const isFiltered = (f: GameFilter) => Object.keys(gameFilterParams(f)).length > 0;

export function matchesGame(
  f: GameFilter,
  game: Game,
  analyzed: boolean,
  /** A win slipped in this game. Only an analyzed game can say so. */
  slipped = false,
  brilliant = false,
): boolean {
  return (
    (!f.timeClass || game.timeClass === f.timeClass) &&
    (!f.result || (f.result === 'slipped' ? slipped : game.result === f.result)) &&
    (!f.color || game.color === f.color) &&
    (f.analyzed === undefined || analyzed === f.analyzed) &&
    (!f.brilliant || brilliant) &&
    (!f.opponent || game.opponent.toLowerCase().includes(f.opponent.trim().toLowerCase()))
  );
}
