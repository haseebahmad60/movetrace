import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { BoardPlaceholder, BoardStage, useRoomBesideBoard } from '../components/BoardStage';
import '../components/dejavu/dejavu.css';
import { NothingYet } from '../components/NothingYet';
import { BoardStatus } from '../components/puzzle-parts';
import { WinBack } from '../components/win/WinBack';
import { WinList } from '../components/win/WinList';
import { heavy } from '../heavy';
import { useReport } from '../report';
import {
  gameToOpen,
  loadWonBacks,
  playOrder,
  wasWon,
  type SlippedGame,
  type WonBacks,
} from '../slipped-wins';

const NOBODY: WonBacks = {};

/** "Win it back" (D-525): play on in a game you were winning and didn't win. */
export function WinPage({ gameId }: { gameId: string | null }) {
  const roomBeside = useRoomBesideBoard();
  const [open, setOpen] = useState<SlippedGame | null>();
  /** Goes up with every start, so the same game can be played again. */
  const [round, setRound] = useState(0);
  const all = useReport(heavy.slippedGames, 'Games to win back');
  const done = useLiveQuery(loadWonBacks, []) ?? NOBODY;

  useEffect(() => {
    let cancelled = false;
    gameToOpen(gameId).then(
      (s) => !cancelled && setOpen(s),
      // Shown by the page around this one, which offers to reload.
      (err: unknown) =>
        !cancelled &&
        setOpen(() => {
          throw err;
        }),
    );
    return () => {
      cancelled = true;
    };
  }, [gameId]);

  const start = (s: SlippedGame) => {
    setOpen(s);
    setRound(round + 1);
    // Everything new starts at the board, which is above the list on a small window.
    window.scrollTo({ top: 0 });
  };

  const games = (all ?? []).filter((s) => wasWon(done, s.game.id));
  const wonBack = games.filter((s) => done[s.game.id]?.clean).length;
  const top = (
    <div className="stage-title">
      <h1 className={roomBeside ? undefined : 'sr-only'}>Win it back</h1>
      <p className="muted small stage-lead">
        Games you were winning and didn&apos;t win. Play on from there, against Stockfish.
      </p>
      {all && games.length > 0 && (
        <p className="small" data-testid="win-count">
          {wonBack} of {games.length} won back
        </p>
      )}
    </div>
  );

  if (open === undefined)
    return (
      <BoardStage
        top={top}
        board={<BoardPlaceholder />}
        panelLabel="Win it back"
        panel={<BoardStatus side="white" title="Looking for your last slipped win" />}
      />
    );
  if (open === null)
    return (
      <section className="page-column">
        <h1>Win it back</h1>
        <NothingYet>
          When you are winning a game and don&apos;t win it, you can play on from there against
          Stockfish. None of your analyzed games is like that yet.
        </NothingYet>
      </section>
    );

  // The one after this in the order they come up, and from the last one back to the first.
  const order = playOrder(
    games.map((s) => s.game),
    done,
  );
  const at = order.findIndex((g) => g.id === open.game.id);
  const nextGame = order[(at + 1) % order.length];
  const next =
    nextGame && nextGame.id !== open.game.id
      ? games.find((s) => s.game.id === nextGame.id)
      : undefined;
  return (
    <WinBack
      key={`${open.game.id}:${round}`}
      slipped={open}
      top={top}
      side={all && <WinList games={games} done={done} selected={open.game.id} onSelect={start} />}
      onAgain={() => start(open)}
      {...(next && { onNext: () => start(next) })}
      nextKnown={!!all}
    />
  );
}
