import { drillRound, type DrillState, type Spot } from '@movetrace/core';
import { queueResults } from '../account/sync';
import { db } from '../data/db';

/*
 * Drill results per position (D-132), one settings row: { "<color>|<position key>": state }.
 * They are not puzzle attempts, so they change no XP, rating or review schedule. A backup
 * and the account carry them (D-629).
 */
const KEY = 'drills';

export type Drills = Record<string, DrillState>;

export async function loadDrills(): Promise<Drills> {
  return ((await db.settings.get(KEY))?.value as Drills | undefined) ?? {};
}

type DrillTarget = Pick<Spot, 'key'> & { positions: readonly { key: string }[] };

/**
 * The drill of a spot. New games can make another of its positions the first one, and with
 * it the spot's key, so the newest drill of any of its positions counts.
 */
export function drillOf(all: Drills, spot: DrillTarget): DrillState | null {
  const keys = new Set([spot.key, ...spot.positions.map((p) => p.key)]);
  const found = [...keys].flatMap((k) => all[k] ?? []);
  return found.sort((a, b) => b.lastAt - a.lastAt)[0] ?? null;
}

/** A finished drill rests its mistake until it comes back in a newer game. */
export function resting(all: Drills, spot: Spot): boolean {
  const doneAt = drillOf(all, spot)?.doneAt;
  return !!doneAt && spot.visits.at(-1)!.playedAt < doneAt;
}

/** Saves one round. A transaction, so two tabs can't overwrite each other's rounds. */
export async function saveDrillRound(
  spot: DrillTarget,
  clean: boolean,
  needed: number,
  now = Date.now(),
): Promise<DrillState> {
  return db.transaction('rw', db.settings, db.syncQueue, async () => {
    const all = await loadDrills();
    const next = drillRound(drillOf(all, spot) ?? undefined, clean, needed, now);
    await db.settings.put({ key: KEY, value: { ...all, [spot.key]: next } });
    await queueResults({ drills: { [spot.key]: next } });
    return next;
  });
}
