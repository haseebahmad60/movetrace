import { useLiveQuery } from 'dexie-react-hooks';
import { previousDay } from '@movetrace/core';
import { Improvement } from '../components/Improvement';
import { Recurring } from '../components/Recurring';
import { hrefFor } from '../nav';
import { loadProgress } from '../progress';

const WEEKS = 12;

/** The last 12 weeks as columns of 7 days, oldest first, ending today. */
function calendarDays(today: string): string[] {
  const days = [today];
  while (days.length < WEEKS * 7) days.unshift(previousDay(days[0]!));
  return days;
}

export function ProgressPage() {
  const progress = useLiveQuery(() => loadProgress(), []);
  if (!progress) return <p className="muted">Loading...</p>;

  const { xp, level, today, streak, achievements, solvedPerDay } = progress;
  const earned = achievements.filter((a) => a.earned).length;

  return (
    <section>
      <h1>Progress</h1>

      <Improvement />

      <Recurring />

      <p>
        <a href={hrefFor('clock')}>Clock report</a>{' '}
        <span className="muted small">How often you go wrong with little time left.</span>
      </p>

      <h2>Practice</h2>

      <div className="stats">
        <div className="card stat">
          <span className="stat-label">Level</span>
          <span className="stat-value" data-testid="level">
            {level.level}
          </span>
          <div className="bar" aria-label={`${level.into} of ${level.span} XP to the next level`}>
            <div className="bar-fill" style={{ width: `${(level.into / level.span) * 100}%` }} />
          </div>
          <span className="muted">
            {xp} XP in total · {level.span - level.into} to level {level.level + 1}
          </span>
        </div>

        <div className="card stat">
          <span className="stat-label">Today</span>
          <span className="stat-value" data-testid="today">
            {today.solved} / {today.goal}
          </span>
          <div className="bar">
            <div
              className="bar-fill"
              style={{ width: `${Math.min(1, today.solved / today.goal) * 100}%` }}
            />
          </div>
          <span className="muted">
            {streak.todayDone
              ? 'Goal met. See you tomorrow.'
              : `${today.goal - today.solved} more puzzles to meet your daily goal.`}
          </span>
        </div>

        <div className="card stat">
          <span className="stat-label">Streak</span>
          <span className="stat-value">
            {streak.current} {streak.current === 1 ? 'day' : 'days'}
          </span>
          <span className="muted">Best: {streak.best} days. Change the goal in Settings.</span>
        </div>
      </div>

      <h2>Last {WEEKS} weeks</h2>
      <div className="calendar" role="img" aria-label="Puzzles solved per day, last 12 weeks">
        {calendarDays(today.day).map((day) => {
          const n = solvedPerDay.get(day) ?? 0;
          const level = n === 0 ? 0 : n < today.goal ? 1 : n < today.goal * 2 ? 2 : 3;
          return <span key={day} className={`day day-${level}`} title={`${day}: ${n} solved`} />;
        })}
      </div>

      <h2>
        Achievements ({earned} of {achievements.length})
      </h2>
      <ul className="achievements">
        {achievements.map((a) => (
          <li key={a.id} className={a.earned ? 'achievement earned' : 'achievement'}>
            <strong>{a.title}</strong>
            <span>{a.description}</span>
            {!a.earned && (
              <span className="muted">
                {a.progress.value} / {a.progress.target}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
