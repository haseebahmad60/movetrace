import { Chess, type Square } from 'chess.js';
import type { Color } from './eval';

/*
 * Tactic detectors that read an engine line (decision D-040).
 *
 * Each detector gets a position and the engine's main line from it. The side to move in
 * that position is the "attacker"; the other side is the "victim". A detector names a
 * tactic only when two things are true:
 * 1. the geometry is on the board (the pin, the skewer, the discovered line), and
 * 2. the line proves it works: the attacker later wins material on the right square,
 *    or the line ends in mate.
 * Without both, the detector says nothing. A missing label is better than a wrong one.
 */

export const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

type C = 'w' | 'b';
const other = (c: C): C => (c === 'w' ? 'b' : 'w');
export const toC = (c: Color): C => (c === 'white' ? 'w' : 'b');

/** Plays a UCI move. Returns null if it is not legal here. */
export function playUci(chess: Chess, uci: string) {
  try {
    return chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4] : undefined,
    });
  } catch {
    return null;
  }
}

/** Material of one side in pawns, kings not counted. */
export function material(chess: Chess, color: C): number {
  let sum = 0;
  for (const row of chess.board())
    for (const sq of row) if (sq && sq.color === color && sq.type !== 'k') sum += VALUE[sq.type]!;
  return sum;
}

export interface LineOutcome {
  /** Legal moves of the line that were played (an illegal move stops it). */
  played: number;
  /**
   * How much the attacker's material lead grew over the line, in pawns. +3 means the
   * attacker won a piece (or the victim lost one).
   */
  swing: number;
  /** The line ends in checkmate of the victim. */
  mate: boolean;
  /** Squares where the attacker captured, with the ply index in the line. */
  captures: { ply: number; square: string; piece: string }[];
}

/** Plays `line` from `fen` and measures what the side to move gains. */
export function lineOutcome(fen: string, line: string[], maxPlies = 8): LineOutcome {
  const chess = new Chess(fen);
  const attacker = chess.turn();
  const lead = () => material(chess, attacker) - material(chess, other(attacker));
  const start = lead();
  const captures: LineOutcome['captures'] = [];
  let played = 0;
  for (const uci of line.slice(0, maxPlies)) {
    const mover = chess.turn();
    const m = playUci(chess, uci);
    if (!m) break;
    if (mover === attacker && m.captured)
      captures.push({ ply: played, square: m.to, piece: m.captured });
    played++;
  }
  return {
    played,
    swing: lead() - start,
    mate: chess.isCheckmate() && chess.turn() !== attacker,
    captures,
  };
}

/** The line wins at least a minor piece's worth (net), or mates. */
export function works(o: LineOutcome): boolean {
  return o.mate || o.swing >= 2;
}

const ROOK_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
const BISHOP_DIRS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

function dirsOf(type: string): readonly (readonly [number, number])[] {
  if (type === 'r') return ROOK_DIRS;
  if (type === 'b') return BISHOP_DIRS;
  if (type === 'q') return [...ROOK_DIRS, ...BISHOP_DIRS];
  return [];
}

const sq = (file: number, rank: number) =>
  file >= 0 && file < 8 && rank >= 0 && rank < 8
    ? ((String.fromCharCode(97 + file) + (rank + 1)) as Square)
    : null;
const fileOf = (s: string) => s.charCodeAt(0) - 97;
const rankOf = (s: string) => Number(s[1]) - 1;

/** The first two pieces met walking from `from` in direction d (not counting `from`). */
function ray(chess: Chess, from: string, d: readonly [number, number]) {
  const hits: { square: Square; type: string; color: C }[] = [];
  let f = fileOf(from) + d[0];
  let r = rankOf(from) + d[1];
  for (let s = sq(f, r); s && hits.length < 2; s = sq((f += d[0]), (r += d[1]))) {
    const p = chess.get(s);
    if (p) hits.push({ square: s, type: p.type, color: p.color });
  }
  return hits;
}

/** A pin or skewer found after the attacker's first move. */
interface LineTactic {
  front: { square: Square; type: string };
  back: { square: Square; type: string };
}

