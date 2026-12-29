import { useLiveQuery } from 'dexie-react-hooks';
import { MIN_CARRY_OVER, previousDay, RETIRE_AFTER } from '@movetrace/core';
import { db } from '../data/db';
import { heavy } from '../data/heavy';
import { hrefFor } from '../ui/nav';
import { loadLearned, loadProgress } from '../progress/progress';
import { useReport } from '../data/report';
import { Loading } from '../ui/Slow';

const WEEKS = 12;

/** The last 12 weeks as columns of 7 days, oldest first, ending today. */
function calendarDays(today: string): string[] {
  const days = [today];
  while (days.length < WEEKS * 7) days.unshift(previousDay(days[0]!));
  return days;
}

/** How many of your own mistakes you have worked through (D-392). */
function YourMistakes() {
  const n = useLiveQuery(() => loadLearned(), []);
  const all = n ? n.learned + n.learning + n.waiting : 0;
  if (!n || !all) return null;
  const parts = [
    ['learned', n.learned, 'learned'],
    ['learning', n.learning, 'in training'],
    ['waiting', n.waiting, 'not tried yet'],
  ] as const;
  return (
    <div className="card" data-testid="your-mistakes">
      <h2>Your own mistakes</h2>
      <div
        className="mistake-bar"
        role="img"
        aria-label={parts.map(([, count, label]) => `${count} ${label}`).join(', ')}
      >
        {parts.map(
          ([id, count]) =>
            count > 0 && <span key={id} className={id} style={{ flexGrow: count, flexBasis: 0 }} />,
        )}
      </div>
      <p className="chart-key">
        {parts.map(([id, count, label]) => (
          <span key={id}>
            <span className={`key-part ${id}`} /> <strong>{count}</strong> {label}
          </span>
        ))}
      </p>
      <p className="muted small">
        A mistake is learned when you solved its puzzle {RETIRE_AFTER} times in a row, with days or
        weeks in between.
      </p>
    </div>
  );
}

/** Does practice show in later games? (D-253) Silent until a practiced mistake came back. */
function PracticeCarryOver() {
  const c = useReport(heavy.carryOver, 'Practice in later games');
  if (!c?.after.games) return null;
  const said = (x: { games: number; right: number }) =>
    `${x.right} of ${x.games} (${Math.round((x.right / x.games) * 100)}%)`;
  return (
    <div className="card" data-testid="carry-over">
      <h2>Does practice show in your games?</h2>
      <p>
        Positions where you once went wrong came up again. After you practiced them, you played it
        right {said(c.after)}.
        {c.without.games > 0 && ` Without practice in between: ${said(c.without)}.`}{' '}
        <strong>
          {c.verdict === 'better'
            ? 'Practiced positions go clearly better.'
            : c.verdict === 'worse'
              ? 'Practiced positions go clearly worse.'
              : Math.min(c.after.games, c.without.games) < MIN_CARRY_OVER
                ? `Too few games to compare yet: it takes ${MIN_CARRY_OVER} on each side.`
                : 'No clear difference yet.'}
        </strong>
      </p>
    </div>
  );
}

/** What practice brought, then level, daily goal, streak, the calendar and achievements. */
export function Practice() {
  const progress = useLiveQuery(() => loadProgress(), []);
  const accounts = useLiveQuery(() => db.accounts.count(), []) ?? 0;
  if (!progress) return <Loading what="Your practice" />;

  const { xp, level, today, streak, achievements, solvedPerDay } = progress;
  const earned = achievements.filter((a) => a.earned).length;
  // Earned ones first; the order inside each half stays the same.
  const sorted = [...achievements].sort((a, b) => Number(b.earned) - Number(a.earned));

  return (
    <>
      {accounts > 1 && (
        <p className="muted small">
          Level, streak and achievements are about you as one player: puzzles from all your
          Chess.com accounts count.
        </p>
      )}
      <div className="stats">
        <div className="card stat">
          <span className="stat-label">Level</span>
          <span className="stat-value" data-testid="level">
            {level.level}
          </span>
          <div
            className="bar"
            role="img"
            aria-label={`${level.into} of ${level.span} XP to the next level`}
          >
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
            {streak.todayDone ? (
              'Goal met. See you tomorrow.'
            ) : (
              <>
                {today.goal - today.solved} more to meet your goal.{' '}
                <a href={hrefFor('puzzles')}>Solve puzzles</a>
              </>
            )}
          </span>
        </div>

        <div className="card stat">
          <span className="stat-label">Streak</span>
          <span className="stat-value">
            {streak.current} {streak.current === 1 ? 'day' : 'days'}
          </span>
          <span className="muted">
            Best: {streak.best} days.{' '}
            <a href={hrefFor('settings', { section: 'training' })}>Change the goal</a>
          </span>
        </div>
      </div>

      <YourMistakes />
      <PracticeCarryOver />

      <div className="card">
        <h2>Puzzles in the last {WEEKS} weeks</h2>
        <div className="calendar" role="img" aria-label="Puzzles solved per day, last 12 weeks">
          {calendarDays(today.day).map((day) => {
            const n = solvedPerDay.get(day) ?? 0;
            const level = n === 0 ? 0 : n < today.goal ? 1 : n < today.goal * 2 ? 2 : 3;
            return <span key={day} className={`day day-${level}`} title={`${day}: ${n} solved`} />;
          })}
        </div>
      </div>

      <div className="card">
        <h2>
          Achievements ({earned} of {achievements.length})
        </h2>
        <ul className="achievements">
          {sorted.map((a) => (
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
      </div>
    </>
  );
}
