import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { DAILY_GOALS } from '@movetrace/core';
import { canRemind, setReminder, turnOffReminder } from '../account/reminder';
import { useSyncStatus } from '../account/sync';
import { isApp } from '../install/install';
import { isApple } from '../install/steps';
import { hrefFor } from '../ui/nav';
import { setPref, usePref, type PrefValue } from './prefs';
import { loadProgress, setDailyGoal } from '../progress/progress';
import { Choice, count, Result, Row, Section, Switch, useAction } from './parts';

export function TrainingSection() {
  const progress = useLiveQuery(() => loadProgress(), []);
  const autoNext = usePref('autoNext');
  const { current = 0, best = 0 } = progress?.streak ?? {};
  return (
    <Section id="training" title="Training">
      <Row
        name="daily-goal"
        title="Puzzles a day"
        help={
          <>
            Your daily goal. The daily review is that long, and your streak is the number of days in
            a row that you meet it.
            {/* Past days are counted with the new goal too. Better to see that here than to
                miss a streak on the home page. */}
            {progress && best > 0 && (
              <>
                {' '}
                With {progress.today.goal} a day it is {count(current, 'day')}, and your best is{' '}
                {best}.
              </>
            )}
          </>
        }
        control={
          <Choice
            name="daily-goal"
            value={progress?.today.goal}
            options={DAILY_GOALS.map((g) => [g, String(g)] as const)}
            onChange={(g) => void setDailyGoal(g)}
          />
        }
      />
      <Row
        name="auto-next-setting"
        field
        title="Auto-next after a solve"
        help="The next puzzle comes by itself after three seconds. After a mistake the page waits, so you can read why."
        control={
          <Switch
            name="auto-next-setting"
            on={autoNext === 'on'}
            onChange={(on) => setPref('autoNext', on ? 'on' : 'off')}
          />
        }
      />
      <ReminderRow />
    </Section>
  );
}

type Reminder = PrefValue<'reminder'>;
const HOURS = ['9', '13', '18', '21'] as const satisfies Reminder[];

/** "18:00", or "6 PM" where the clock is read like that. */
function clock(hour: number): string {
  const { hour12 } = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions();
  return hour12 ? `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}` : `${hour}:00`;
}

/** One message a day on this device (D-615). */
function ReminderRow() {
  const saved = usePref('reminder');
  const { signedIn } = useSyncStatus();
  const { busy, outcome, run } = useAction();
  /** What was clicked, while the browser and the server still work on it. */
  const [wanted, setWanted] = useState<Reminder>(saved);
  const works = canRemind();

  function choose(next: Reminder) {
    if (busy || next === saved) return;
    setWanted(next);
    void run(async () => {
      if (next === 'off') return turnOffReminder();
      await setReminder(next);
      if (saved === 'off')
        return "On. A first message comes right away. If you don't see it, this device blocks messages from your browser.";
    });
  }

  return (
    <Row
      name="reminder"
      title="Daily reminder"
      help={
        <>
          A message on this device, only when puzzles are due and you haven't practiced that day.
          After three without an answer it waits until you practice again.{' '}
          {!works &&
            (isApple(navigator) && !isApp() ? (
              <>
                On an iPhone or iPad it needs the{' '}
                <a href={hrefFor('settings', { section: 'app' })}>installed app</a>.
              </>
            ) : (
              "This browser can't show messages from a website."
            ))}
          {works && !signedIn && (
            <>
              It needs <a href={hrefFor('settings', { section: 'account' })}>an account</a>, because
              the server sends it.
            </>
          )}
        </>
      }
      control={
        works &&
        signedIn && (
          <Choice
            name="reminder"
            value={busy ? wanted : saved}
            options={[['off', 'Off'], ...HOURS.map((h) => [h, clock(Number(h))] as const)]}
            onChange={choose}
          />
        )
      }
    >
      <Result of={outcome} />
    </Row>
  );
}