/** Pins and skewers created by the attacker's first move with a bishop, rook or queen. */
function lineTactics(fen: string, first: string): { pins: LineTactic[]; skewers: LineTactic[] } {
  const chess = new Chess(fen);
  const attacker = chess.turn();
  const m = playUci(chess, first);
  const out = { pins: [] as LineTactic[], skewers: [] as LineTactic[] };
  if (!m) return out;
  const piece = chess.get(m.to);
  if (!piece) return out;
  for (const d of dirsOf(piece.type)) {
    const [a, b] = ray(chess, m.to, d);
    if (!a || !b || a.color === attacker || b.color === attacker) continue;
    const va = VALUE[a.type]!;
    const vb = VALUE[b.type]!;
    // Pin: the front piece can't move without exposing a bigger piece (or the king).
    if (vb > va && a.type !== 'k') out.pins.push({ front: a, back: b });
    // Skewer: the front piece is the bigger one; when it moves, the one behind falls.
    else if ((va > vb || a.type === 'k') && vb >= 3) out.skewers.push({ front: a, back: b });
  }
  return out;
}

/**
 * Pin: the first move pins a victim piece to a bigger piece or the king, and later in
 * the line the attacker captures the pinned piece.
 */
export function isPin(fen: string, line: string[]): boolean {
  if (!line.length) return false;
  const { pins } = lineTactics(fen, line[0]!);
  if (!pins.length) return false;
  const o = lineOutcome(fen, line);
  // The pinned piece itself must fall, still on its square (D-065).
  return works(o) && pins.some((p) => capturedLater(o, p.front));
}

/** The attacker captures this very piece on its square later in the line. */
function capturedLater(o: LineOutcome, piece: { square: string; type: string }): boolean {
  return o.captures.some((c) => c.ply > 0 && c.square === piece.square && c.piece === piece.type);
}

/**
 * Skewer: the first move attacks a big victim piece (or the king) with a smaller piece
 * of at least a knight's value behind it, and later the attacker captures on that square.
 */
export function isSkewer(fen: string, line: string[]): boolean {
  if (!line.length) return false;
  const { skewers } = lineTactics(fen, line[0]!);
  if (!skewers.length) return false;
  const o = lineOutcome(fen, line);
  return works(o) && skewers.some((s) => capturedLater(o, s.back));
}

/**
 * Discovered attack: the first move uncovers a bishop, rook or queen that now attacks a
 * victim piece worth at least a knight (or gives check), and the line wins material or
 * mates *through* that uncovered attack (D-065):
 * - the uncovered target is captured on its square later in the line, or
 * - the uncovered target is the king (a discovered check) and the line wins or mates.
 * The geometry alone, with the gain coming from somewhere else, is not enough.
 */
export function isDiscoveredAttack(fen: string, line: string[]): boolean {
  if (!line.length) return false;
  const chess = new Chess(fen);
  const attacker = chess.turn();
  const from = line[0]!.slice(0, 2);
  const m = playUci(chess, line[0]!);
  if (!m) return false;
  const targets: { square: Square; type: string }[] = [];
  // Look outward from the square the piece left: a slider behind it, a target in front.
  for (const d of [...ROOK_DIRS, ...BISHOP_DIRS]) {
    const back = ray(chess, from, [-d[0], -d[1]] as [number, number])[0];
    const front = ray(chess, from, d)[0];
    if (!back || !front || back.color !== attacker || front.color === attacker) continue;
    if (back.square === m.to || front.square === m.to) continue;
    if (!dirsOf(back.type).some(([x, y]) => x === d[0] && y === d[1])) continue;
    if (front.type === 'k' || VALUE[front.type]! >= 3) targets.push(front);
  }
  if (!targets.length) return false;
  const o = lineOutcome(fen, line);
  if (!works(o)) return false;
  return targets.some((t) => t.type === 'k' || capturedLater(o, t));
}

/**
 * Removing the defender: the first move captures a victim piece that was the only
 * defender of another victim piece, and the attacker captures that piece later in the line.
 */
export function isRemovingTheDefender(fen: string, line: string[]): boolean {
  if (line.length < 3) return false;
  const chess = new Chess(fen);
  const attacker = chess.turn();
  const victim = other(attacker);
  const target = line[0]!.slice(2, 4) as Square;
  const defender = chess.get(target);
  if (!defender || defender.color !== victim) return false;
  // Victim pieces (knight or better) whose only defender is the piece about to be taken.
  const guarded: string[] = [];
  for (const row of chess.board())
    for (const s of row) {
      if (!s || s.color !== victim || s.type === 'k' || VALUE[s.type]! < 3) continue;
      if (s.square === target) continue;
      const defenders = chess.attackers(s.square, victim);
      if (defenders.length === 1 && defenders[0] === target) guarded.push(s.square);
    }
  if (!guarded.length) return false;
  const o = lineOutcome(fen, line);
  const pieceOn = new Map(guarded.map((g) => [g, chess.get(g as Square)?.type]));
  return (
    works(o) &&
    o.captures.some(
      (c) => c.ply >= 2 && guarded.includes(c.square) && pieceOn.get(c.square) === c.piece,
    )
  );
}

