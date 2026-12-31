import type { Page } from '@playwright/test';
// For the type of window.CloseWatcher.
import type {} from '../apps/web/src/ui/back-closes';

interface Watcher {
  onclose: (() => void) | null;
}

declare global {
  interface Window {
    /** False when nothing is open: then a real phone goes back a page. */
    pressBack: () => boolean;
  }
}

/**
 * The Back of an Android phone (D-624). Playwright can't press that, so the test brings its own
 * CloseWatcher: it closes what was opened last. Call it before the first page opens.
 */
export async function givePhoneBack(page: Page) {
  await page.addInitScript(() => {
    const open: Watcher[] = [];
    const forget = (w: Watcher) => {
      if (open.includes(w)) open.splice(open.indexOf(w), 1);
    };
    window.CloseWatcher = class {
      onclose: Watcher['onclose'] = null;
      constructor() {
        open.push(this);
      }
      destroy() {
        forget(this);
      }
    };
    window.pressBack = () => {
      const last = open.pop();
      last?.onclose?.();
      return last !== undefined;
    };
  });
}

export const pressBack = (page: Page) => page.evaluate(() => window.pressBack());
