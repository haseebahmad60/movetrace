import { useLiveQuery } from 'dexie-react-hooks';
import { mistakeInsights } from '@movetrace/core';
import { db } from '../db';

const KIND_LABEL = { blunder: 'Blunder', mistake: 'Mistake', missed_win: 'Missed win' } as const;

export function MistakesPage() {
  const mistakes = useLiveQuery(() => db.mistakes.toArray(), []);
  const sorted = (mistakes ?? []).sort((a, b) => b.drop - a.drop);

  const counts = { blunder: 0, mistake: 0, missed_win: 0 };
  for (const m of sorted) counts[m.kind]++;
  const insights = mistakeInsights(sorted);

  return (
    <section>
      <h1>Mistakes</h1>
      <p>
        {counts.blunder} blunders · {counts.mistake} mistakes · {counts.missed_win} missed wins
      </p>
      {insights.length > 0 && (
        <div className="card" data-testid="insights">
          <h2>Your weak spots</h2>
          <ul>
            {insights.map((i) => (
              <li key={i.text}>{i.text}</li>
            ))}
          </ul>
        </div>
      )}
      <table className="table">
        <thead>
          <tr>
            <th>Kind</th>
            <th>Move</th>
            <th>Best</th>
            <th>Win chance</th>
            <th>Phase</th>
            <th>Clock</th>
            <th>Motifs</th>
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, 300).map((m) => (
            <tr key={m.id}>
              <td className={`kind-${m.kind}`}>{KIND_LABEL[m.kind]}</td>
              <td>
                {Math.floor(m.ply / 2) + 1}
                {m.ply % 2 ? '...' : '.'} {m.playedSan}
              </td>
              <td>{m.bestUci}</td>
              <td>
                {Math.round(m.winBefore)}% → {Math.round(m.winAfter)}%
              </td>
              <td>{m.phase}</td>
              <td>{m.clockSeconds === null ? '' : `${Math.round(m.clockSeconds)}s`}</td>
              <td>{m.motifs.join(', ').replaceAll('_', ' ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
