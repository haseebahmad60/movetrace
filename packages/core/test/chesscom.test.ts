import { describe, expect, it } from 'vitest';
import fixture from './fixtures/chesscom-month.json';
import {
  archivesInRange,
  archivesUrl,
  fromChessCom,
  otherView,
  otherViewId,
  plainId,
  type ChessComGame,
} from '../src/chesscom';

const games = fixture.games as ChessComGame[];
const ME = 'haseebatchess';

describe('archivesUrl', () => {
  it('lowercases the username', () => {
    expect(archivesUrl('HaseebAtChess')).toBe(
      'https://api.chess.com/pub/player/haseebatchess/games/archives',
    );
  });
});

describe('archivesInRange', () => {
  const months = ['2026/09', '2026/10', '2026/11', '2026/12'].map(
    (m) => `https://api.chess.com/pub/player/x/games/${m}`,
  );

  it('keeps everything with no range', () => {
    expect(archivesInRange(months)).toHaveLength(4);
  });

  it('keeps months that overlap the range, including partial months', () => {
    const r = archivesInRange(months, new Date('2026-10-20'), new Date('2026-11-05'));
    expect(r.map((u) => u.slice(-7))).toEqual(['2026/10', '2026/11']);
  });
});

describe('fromChessCom', () => {
  it('reads a game from the player’s side', () => {
    const g = fromChessCom(games[0]!, ME)!;
    expect(g.platform).toBe('chesscom');
    expect(g.id).toBe(`chesscom:${g.platformGameId}`);
    expect(g.timeClass).toBe('rapid');
    expect(g.timeControl).toBe('600');
    expect(g.account).toBe(ME);
    expect(['white', 'black']).toContain(g.color);
    expect(g.openingEco).toMatch(/^[A-E]\d\d$/);
    expect(g.playedAt).toBe(games[0]!.end_time * 1000);
  });

  it('maps results: win, loss, and draw by repetition', () => {
    const results = games.map((raw) => fromChessCom(raw, ME)!.result);
    // Fixture game 4 is a draw by repetition.
    expect(results[3]).toBe('draw');
    for (const r of results) expect(['win', 'loss', 'draw']).toContain(r);
  });

  it('matches the username case-insensitively', () => {
    expect(fromChessCom(games[0]!, 'HaseebAtChess')).not.toBeNull();
  });

  it('skips a game that ended before the first move (D-196)', () => {
    const headers = games[0]!.pgn!.split('\n\n')[0]!;
    expect(fromChessCom({ ...games[0]!, pgn: `${headers}\n\n1-0\n` }, ME)).toBeNull();
    const oneMove = `${headers}\n\n1. e4 {[%clk 0:09:59]} 1-0\n`;
    expect(fromChessCom({ ...games[0]!, pgn: oneMove }, ME)).not.toBeNull();
  });

  it('skips variants and games without the player', () => {
    expect(fromChessCom({ ...games[0]!, rules: 'chess960' }, ME)).toBeNull();
    expect(fromChessCom(games[0]!, 'someone_else')).toBeNull();
  });
});

describe("the other player's view of a game (D-272)", () => {
  it('is what an import for that player gives', () => {
    for (const raw of games) {
      const mine = fromChessCom(raw, ME)!;
      const theirs = fromChessCom(raw, mine.opponent)!;
      expect(otherView(mine)).toEqual(theirs);
      expect(otherView(theirs)).toEqual({ ...mine });
    }
  });

  it('has an id with the account, which comes off again', () => {
    expect(otherViewId('chesscom:7', 'Bob')).toBe('chesscom:7@bob');
    expect(otherViewId('chesscom:7@alice', 'Bob')).toBe('chesscom:7@bob');
    expect(plainId('chesscom:7@bob:12')).toBe('chesscom:7:12');
    expect(plainId('chesscom:7:12')).toBe('chesscom:7:12');
  });
});
