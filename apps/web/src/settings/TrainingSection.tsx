import { useLiveQuery } from 'dexie-react-hooks';
import { DAILY_GOALS } from '@movetrace/core';
import { setPref, usePref } from './prefs';
import { loadProgress, setDailyGoal } from '../progress/progress';
import { Choice, count, Row, Section, Switch } from './parts';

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
            Your streak is the number of days in a row that you meet this goal.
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
    </Section>
  );
}
