import { Chess, type Square } from 'chess.js';
import { gamePhase } from './phase';
import { pieceName } from './balance';
import { playUci, VALUE } from './tactics';

/*
 * What a move does, read from the board (decision D-091): takes back, attacks a rook,
 * develops a knight, castles. The review shows these for every move, so a good move gets
 * more than "a decent move". Everything here can be checked by looking at the position.
 * Nothing says a move is good or bad; the engine's numbers do that.
 */

const HOME: Record<string, string[]> = {
  wn: ['b1', 'g1'],
  wb: ['c1', 'f1'],
  bn: ['b8', 'g8'],
  bb: ['c8', 'f8'],
};
const CENTER = ['d4', 'e4', 'd5', 'e5'];

/** Can the other side win material by taking this piece? Counts the cheapest attacker only. */
function enPrise(chess: Chess, square: Square): boolean {
  const piece = chess.get(square);
  if (!piece) return false;
  const attackers = chess.attackers(square, piece.color === 'w' ? 'b' : 'w');
  if (!attackers.length) return false;
  const cheapest = Math.min(...attackers.map((s) => VALUE[chess.get(s)!.type]!));
  return cheapest < VALUE[piece.type]! || !chess.isAttacked(square, piece.color);
}

/**
 * Can this piece take on that square, if it were its side's turn? Unlike `attackers`, this
 * knows that a pinned piece can't (D-180).
 */
export function couldTake(chess: Chess, from: Square, to: Square): boolean {
  const piece = chess.get(from);
  if (!piece) return false;
  const f = chess.fen().split(' ');
  f[1] = piece.color;
  f[3] = '-';
  try {
    return new Chess(f.join(' ')).moves({ square: from, verbose: true }).some((m) => m.to === to);
  } catch {
    return chess.attackers(to, piece.color).includes(from);
  }
}

/** Can the side to move take the piece that just arrived on this square? */
export function canTakeBack(chess: Chess, square: Square): boolean {
  return chess.moves({ verbose: true }).some((m) => m.to === square && !!m.captured);
}

function pieces(chess: Chess, color: 'w' | 'b') {
  return chess
    .board()
    .flat()
    .filter((p) => !!p && p.color === color && p.type !== 'k') as {
    square: Square;
    type: string;
    color: 'w' | 'b';
  }[];
}

/** No enemy pawn can stop or take this pawn on its way. */
export function isPassedPawn(chess: Chess, square: Square): boolean {
  const pawn = chess.get(square);
  if (pawn?.type !== 'p') return false;
  const file = square.charCodeAt(0);
  const rank = Number(square[1]);
  return !pieces(chess, pawn.color === 'w' ? 'b' : 'w').some((p) => {
    if (p.type !== 'p' || Math.abs(p.square.charCodeAt(0) - file) > 1) return false;
    const r = Number(p.square[1]);
    return pawn.color === 'w' ? r > rank : r < rank;
  });
}

/** A checkmate that the side to move can give right now, like "Qxf7". */
const mateNow = (chess: Chess) =>
  chess
    .moves()
    .find((san) => san.endsWith('#'))
    ?.slice(0, -1);

/** The position with the other side to move: what comes if this side does nothing. */
function ifPassed(chess: Chess): Chess | null {
  // A check has to be answered, so nobody can wait for what comes next.
  if (chess.inCheck()) return null;
  const f = chess.fen().split(' ');
  f[1] = f[1] === 'w' ? 'b' : 'w';
  f[3] = '-';
  return new Chess(f.join(' '));
}

/** A checkmate in one that this move prepares, and one that it takes away (D-627). */
function mateFacts(before: Chess, after: Chess): string[] {
  // A check only puts the other side's threat off.
  if (after.inCheck()) return [];
  const theirs = ifPassed(before);
  const stopped = theirs && mateNow(theirs);
  const threat = mateNow(ifPassed(after)!);
  return [
    ...(stopped && !mateNow(after) ? [`stops the threat of checkmate with ${stopped}`] : []),
    // One that could be given instead of this move is not news.
    ...(threat && !mateNow(before) ? [`threatens checkmate with ${threat}`] : []),
  ];
}

const and = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;

/**
 * At most `max` facts about a move, most important first, each as a verb phrase that
 * follows the move's name: "takes back on d5", "attacks the queen on b6".
 * `previousUci` and the piece it captured tell taking back from winning a piece.
 */