/**
 * Deflection: the attacker's first move (a check or a capture) forces a victim piece to
 * move away from a square it was guarding, and the attacker's next move lands there and
 * wins material or mates. The gain must come after the piece was dragged away (D-160): a
 * capture that wins a queen by itself is no deflection, whatever the reply is.
 */
export function isDeflection(fen: string, line: string[]): boolean {
  if (line.length < 3) return false;
  const chess = new Chess(fen);
  const attacker = chess.turn();
  const victim = other(attacker);
  const first = playUci(chess, line[0]!);
  if (!first || !(first.captured || chess.inCheck())) return false;
  const reply = line[1]!;
  const third = line[2]!;
  const landing = third.slice(2, 4) as Square;
  const guardedBefore = chess.attackers(landing, victim).includes(reply.slice(0, 2) as Square);
  if (!guardedBefore) return false;
  if (!playUci(chess, reply)) return false;
  // Moving away, not recapturing on the landing square itself.
  if (reply.slice(2, 4) === landing) return false;
  // Forced: it takes the piece that gave the check or captured, or it answers the check.
  if (reply.slice(2, 4) !== first.to && !first.san.endsWith('+')) return false;
  // It was the last guard: nothing else covers the square now.
  if (chess.attackers(landing, victim).length) return false;
  return works(lineOutcome(fen, line)) && works(lineOutcome(chess.fen(), line.slice(2)));
}

/**
 * Fork: the attacker's first move lands a piece that attacks two or more victim pieces,
 * each worth more than it (or the king), and later in the line the attacker captures one
 * of them on its square, winning material or mating.
 */
export function isLineFork(fen: string, line: string[]): boolean {
  if (line.length < 3) return false;
  const chess = new Chess(fen);
  const attacker = chess.turn();
  const m = playUci(chess, line[0]!);
  if (!m) return false;
  const forker = chess.get(m.to);
  if (!forker) return false;
  const targets: { square: string; type: string }[] = [];
  for (const row of chess.board())
    for (const s of row) {
      if (!s || s.color === attacker) continue;
      if (s.type !== 'k' && VALUE[s.type]! <= VALUE[forker.type]!) continue;
      if (chess.attackers(s.square, attacker).includes(m.to)) targets.push(s);
    }
  if (targets.length < 2) return false;
  const o = lineOutcome(fen, line);
  return (
    works(o) &&
    o.captures.some(
      (c) => c.ply >= 2 && targets.some((t) => t.square === c.square && t.type === c.piece),
    )
  );
}

export type LineMotif =
  'fork' | 'pin' | 'skewer' | 'discovered_attack' | 'removing_the_defender' | 'deflection';

/**
 * The attacker moves a tactic may start on, counted in plies of the line: the first move,
 * and since D-079 the second and third. A quiet move first (a king step, a pawn push, a
 * check that changes nothing) often sets up the fork or pin that wins.
 */
const START_PLIES = [0, 2, 4];

/** Every line tactic found, in a fixed order. */
export function lineMotifs(fen: string, line: string[]): LineMotif[] {
  const found = new Set<LineMotif>();
  const whole = works(lineOutcome(fen, line));
  const chess = new Chess(fen);
  let at = 0;
  for (const start of START_PLIES) {
    // Walk to the position where this attempt starts.
    for (; at < start; at++) if (!line[at] || !playUci(chess, line[at]!)) return order(found);
    const sub = line.slice(start);
    if (!sub.length) break;
    const here = chess.fen();
    // A later start counts only when the whole line wins too: the attacker must not have
    // given material away on the moves before it.
    if (start > 0 && !whole) break;
    if (isLineFork(here, sub)) found.add('fork');
    if (isPin(here, sub)) found.add('pin');
    if (isSkewer(here, sub)) found.add('skewer');
    if (isDiscoveredAttack(here, sub)) found.add('discovered_attack');
    if (isRemovingTheDefender(here, sub)) found.add('removing_the_defender');
    // A fork or skewer also makes a piece move away. One name for one idea is enough.
    if (!found.size && isDeflection(here, sub)) found.add('deflection');
  }
  return order(found);
}

const LINE_ORDER: LineMotif[] = [
  'fork',
  'pin',
  'skewer',
  'discovered_attack',
  'removing_the_defender',
  'deflection',
];

function order(found: Set<LineMotif>): LineMotif[] {
  return LINE_ORDER.filter((m) => found.has(m));
}
