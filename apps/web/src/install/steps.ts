/** What the browser says about itself. Its name is hidden in the user agent. */
export interface Browser {
  userAgent: string;
  /** An iPad calls itself a Mac, but a Mac has no touch screen. */
  maxTouchPoints: number;
}

/** iPhones and iPads: the installed app starts empty there. */
export const isApple = ({ userAgent, maxTouchPoints }: Browser) =>
  /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);

/** Safari on a Mac. Chrome, Edge and Firefox there have names of their own. */
const isMacSafari = (b: Browser) =>
  /Macintosh/.test(b.userAgent) &&
  /Version\/.*Safari/.test(b.userAgent) &&
  !/Chrome|Edg|OPR/.test(b.userAgent) &&
  !isApple(b);

/** Safari gives an installed app a storage of its own. The other browsers share theirs. */
export const startsEmpty = (b: Browser) => isApple(b) || isMacSafari(b);

/** Where this browser hides "install". Sources are in learn note 120. */
export function installSteps(b: Browser): string {
  const ua = b.userAgent;
  if (isApple(b))
    return 'Tap the Share button of your browser, then "Add to Home Screen". In Safari on newer iPhones, Share is behind the three dots.';
  if (isMacSafari(b)) return 'In the menu bar, choose File, then "Add to Dock".';
  if (/Android/.test(ua))
    return 'Open the menu of your browser and choose "Install app" or "Add to Home screen".';
  if (/Firefox/.test(ua))
    return /Windows/.test(ua)
      ? 'Click the web apps button at the end of the address bar. Firefox then puts Movetrace on your taskbar.'
      : 'Firefox can only do this on Windows. Open Movetrace in Chrome or Edge to install it.';
  if (/Edg\//.test(ua))
    return 'Open the menu with the three dots, then "More tools", "Apps" and "Install this site as an app".';
  return 'Open the menu with the three dots, then "Cast, save, and share" and "Install page as app".';
}
