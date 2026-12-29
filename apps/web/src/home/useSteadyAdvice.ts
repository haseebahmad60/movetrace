import { useEffect, useRef, useState } from 'react';
import type { Game } from '@movetrace/core';
import type { StoredMistake } from '../data/db';
import { doneToday, isWeakness, type Plan } from './plan';
import type { SlippedGame } from '../win/slipped-wins';
import type { HomeStart } from '../progress/stats';

/** The one thing to do next, for the headline of the home page. */
export type Advice =
  | { kind: 'win'; id: string; slipped: SlippedGame }
  | { kind: 'plan'; id: string; plan: Plan }
  | { kind: 'puzzle'; id: string; next: StoredMistake; game: Game | null };

/**
 * Null when there is nothing to train. Only then the next step is to analyze more games: a
 * player with years of games would otherwise analyze for weeks and never train (D-192).
 */
export function adviceOf(o: HomeStart, plan: Plan | null | undefined): Advice | null {
  if (o.slipped) return { kind: 'win', id: o.slipped.game.id, slipped: o.slipped };
  if (plan && !doneToday(plan))
    return {
      kind: 'plan',
      id: isWeakness(plan) ? plan.priority.insight.id : plan.priority.spot.key,
      plan,
    };
  return o.next && { kind: 'puzzle', id: o.next.id, next: o.next, game: o.nextGame };
}

/** After this long the player reads or is about to click, so the headline stays as it is. */
const SETTLE_MS = 4_000;

/**
 * The advice to show. New advice comes when it is worked out, which can take seconds, and
 * when new games are analyzed. A headline that changes under the mouse is worse than an older
 * one. So after the first seconds only its numbers change, and different advice waits behind a
 * link (D-471).
 *
 * An analysis takes the headline only when there was nothing else to offer. Then it stays
 * there until it is done (D-528).
 */
export function useSteadyAdvice(now: Advice | null, analyzing: boolean) {
  /** The first advice there was, and after SETTLE_MS the one that stays. */
  const [kept, setKept] = useState({ advice: now, settled: false });
  if (now ? !kept.advice && !analyzing : kept.advice) setKept({ advice: now, settled: false });

  const newest = useRef(now);
  useEffect(() => {
    newest.current = now;
  });
  const started = !!kept.advice;
  useEffect(() => {
    if (!started) return;
    const timer = setTimeout(() => setKept({ advice: newest.current, settled: true }), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [started]);

  const changed = kept.settled && !!kept.advice && !!now && kept.advice.id !== now.id;
  return {
    showAnalysis: analyzing && !kept.advice,
    advice: changed ? kept.advice : now,
    /** Different advice that came later, once the analysis is done. Another puzzle is no news. */
    later: changed && !analyzing && now.kind !== 'puzzle' ? now : null,
    /** Puts it in the headline. */
    showLater: () => setKept({ advice: now, settled: true }),
  };
}
