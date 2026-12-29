import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { hrefFor } from '../ui/nav';
import { loadProgress } from './progress';
import { useRestoring } from '../account/sync';

/** Level, streak and today's goal in the header. Updates by itself after every attempt. */
export function ProgressChip() {
  const paused = useRestoring();
  const progress = useLiveQuery(async () => {
    if (paused) return undefined;
    // Before the first puzzle there is no goal to reach.
    if (!(await db.mistakes.limit(1).count()) && !(await db.attempts.limit(1).count()))
      return undefined;
    return loadProgress();
  }, [paused]);
  if (!progress) return null;
  const { level, streak, today } = progress;
  return (
    <a
      className="chip"
      href={hrefFor('progress', { view: 'practice' })}
      data-testid="progress-chip"
    >
      <span className="chip-more">Level {level.level}</span>
      {streak.current > 0 && <span className="chip-more">{streak.current}-day streak</span>}
      <span>
        {today.solved}/{today.goal} today
      </span>
    </a>
  );
}
