import type { Game, GameResult, TimeClass } from '@movetrace/core';

/*
 * The filters of the Games page (D-443). They live in the address, so Back from a review
 * returns to the same list. "Analyze" takes its games from the same list.
 */

export interface GameFilter {
  timeClass?: TimeClass;
  result?: GameResult;
  analyzed?: boolean;
  /** A part of the opponent's name. */
  opponent?: string;
}

const TIME_CLASSES: readonly string[] = ['bullet', 'blitz', 'rapid', 'daily'] satisfies TimeClass[];
const RESULTS: readonly string[] = ['win', 'draw', 'loss'] satisfies GameResult[];

/** Reads the address. Anything unknown in it is left out. */
export function gameFilterFrom(params: URLSearchParams): GameFilter {
  const f: GameFilter = {};
  const [tc, result, analyzed] = ['tc', 'result', 'analyzed'].map((k) => params.get(k) ?? '');
  if (TIME_CLASSES.includes(tc!)) f.timeClass = tc as TimeClass;
  if (RESULTS.includes(result!)) f.result = result as GameResult;
  if (analyzed === 'yes' || analyzed === 'no') f.analyzed = analyzed === 'yes';
  const opponent = params.get('vs');
  if (opponent) f.opponent = opponent;
  return f;
}

export function gameFilterParams(f: GameFilter): Record<string, string> {
  return {
    ...(f.timeClass && { tc: f.timeClass }),
    ...(f.result && { result: f.result }),
    ...(f.analyzed !== undefined && { analyzed: f.analyzed ? 'yes' : 'no' }),
    ...(f.opponent && { vs: f.opponent }),
  };
}

export const isFiltered = (f: GameFilter) => Object.keys(gameFilterParams(f)).length > 0;

export function matchesGame(f: GameFilter, game: Game, analyzed: boolean): boolean {
  return (
    (!f.timeClass || game.timeClass === f.timeClass) &&
    (!f.result || game.result === f.result) &&
    (f.analyzed === undefined || analyzed === f.analyzed) &&
    (!f.opponent || game.opponent.toLowerCase().includes(f.opponent.trim().toLowerCase()))
  );
}
