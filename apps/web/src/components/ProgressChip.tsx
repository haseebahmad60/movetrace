import { useLiveQuery } from 'dexie-react-hooks';
import { loadProgress } from '../progress';
import { useRestoring } from '../sync';

/** Level, streak and today's goal in the header. Updates by itself after every attempt. */
export function ProgressChip({ onOpen }: { onOpen: () => void }) {
  const paused = useRestoring();
  const progress = useLiveQuery(() => (paused ? undefined : loadProgress()), [paused]);
  if (!progress) return null;
  const { level, streak, today } = progress;
  return (
    <button type="button" className="chip" onClick={onOpen} data-testid="progress-chip">
      <span className="chip-facts">
        <span>Level {level.level}</span>
        {streak.current > 0 && <span>{streak.current}-day streak</span>}
        <span>
          {today.solved}/{today.goal} today
        </span>
      </span>
    </button>
  );
}