export function moveFacts(
  fen: string,
  uci: string,
  opts: { previousUci?: string | null; previousCaptured?: string | null; max?: number } = {},
): string[] {
  const before = new Chess(fen);
  const inCheck = before.inCheck();
  const from = uci.slice(0, 2) as Square;
  const to = uci.slice(2, 4) as Square;
  const wasEnPrise = enPrise(before, from);
  const me = before.turn();
  const them = me === 'w' ? 'b' : 'w';
  const targetFree = !!before.get(to) && !before.isAttacked(to, them);
  const chess = new Chess(fen);
  const m = playUci(chess, uci);
  if (!m) return [];
  if (chess.isCheckmate()) return ['is checkmate'];
  const facts: string[] = [];
  const piece = chess.get(to)!;
  const value = VALUE[piece.type]!;
  const safe = !enPrise(chess, to);
  const ply = (before.moveNumber() - 1) * 2 + (me === 'w' ? 0 : 1);
  const phase = gamePhase(fen, ply);

  if (chess.isStalemate()) return ['is stalemate'];
  if (m.promotion) facts.push(`promotes to a ${pieceName(m.promotion)}`);
  if (m.captured) {
    const name = pieceName(m.captured);
    const before = opts.previousUci?.slice(2, 4) === to ? opts.previousCaptured : null;
    if (before && VALUE[m.captured]! <= VALUE[before]!) facts.push(`takes back on ${to}`);
    else if (targetFree && !canTakeBack(chess, to))
      facts.push(`takes the undefended ${name} on ${to}`);
    else facts.push(`takes the ${name} on ${to}`);
  }
  if (m.san.startsWith('O-O')) facts.push('moves the king away from the center');
  if (inCheck && !m.captured) facts.push('gets out of check');
  if (chess.inCheck()) facts.push('gives check');
  facts.push(...mateFacts(before, chess));

  // New threats by the moved piece, only when it stays there: not when it can simply be
  // taken, and not in the middle of a trade.
  if (safe && !(m.captured && canTakeBack(chess, to))) {
    const targets = pieces(chess, them)
      .filter((t) => chess.attackers(t.square, me).includes(to))
      .filter((t) => {
        // The same attack before the move is not news.
        const old = before.attackers(t.square, me).includes(from);
        if (old) return false;
        if (VALUE[t.type]! <= value && chess.isAttacked(t.square, them)) return false;
        return couldTake(chess, to, t.square);
      })
      .sort((a, b) => VALUE[b.type]! - VALUE[a.type]!)
      .slice(0, 2);
    // A loose pawn next to a bigger target is noise.
    const main = targets.filter((t, i) => i === 0 || t.type !== 'p');
    if (main.length)
      facts.push(`attacks ${and(main.map((t) => `the ${pieceName(t.type)} on ${t.square}`))}`);
  }
  if (wasEnPrise && safe && !m.captured && piece.type !== 'p' && piece.type !== 'k')
    facts.push(`moves the ${pieceName(piece.type)} out of danger`);

  // An own piece that could be taken for free, and now has a defender.
  const saved = pieces(chess, me).find(
    (p) =>
      p.square !== to &&
      chess.attackers(p.square, me).includes(to) &&
      enPrise(before, p.square) &&
      !enPrise(chess, p.square),
  );
  if (saved) facts.push(`protects the ${pieceName(saved.type)} on ${saved.square}`);

  if (HOME[me + piece.type]?.includes(from) && phase === 'opening' && !m.captured)
    facts.push(`develops the ${pieceName(piece.type)}`);
  if (piece.type === 'p' && phase === 'opening' && CENTER.includes(to) && !m.captured)
    facts.push('takes space in the center');
  if (
    piece.type === 'p' &&
    phase === 'endgame' &&
    !m.captured &&
    !m.promotion &&
    isPassedPawn(chess, to)
  )
    facts.push('pushes the passed pawn');
  if (piece.type === 'r' && from[0] !== to[0] && !m.captured) {
    const pawns = [...pieces(chess, 'w'), ...pieces(chess, 'b')].filter((p) => p.type === 'p');
    if (!pawns.some((p) => p.square[0] === to[0]))
      facts.push(`puts the rook on the open ${to[0]}-file`);
  }
  if (piece.type === 'k' && phase === 'endgame' && !m.captured && !inCheck) {
    const far = (s: string) =>
      Math.max(Math.abs(s.charCodeAt(0) - 100.5), Math.abs(Number(s[1]) - 4.5));
    if (far(to) <= 1.5 && far(to) < far(from)) facts.push('brings the king toward the center');
  }
  return facts.slice(0, opts.max ?? 2);
}

/** "attacks the rook on e2 and gives check" */
export function factsText(facts: string[]): string {
  return and(facts);
}
