import { useEffect, useState } from 'react';
import type { RepeatedPattern } from '@movetrace/core';
import { Board } from '../components/Board';
import { go } from '../nav';
import { loadDejaVu, type PatternKind } from '../dejavu';
import type { PuzzleFocus } from '../puzzles';

type Tab = PatternKind;

export interface DejaVuPageProps {
  /** Opens the Puzzles page with only this pattern's puzzles. */
  onPractice?: (focus: PuzzleFocus) => void;
}

export function DejaVuPage({ onPractice }: DejaVuPageProps) {
  const [tab, setTab] = useState<Tab>('positions');
  const [data, setData] = useState<Record<Tab, RepeatedPattern[]> | null>(null);
  /** First visit with many games: how far the one-time replay has got. */
  const [reading, setReading] = useState<{ done: number; total: number } | null>(null);
  const [selected, setSelected] = useState<RepeatedPattern | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadDejaVu((done, total) => !cancelled && setReading({ done, total })).then((d) => {
      if (!cancelled)
        setData({ positions: d.positions.slice(0, 50), structures: d.structures.slice(0, 50) });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const list = data?.[tab] ?? [];

  return (
    <section>
      <h1>Deja vu</h1>
      <p className="muted">
        Positions and pawn structures you reach again and again, and how you score in them.
      </p>
      <div className="row">
        {(['positions', 'structures'] as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            className={t === tab ? 'nav-link active' : 'nav-link'}
            onClick={() => {
              setTab(t);
              setSelected(null);
            }}
          >
            {t === 'positions' ? 'Positions' : 'Pawn structures'}
          </button>
        ))}
      </div>

      {!data ? (
        <div className="muted" role="status">
          <p>
            Looking through your games
            {reading ? `: ${reading.done} of ${reading.total}` : '...'}
          </p>
          {reading && <progress value={reading.done} max={reading.total} />}
          <p className="small">This happens once. Next time the page opens straight away.</p>
        </div>
      ) : !list.length ? (
        <div className="card">
          <p>Nothing repeats in 3 or more of your games yet.</p>
          <p className="muted">
            Deja vu needs a few dozen games. Import a few more months, then analyze them.
          </p>
          <button type="button" onClick={() => go('import')}>
            Import more games
          </button>
        </div>
      ) : (
        <div className="puzzle">
          <table className="table">
            <thead>
              <tr>
                <th>As</th>
                <th>Games</th>
                <th>Won / drawn / lost</th>
                <th>Score</th>
                <th>Your mistakes here</th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr
                  key={p.key}
                  className={selected?.key === p.key ? 'selected-row' : 'clickable-row'}
                  onClick={() => setSelected(p)}
                >
                  <td>{p.color}</td>
                  <td>{p.games}</td>
                  <td>
                    {p.record.wins} / {p.record.draws} / {p.record.losses}
                  </td>
                  <td className={p.scorePct < 40 ? 'result-loss' : ''}>{p.scorePct}%</td>
                  <td>{p.mistakes || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {selected && (
            <div className="puzzle-side">
              <Board fen={selected.exampleFen} orientation={selected.color} />
              <p className="muted">
                {tab === 'structures'
                  ? 'One game where this pawn structure appeared.'
                  : 'This exact position.'}
              </p>
              {selected.mistakes > 0 && onPractice && (
                <button type="button" onClick={() => onPractice({ kind: tab, key: selected.key })}>
                  Practice your {selected.mistakes}{' '}
                  {selected.mistakes === 1 ? 'mistake' : 'mistakes'} here
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
