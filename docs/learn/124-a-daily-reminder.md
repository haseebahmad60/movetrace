# 124. A daily reminder

Decisions D-614 and D-615. Read note 61 (service worker) and note 08 (spaced repetition) first.

## What it does

In Settings, Training, you pick an hour, for example 6 PM. At about that time your phone or computer shows "3 puzzles are due for review", also when Movetrace is closed. A tap opens the puzzles. If nothing is due, or you practiced already, no message comes. After three without practice it stops until you practice again.

## Who does what

A closed page runs no code. So somebody else has to watch the clock.

| Who                                          | What                                                             |
| -------------------------------------------- | ---------------------------------------------------------------- |
| The page                                     | Asks for permission, and tells our server where to send to       |
| Our server                                   | Looks once an hour who should get a message, and sends it        |
| The push service (the maker of your browser) | Keeps a line open to your device and passes the message on       |
| The service worker                           | Is started by the browser when the message arrives, and shows it |

## How it works, step by step

Turning it on:

1. You click "6 PM". `setReminder` asks the browser for permission. Firefox and Safari allow that only right in a click.
2. The page gets our public key from `GET /api/reminder` and calls `pushManager.subscribe`.
3. The browser answers with a secret address at its maker, for example `https://fcm.googleapis.com/fcm/send/...`, and two keys.
4. `PUT /api/reminder` brings that to our server, with the hour and the time zone. The server sends a first message at once, so you see that it works. If the push service refuses it, the reminder stays off.

Every hour:

5. Vercel starts `remind.ts`. It has no public address, so nobody else can start it.
6. `sendReminders` reads all reminders whose login is still good. For each one it works out what the clock says there.
7. It sends one only if the hour has come, none went out today, nobody practiced today, and puzzles are due.
8. It writes down "sent today" and only then sends.
9. The message reaches your browser, and the browser starts the service worker. The `push` event in `sw.ts` shows the message.
10. You tap it. `notificationclick` brings the open window to the front, or opens a new one, with the puzzles.

## Files to read, in this order

1. `apps/web/src/account/reminder.ts`: the browser's part
2. `apps/web/src/sw.ts`: `push` and `notificationclick`
3. `apps/api/src/routes/reminder.ts`: turning it on and off
4. `apps/api/src/reminders.ts`: who gets one, and when
5. `apps/api/src/push.ts`: locking and signing
6. `apps/api/src/remind.ts` and the two entries in `apps/api/vercel.json`
7. `apps/api/test/reminders.test.ts` and `push.test.ts`, then `e2e/reminder.spec.ts`

## Behind the scenes

- **Two different jobs for keys.** One pair of keys _signs_: the push service sees that the request comes from us, and nobody else can use your address. That is called VAPID. The other keys _lock_: your browser gave us its public key, and only it has the private one. Google carries the message and can't read it.
- **Where our signing key comes from.** It is made from `PROXY_SECRET` with scrypt, a slow function. The public half goes to every browser. If making it were fast, someone could try out millions of secrets and compare.
- **Noted first, sent second.** Vercel may start a run twice. Both read "nothing sent today". The `UPDATE` has a condition on the old value, so it changes a row for only one of them, and only that one sends. If sending fails, the note is taken back, and the next hour tries again.
- **The clock of the player.** We save "Asia/Karachi", not "+5". Many countries move their clocks twice a year, and the name covers that.
- **Three hours, not one.** From 6 PM a reminder may go out until 9 PM. If one run fails, the next makes up for it. But nobody is woken in the middle of the night.
- **The same number as in the app.** `puzzlesDue` calls `onePerPosition` and `countWaiting` from `packages/core`, as the app does. For that the server needs to know how many good moves each position has, so that number syncs now (D-614).
- **A login that stays.** Logins end after 30 days. The reminder hangs on the login (`ON DELETE CASCADE`), so it would stop too, and you would think that nothing is due. So the app makes the login last another 30 days each time it opens.

## Common mistakes

- **Asking for permission when the page opens.** People say no, and then the browser never asks again. We ask after a click on an hour.
- **Sending to any address a visitor gives you.** They could give you an address inside your own network. This attack is called SSRF. `isPushAddress` has a list of four makers.
- **A push without a message.** The browser wants to see a notification for every push. If you show none, Chrome shows one of its own, and Safari ends the subscription after a few.
- **Putting the words into the service worker.** An old one can stay for days. So the server sends the words.
- **Believing that "sent" means "seen".** The push service only says that it took the message. The phone may be off or on silent.
- **Testing in the wrong browser.** Playwright's usual browser without a window has no notifications, even when the test allows them. So `e2e/reminder.spec.ts` asks for the whole Chromium. Before that it passed on one machine and failed on GitHub.

## When no message comes

- Look at the notifications of the browser in the phone's settings. They must be allowed there too.
- Xiaomi and Redmi phones [stop apps in the background](https://help.pushwoosh.com/hc/en-us/articles/26443659354653-Why-are-push-notifications-not-being-delivered-to-my-Xiaomi-device) to save battery. Open Settings, Apps, Manage apps, Chrome. Turn on "Background autostart" ("Autostart" in older versions), and set its battery saver to "No restrictions".
- On a computer the browser has to run. If you open it within three hours, the message still comes (`KEEP_SECONDS` in `push.ts`).
- On an iPhone it only works in the installed app.

## Try this

1. In `remind` (`reminders.ts`), take the condition on `sentAt` out of the `UPDATE`. Then run `pnpm --filter @movetrace/api exec vitest run test/reminders.test.ts`. Which test fails?
2. On the live site, open Application, Service workers in Chrome's dev tools. Type `{"title":"Hello","body":"From me"}` into "Push" and press the button.
3. Change `HOURS` to 1. What would a player lose when one run fails?
4. Add `https://example.com` to `PUSH_SERVERS`. What could someone with an account do now?
