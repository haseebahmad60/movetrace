import { describe, expect, it } from 'vitest';
import type { Eval } from '../src/eval';
import { pliesFromPgn } from '../src/game';
import { scanGame } from '../src/scan-game';

const GAME = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *';
const QUICK = ['0@11', '1@11', '2@11', '3@11', '4@11', '5@11', '6@11'];

/**
 * Scans a game with an engine that knows its scores by position and depth (centipawns for
 * White, or a whole eval). It never likes the move that was played, unless `best` says so.
 */
async function scan(
  pgn: string,
  score: (position: number, depth: number) => number | Eval,
  best: Record<number, string> = {},
) {
  const searched: string[] = [];
  const positions = await scanGame(pliesFromPgn(pgn), 14, (position, depth) => {
    searched.push(`${position}@${depth}`);
    const s = score(position, depth);
    return Promise.resolve({
      eval: typeof s === 'number' ? { cp: s } : s,
      bestUci: best[position] ?? 'a2a3',
    });
  });
  return { searched, positions };
}

describe('scanGame (D-524)', () => {
  it('looks once at a game in which nothing changes', async () => {
    const { searched } = await scan(GAME, (i) => [20, 25, 15, 40, 30, 20, 25][i]!);
    expect(searched).toEqual(QUICK);
  });

  it('searches the positions before and after a move that changed the win chance again', async () => {
    // 2... Nc6 is the move from position 3 to 4. It costs Black 5.5 points.
    const white = await scan(GAME, (i) => (i < 4 ? 10 : 70));
    expect(white.searched).toEqual([...QUICK, '3@14', '4@14']);
    const black = await scan(GAME, (i) => (i < 4 ? 10 : -70));
    expect(black.searched).toEqual([...QUICK, '3@14', '4@14']);
    // 4.6 points is too little.
    expect((await scan(GAME, (i) => (i < 4 ? 10 : 60))).searched).toEqual(QUICK);
  });

  it("leaves the engine's own choice alone: it can't be a mistake", async () => {
    const { searched } = await scan(GAME, (i) => (i < 4 ? 10 : 70), { 3: 'b8c6' });
    expect(searched).toEqual(QUICK);
  });

  it('asks for a whole round at once when it may (D-551)', async () => {
    let open = 0;
    let most = 0;
    const one = async (i: number) => {
      most = Math.max(most, ++open);
      await Promise.resolve();
      open--;
      return { eval: { cp: i < 4 ? 10 : 70 }, bestUci: 'a2a3' };
    };
    const plies = pliesFromPgn(GAME);
    const together = await scanGame(plies, 14, one, { parallel: true });
    expect(most).toBe(7);
    most = 0;
    expect(await scanGame(plies, 14, one)).toEqual(together);
    expect(most).toBe(1);
  });

  it('keeps the scores of the full depth, and goes on where they move the change', async () => {
    // The quick look thinks that 2... Nc6 loses a piece. The full depth sees that it doesn't.
    const { searched, positions } = await scan(GAME, (i, depth) =>
      i >= 4 && depth === 11 ? 320 : 20,
    );
    expect(searched).toEqual([...QUICK, '3@14', '4@14', '5@14', '6@14']);
    expect(positions.map((p) => p.eval.cp)).toEqual([20, 20, 20, 20, 20, 20, 20]);
  });

  it('knows who won by a checkmate, whoever moved first', async () => {
    // The quick look saw the mate coming: only 2. g4 changed something.
    const mate = await scan('1. f3 e5 2. g4 Qh4# *', (i) =>
      i < 3 ? 0 : i === 3 ? -1000 : { mate: 0 },
    );
    expect(mate.searched.slice(5)).toEqual(['2@14', '3@14']);
    const blackFirst = await scan(
      '[SetUp "1"]\n[FEN "7k/8/6K1/8/8/4NNN1/8/1Q6 b - - 0 1"]\n\n1... Kg8 2. Qb8# *',
      (i) => (i < 2 ? 1000 : { mate: 0 }),
    );
    expect(blackFirst.searched).toEqual(['0@11', '1@11', '2@11']);
  });

  it('searches positions with few pieces to the full depth at once', async () => {
    const endgame = (pieces: string) =>
      scan(
        `[SetUp "1"]\n[FEN "4k3/pppp4/8/8/8/8/4P3/${pieces} b - - 0 1"]\n\n1... a6 *`,
        () => 500,
      );
    expect((await endgame('R3K2B')).searched).toEqual(['0@14', '1@14']);
    expect((await endgame('RN2K2B')).searched).toEqual(['0@11', '1@11']);
  });

  it('scores the one position of a game without moves', async () => {
    expect((await scan('*', () => 20)).searched).toEqual(['0@11']);
  });
});
