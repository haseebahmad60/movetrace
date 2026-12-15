import { useEffect, useState } from 'react';
import {
  dejaVuKey,
  pliesFromPgn,
  repeatedPositions,
  repeatedStructures,
  type DejaVuGame,
  type RepeatedPattern,
} from '@movetrace/core';
import { Board } from '../components/Board';
import { db } from '../db';

type Tab = 'positions' | 'structures';

async function loadGames(): Promise<DejaVuGame[]> {
  const games = await db.games.toArray();
  const out: DejaVuGame[] = [];
  for (const g of games) {
    try {
      out.push({
        id: g.id,
        color: g.color,
        result: g.result,
        fens: pliesFromPgn(g.pgn).map((p) => p.fenBefore),
      });
    } catch {
      // A game chess.js can't replay is skipped, not fatal.
    }
  }
  return out;
}

export function DejaVuPage() {
  const [tab, setTab] = useState<Tab>('positions');
  const [data, setData] = useState<Record<Tab, RepeatedPattern[]> | null>(null);
  const [selected, setSelected] = useState<RepeatedPattern | null>(null);

  useEffect(() => {
    void (async () => {
      const [games, mistakes] = await Promise.all([loadGames(), db.mistakes.toArray()]);
      const colorOf = new Map(games.map((g) => [g.id, g.color]));
      const mine = mistakes.filter((m) => colorOf.has(m.gameId));
      setData({
        positions: repeatedPositions(
          games,
          mine.map((m) => dejaVuKey(colorOf.get(m.gameId)!, m.positionKey)),
        ).slice(0, 50),
        structures: repeatedStructures(
          games,
          mine.map((m) => dejaVuKey(colorOf.get(m.gameId)!, m.structureKey)),
        ).slice(0, 50),
      });
    })();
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
        <p className="muted">Looking through your games...</p>
      ) : !list.length ? (
        <p className="muted">Nothing repeats in 3 or more games yet. Import more games.</p>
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
            </div>
          )}
        </div>
      )}
    </section>
  );
}
