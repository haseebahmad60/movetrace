/*
 * Light, dark or the system's choice (decision D-046). Stored in localStorage, not in
 * IndexedDB, because it must be known before the first paint to avoid a flash of the
 * wrong colors. It is a per-device choice, so it is not synced.
 */
export type ThemeChoice = 'system' | 'light' | 'dark';

const KEY = 'movetrace-theme';

export function themeChoice(): ThemeChoice {
  const v = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

const systemDark = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches;

/** Sets data-theme on <html> to "light" or "dark"; the CSS variables do the rest. */
export function applyTheme(choice = themeChoice()) {
  const dark = choice === 'dark' || (choice === 'system' && systemDark());
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  // The title bar of the app and the top of a phone's screen: the header's --felt (styles.css).
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? '#17342a' : '#1f4534');
}

export function setTheme(choice: ThemeChoice) {
  if (choice === 'system') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, choice);
  applyTheme(choice);
}

/** Applies the theme now and follows the system setting while the choice is "system". */
export function initTheme() {
  applyTheme();
  if (typeof matchMedia === 'undefined') return;
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (themeChoice() === 'system') applyTheme('system');
  });
}
