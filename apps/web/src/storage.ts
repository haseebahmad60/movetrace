/*
 * Asking the browser to keep our data (D-194). Games, analysis and puzzle progress live in
 * IndexedDB. By default a browser may delete that when the disk gets full; after a "persist"
 * grant it only goes when the player clears it.
 */

/** Asks for lasting storage. Chrome and Safari decide by themselves; Firefox asks the player. */
export async function keepStorage(): Promise<void> {
  try {
    if (await navigator.storage?.persisted?.()) return;
    await navigator.storage?.persist?.();
  } catch (err) {
    console.warn('Could not ask for lasting storage', err);
  }
}

/** Has the browser promised to keep the data? Null when it can't say. */
export async function storageKept(): Promise<boolean | null> {
  try {
    return (await navigator.storage?.persisted?.()) ?? null;
  } catch {
    return null;
  }
}

/** About how much Movetrace saved in this browser, in megabytes. Null when it can't say. */
export async function storageUsed(): Promise<number | null> {
  try {
    const usage = (await navigator.storage?.estimate?.())?.usage;
    return usage ? Math.ceil(usage / 1_000_000) : null;
  } catch {
    return null;
  }
}
