import { drillRound, type DrillState } from '@movetrace/core';
import { db } from './db';

/*
 * Drill results per position (D-132), one settings row: { "<color>|<position key>": state }.
 * They are not puzzle attempts, so they change no XP, rating or review schedule. A backup
 * carries them; account sync does not.
 */
const KEY = 'drills';

export type Drills = Record<string, DrillState>;

export async function loadDrills(): Promise<Drills> {
  return ((await db.settings.get(KEY))?.value as Drills | undefined) ?? {};
}

/** Saves one round. A transaction, so two tabs can't overwrite each other's rounds. */
export async function saveDrillRound(
  key: string,
  clean: boolean,
  now = Date.now(),
): Promise<DrillState> {
  return db.transaction('rw', db.settings, async () => {
    const all = await loadDrills();
    const next = drillRound(all[key], clean, now);
    await db.settings.put({ key: KEY, value: { ...all, [key]: next } });
    return next;
  });
}
