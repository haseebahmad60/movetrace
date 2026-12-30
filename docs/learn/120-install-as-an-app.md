# 120. Install Movetrace as an app

Decisions D-600 to D-602. Read note 61 (open without internet) first.

## What it does

You can install Movetrace on a computer or a phone. It gets an icon and its own window, without an address bar. It is still the website. This kind of site is called a PWA, a progressive web app.

## How to install it

| Where                   | How                                               |
| ----------------------- | ------------------------------------------------- |
| Chrome or Edge, any PC  | More, "Install the app", then the Install button  |
| Android                 | The same. Or the browser's menu, "Install app"    |
| iPhone, iPad            | Share, then "Add to Home Screen"                  |
| Safari on a Mac         | File, then "Add to Dock"                          |
| Firefox on Windows      | The web apps button at the end of the address bar |
| Firefox on Mac or Linux | Not possible                                      |

## How it works, step by step

1. `index.html` links to `manifest.webmanifest`. That is a small JSON file with the name, the colors, the icons and the first page.
2. Chrome reads it. If nothing is missing, it sends the page the event `beforeinstallprompt`.
3. `watchInstall` keeps that event. The Install button calls `prompt()` on it, and Chrome shows its own window. A page can never install itself without that window.
4. After the install, the browser sends `appinstalled`. We then ask it to keep our data for good.
5. The icon opens `/` in a window of its own. The service worker is the same as in a tab, so the app opens offline too.
6. When you come back to an app that was open for more than an hour, it checks for a new version and shows "Update ready".

## Files to read, in order

1. `apps/web/public/manifest.webmanifest`
2. `apps/web/src/install/install.ts`: the event and the state
3. `apps/web/src/install/steps.ts`: what to say in each browser
4. `apps/web/src/settings/InstallSection.tsx`
5. `apps/web/src/install/new-version.ts`
6. `apps/web/scripts/make-icons.mjs`: draws the icons from `logo.svg`
7. `apps/web/test/install.test.ts` and `e2e/install.spec.ts`

## Behind the scenes

- **Why three kinds of icon?** Android can cut any shape out of a "maskable" icon, so the knight must fit in a circle of 80%. An iPhone rounds the corners itself, so its icon must be a full square. Windows shows the icon as it is.
- **Are my games in the app?** In Chrome, Edge and Firefox yes, the app and the browser share one storage. [Safari keeps them apart](https://firt.dev/notes/pwa-ios/), so on an iPhone the app starts empty.
- **Can Safari delete the games after a week?** In the browser yes. [Apps on the home screen are not part of that rule](https://bugs.webkit.org/show_bug.cgi?id=209501).
- **Why is `/sw.js` good for the version check?** It starts with the list of all files of the newest version. The service worker never answers that address itself, so we don't get an old saved copy.

Sources for the steps: [Chrome's rules](https://web.dev/articles/install-criteria), [Chrome's menu](https://support.google.com/chrome/answer/9658361), [Firefox on Windows](https://support.mozilla.org/kb/web-apps-firefox-windows), [which browser can do what](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_Installable).

## Common mistakes

- **Listening too late.** The browser sends `beforeinstallprompt` once and early. A listener inside the Settings page would miss it. So it is in `main.tsx`.
- **Calling `prompt()` twice.** Each event works once. After a "no", wait for the next event.
- **Changing `id` in the manifest.** It is the name of the app for the browser. With a new one, everyone who installed it has a second, different app.
- **Trusting the user agent.** An iPad says it is a Mac. The touch screen gives it away.

## Try this

1. Open the developer tools, Application, Manifest. Remove the 512 icon and look at what Chrome says.
2. Install the app, turn off the internet and open it.
3. Set `CHECK_EVERY_MS` to 10 seconds, build, open the app, change a text and build again. When does "Update ready" show?
