import { useLiveQuery } from 'dexie-react-hooks';
import { loadProgress } from '../progress';

/** Level, streak and today's goal in the header. Updates by itself after every attempt. */
export function ProgressChip({ onOpen }: { onOpen: () => void }) {
  const progress = useLiveQuery(() => loadProgress(), []);
  if (!progress) return null;
  const { level, streak, today } = progress;
  return (
    <button type="button" className="chip" onClick={onOpen} data-testid="progress-chip">
      <span className="chip-facts">
        <span>Level {level.level}</span>
        <span>{streak.current}-day streak</span>
        <span>
          {today.solved}/{today.goal} today
        </span>
      </span>
    </button>
  );
}
