import { useLiveQuery } from 'dexie-react-hooks';
import { loadProgress } from '../progress';

/** Level, streak and today's goal in the header. Updates by itself after every attempt. */
export function ProgressChip({ onOpen }: { onOpen: () => void }) {
  const progress = useLiveQuery(() => loadProgress(), []);
  if (!progress) return null;
  const { level, streak, today } = progress;
  return (
    <button type="button" className="chip" onClick={onOpen} data-testid="progress-chip">
      Level {level.level} · {streak.current}-day streak · {today.solved}/{today.goal} today
    </button>
  );
}
