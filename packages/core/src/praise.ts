import { Chess } from 'chess.js';
import { exchangeText, lineBalance } from './balance';
import type { Color } from './eval';
import { factsText, moveFacts } from './move-facts';
import type { PreviousMove } from './explain';
import { heldGains } from './puzzle-themes';
import { lineMotifs, playUci, type LineMotif } from './tactics';

/*
 * What the player did well, said when a puzzle is solved (D-171). Like the explanations,
 * every sentence is read from the board and the engine's numbers, never made up.
 */

export interface SolvedPuzzle {
  fen: string;
  /** Every move played in the puzzle, the opponent's replies included. */
  moves: string[];
  /** The engine's line from `fen`, or empty when it isn't known. */
  line: string[];
  /** The mistake from the game, and the win chance (0-100) before and after it. */
  playedUci: string;
  winBefore: number;
  winAfter: number;
  /** A hint or the second try was used. */
  usedHelp: boolean;
  /** The opponent's move just before the puzzle, so taking back isn't told as a win. */
  previous?: PreviousMove | null;
}

const HOW: Record<LineMotif, string> = {
  fork: 'with a fork',
  pin: 'with a pin',
  skewer: 'with a skewer',
  discovered_attack: 'with a discovered attack',
  removing_the_defender: 'by removing the defender',
  deflection: 'by dragging a defender away',
};

export interface Praise {
  title: string;
  /** What the moves achieved. */
  did: string;
  /** Against the move from the game. */
  versusGame: string;
}

function sans(fen: string, moves: string[]): { san: string[]; mate: boolean } {
  const chess = new Chess(fen);
  const san: string[] = [];
  for (const uci of moves) {
    const m = playUci(chess, uci);
    if (!m) break;
    san.push(m.san);
  }
  return { san, mate: chess.isCheckmate() };
}

export function praiseFor(p: SolvedPuzzle): Praise {
  const mover: Color = p.fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const { san, mate } = sans(p.fen, p.moves);
  const own = Math.ceil(san.length / 2);
  const first = san[0] ?? 'Your move';
  const onLine = p.moves.every((uci, i) => p.line[i] === uci);
  // Material is only claimed on the engine's line: there the next moves are known, so a
  // piece that is won back a move later (heldGains) is not called won.
  const counted = onLine ? p.line.slice(0, p.moves.length + 1) : [];
  const held = onLine ? (heldGains(p.fen, p.line)[own - 1] ?? 0) : 0;
  const lost = p.previous?.captured;
  const balance = lineBalance(p.fen, counted, mover, lost ? { lost: [lost], won: [] } : null);
  const gain =
    held >= 1 && balance.net >= 1 && balance.net <= held + 1 && balance.won.length
      ? exchangeText(balance.won, balance.lost)
      : null;
  const tactic = onLine ? lineMotifs(p.fen, counted)[0] : undefined;

  let did: string;
  if (mate) {
    did = own > 1 ? `You forced checkmate in ${own} moves.` : `${first} is checkmate.`;
  } else if (gain) {
    did = `You won ${gain}${tactic ? ` ${HOW[tactic]}` : ''}.`;
  } else {
    const facts = moveFacts(p.fen, p.moves[0] ?? '', {
      previousUci: p.previous?.uci,
      previousCaptured: p.previous?.captured,
    });
    did = facts.length ? `${first} ${factsText(facts)}.` : `${first} was the move to find here.`;
  }

  const game = sans(p.fen, [p.playedUci]).san[0];
  const versusGame = game
    ? `In the game you played ${game}, and your winning chance fell from ${Math.round(p.winBefore)}% to ${Math.round(p.winAfter)}%. ${p.usedHelp ? 'Now you know the better move.' : 'This time you got it right.'}`
    : '';

  let title: string;
  if (p.usedHelp) title = mate ? 'Checkmate, with some help' : 'Solved, with some help';
  else if (mate) title = 'Checkmate!';
  else title = own > 1 ? 'You found the whole line!' : 'You found it!';
  return { title, did, versusGame };
}
