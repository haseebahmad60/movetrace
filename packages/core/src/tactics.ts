import { Chess, type Move, type Square } from 'chess.js';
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

/**
 * After each of the player's moves in an engine line: the material won so far that the
 * rest of the line never gives back, in pawns. Read after the opponent's reply, so a
 * capture that is taken back wins nothing. A line that stops in the middle of an exchange
 * is read up to the exchange.
 */
export function heldGains(fen: string, line: string[]): number[] {
  const chess = new Chess(fen);
  const me = chess.turn();
  const them = me === 'w' ? 'b' : 'w';
  const lead = () => material(chess, me) - material(chess, them);
  const start = lead();
  const gains: number[] = [];
  for (let i = 0; i < line.length; i += 2) {
    let last = playUci(chess, line[i]!);
    if (!last) break;
    const reply = line[i + 1];
    if (reply) last = playUci(chess, reply);
    if (!last) break;
    const canTakeBack = () =>
      chess.moves({ verbose: true }).some((m) => m.captured && m.to === last.to);
    if (i + 2 >= line.length && last.captured && canTakeBack()) break;
    gains.push(lead() - start);
  }
  for (let i = gains.length - 2; i >= 0; i--) gains[i] = Math.min(gains[i]!, gains[i + 1]!);
  return gains;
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

/** A line played out once, with everything the detectors ask about it. */
interface Replay {
  /** The position before each move, and the last one. fens[0] is where the line starts. */
  fens: string[];
  moves: Move[];
  /** The starting side's material lead in each of those positions. */
  leads: number[];
  /** The last position is checkmate. */
  mate: boolean;
}

/** A tactic may start on ply 4 (START_PLIES), and its proof is up to 8 plies long. */
const REPLAY_PLIES = 12;

/**
 * chess.js is slow at playing moves, and every detector reads the same line. So a line is
 * played once and kept for as long as the list itself is in use (D-321).
 */
const replays = new WeakMap<readonly string[], Replay>();

function replay(fen: string, line: string[]): Replay {
  const kept = replays.get(line);
  if (kept?.fens[0] === fen) return kept;
  const chess = new Chess(fen);
  const attacker = chess.turn();
  const lead = () => material(chess, attacker) - material(chess, other(attacker));
  const r: Replay = { fens: [fen], moves: [], leads: [lead()], mate: false };
  for (const uci of line.slice(0, REPLAY_PLIES)) {
    const m = playUci(chess, uci);
    if (!m) break;
    r.moves.push(m);
    r.fens.push(m.after);
    r.leads.push(lead());
  }
  r.mate = chess.isCheckmate();
  replays.set(line, r);
  return r;
}

/** The rest of a line from an even ply on, without playing it again. */
function replayFrom(r: Replay, line: string[], start: number): string[] {
  const sub = line.slice(start);
  replays.set(sub, {
    fens: r.fens.slice(start),
    moves: r.moves.slice(start),
    leads: r.leads.slice(start),
    mate: r.mate,
  });
  return sub;
}

/** Plays `line` from `fen` and measures what the side to move gains. */
export function lineOutcome(fen: string, line: string[], maxPlies = 8): LineOutcome {
  const r = replay(fen, line);
  const played = Math.min(maxPlies, r.moves.length);
  const captures: LineOutcome['captures'] = [];
  r.moves.slice(0, played).forEach((m, ply) => {
    if (ply % 2 === 0 && m.captured) captures.push({ ply, square: m.to, piece: m.captured });
  });
  return {
    played,
    swing: r.leads[played]! - r.leads[0]!,
    // Nobody moves after a checkmate, so it can only be the line's last position.
    mate: r.mate && played === r.moves.length && played % 2 === 1,
    captures,
  };
}

/** What one move wins by itself, in pawns: the piece it takes, and a promotion. */
export function moveGain(fen: string, uci: string): number {
  const m = playUci(new Chess(fen), uci);
  if (!m) return 0;
  return (m.captured ? VALUE[m.captured]! : 0) + (m.promotion ? VALUE[m.promotion]! - 1 : 0);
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

export type LineMotif =
  'fork' | 'pin' | 'skewer' | 'discovered_attack' | 'removing_the_defender' | 'deflection';

export interface PieceOn {
  type: string;
  square: string;
}

/** A tactic the line proves, with the move and the pieces it is about (D-552). */
export interface TacticProof {
  motif: LineMotif;
  /** The move that plays it, and how many plies into the line it comes. */
  san: string;
  ply: number;
  /**
   * The victim's pieces, the main one first.
   * fork: all attacked pieces. pin, skewer: the front piece and the one behind it.
   * discovered attack: the piece that is attacked. removing the defender: the piece taken and
   * the one it guarded. deflection: the piece that is dragged away.
   */
  targets: PieceOn[];
  /** discovered attack: the attacker's piece behind the one that moved. */
  by?: PieceOn;
  /** deflection: the move that uses it. */
  then?: string;
}

/** What a detector says when the line proves its tactic. */
type Found = Pick<TacticProof, 'targets' | 'by' | 'then'> | null;

const on = ({ type, square }: PieceOn): PieceOn => ({ type, square });

/** A pin or skewer found after the attacker's first move. */
interface LineTactic {
  front: { square: Square; type: string };
  back: { square: Square; type: string };
}

/** Pins and skewers created by the attacker's first move with a bishop, rook or queen. */
function lineTactics(fen: string, line: string[]): { pins: LineTactic[]; skewers: LineTactic[] } {
  const { fens, moves } = replay(fen, line);
  const m = moves[0];
  const out = { pins: [] as LineTactic[], skewers: [] as LineTactic[] };
  if (!m) return out;
  const chess = new Chess(fens[1]);
  const attacker = m.color;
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
function pinIn(fen: string, line: string[]): Found {
  if (!line.length) return null;
  const { pins } = lineTactics(fen, line);
  if (!pins.length) return null;
  const o = lineOutcome(fen, line);
  // The pinned piece itself must fall, still on its square (D-065).
  const pin = works(o) && pins.find((p) => capturedLater(o, p.front));
  return pin ? { targets: [on(pin.front), on(pin.back)] } : null;
}

/** The attacker captures this very piece on its square later in the line. */
function capturedLater(o: LineOutcome, piece: { square: string; type: string }): boolean {
  return o.captures.some((c) => c.ply > 0 && c.square === piece.square && c.piece === piece.type);
}

/**
 * Skewer: the first move attacks a big victim piece (or the king) with a smaller piece
 * of at least a knight's value behind it, and later the attacker captures on that square.
 */
function skewerIn(fen: string, line: string[]): Found {
  if (!line.length) return null;
  const { skewers } = lineTactics(fen, line);
  if (!skewers.length) return null;
  const o = lineOutcome(fen, line);
  const skewer = works(o) && skewers.find((s) => capturedLater(o, s.back));
  return skewer ? { targets: [on(skewer.front), on(skewer.back)] } : null;
}

/**
 * Discovered attack: the first move uncovers a bishop, rook or queen that now attacks a
 * victim piece worth at least a knight (or gives check), and the line wins material or
 * mates *through* that uncovered attack (D-065):
 * - the uncovered target is captured on its square later in the line, or
 * - the uncovered target is the king (a discovered check) and the line wins or mates.
 * The geometry alone, with the gain coming from somewhere else, is not enough.
 */
function discoveredIn(fen: string, line: string[]): Found {
  if (!line.length) return null;
  const { fens, moves } = replay(fen, line);
  const m = moves[0];
  if (!m) return null;
  const chess = new Chess(fens[1]);
  const { from, color: attacker } = m;
  const targets: { square: Square; type: string; by: PieceOn }[] = [];
  // Look outward from the square the piece left: a slider behind it, a target in front.
  for (const d of [...ROOK_DIRS, ...BISHOP_DIRS]) {
    const back = ray(chess, from, [-d[0], -d[1]] as [number, number])[0];
    const front = ray(chess, from, d)[0];
    if (!back || !front || back.color !== attacker || front.color === attacker) continue;
    if (back.square === m.to || front.square === m.to) continue;
    if (!dirsOf(back.type).some(([x, y]) => x === d[0] && y === d[1])) continue;
    if (front.type === 'k' || VALUE[front.type]! >= 3) targets.push({ ...front, by: on(back) });
  }
  if (!targets.length) return null;
  const o = lineOutcome(fen, line);
  const target = works(o) && targets.find((t) => t.type === 'k' || capturedLater(o, t));
  return target ? { targets: [on(target)], by: target.by } : null;
}

/**
 * Removing the defender: the first move captures a victim piece that was the only
 * defender of another victim piece, and the attacker captures that piece later in the line.
 */
function removedDefenderIn(fen: string, line: string[]): Found {
  if (line.length < 3) return null;
  const chess = new Chess(fen);
  const attacker = chess.turn();
  const victim = other(attacker);
  const target = line[0]!.slice(2, 4) as Square;
  const defender = chess.get(target);
  if (!defender || defender.color !== victim) return null;
  // Victim pieces (knight or better) whose only defender is the piece about to be taken.
  const guarded: string[] = [];
  for (const row of chess.board())
    for (const s of row) {
      if (!s || s.color !== victim || s.type === 'k' || VALUE[s.type]! < 3) continue;
      if (s.square === target) continue;
      const defenders = chess.attackers(s.square, victim);
      if (defenders.length === 1 && defenders[0] === target) guarded.push(s.square);
    }
  if (!guarded.length) return null;
  const o = lineOutcome(fen, line);
  const pieceOn = new Map(guarded.map((g) => [g, chess.get(g as Square)?.type]));
  const fell =
    works(o) &&
    o.captures.find(
      (c) => c.ply >= 2 && guarded.includes(c.square) && pieceOn.get(c.square) === c.piece,
    );
  if (!fell) return null;
  return {
    targets: [
      { type: defender.type, square: target },
      { type: fell.piece, square: fell.square },
    ],
  };
}

/**
 * Deflection: the attacker's first move (a check or a capture) forces a victim piece to
 * move away from a square it was guarding, and the attacker's next move lands there and
 * wins material or mates. The gain must come after the piece was dragged away (D-180): a
 * capture that wins a queen by itself is no deflection, whatever the reply is.
 */
function deflectionIn(fen: string, line: string[]): Found {
  if (line.length < 3) return null;
  const { fens, moves } = replay(fen, line);
  const [first, answer] = moves;
  if (!first) return null;
  const chess = new Chess(fens[1]);
  const victim = other(first.color);
  if (!first.captured && !chess.inCheck()) return null;
  const reply = line[1]!;
  const third = line[2]!;
  const landing = third.slice(2, 4) as Square;
  const guardedBefore = chess.attackers(landing, victim).includes(reply.slice(0, 2) as Square);
  if (!guardedBefore) return null;
  if (!answer) return null;
  const later = new Chess(fens[2]);
  // Moving away, not recapturing on the landing square itself.
  if (reply.slice(2, 4) === landing) return null;
  // Forced: it takes the piece that gave the check or captured, or it answers the check.
  if (reply.slice(2, 4) !== first.to && !first.san.endsWith('+')) return null;
  // It was the last guard: nothing else covers the square now.
  if (later.attackers(landing, victim).length) return null;
  if (!works(lineOutcome(fen, line)) || !works(lineOutcome(fens[2]!, line.slice(2)))) return null;
  const then = moves[2]?.san;
  return { targets: [{ type: answer.piece, square: answer.from }], ...(then && { then }) };
}

/**
 * Fork: the attacker's first move lands a piece that attacks two or more victim pieces,
 * each worth more than it (or the king), and later in the line the attacker captures one
 * of them on its square, winning material or mating.
 */
function forkIn(fen: string, line: string[]): Found {
  if (line.length < 3) return null;
  const { fens, moves } = replay(fen, line);
  const m = moves[0];
  if (!m) return null;
  const chess = new Chess(fens[1]);
  const attacker = m.color;
  const forker = chess.get(m.to);
  if (!forker) return null;
  const targets: { square: string; type: string }[] = [];
  for (const row of chess.board())
    for (const s of row) {
      if (!s || s.color === attacker) continue;
      if (s.type !== 'k' && VALUE[s.type]! <= VALUE[forker.type]!) continue;
      if (chess.attackers(s.square, attacker).includes(m.to)) targets.push(s);
    }
  if (targets.length < 2) return null;
  const o = lineOutcome(fen, line);
  const proven =
    works(o) &&
    o.captures.some(
      (c) => c.ply >= 2 && targets.some((t) => t.square === c.square && t.type === c.piece),
    );
  if (!proven) return null;
  return { targets: targets.map(on).sort((x, y) => VALUE[y.type]! - VALUE[x.type]!) };
}

/**
 * The attacker moves a tactic may start on, counted in plies of the line: the first move,
 * and since D-079 the second and third. A quiet move first (a king step, a pawn push, a
 * check that changes nothing) often sets up the fork or pin that wins.
 */
const START_PLIES = [0, 2, 4];

const DETECTORS: readonly [LineMotif, (fen: string, line: string[]) => Found][] = [
  ['fork', forkIn],
  ['pin', pinIn],
  ['skewer', skewerIn],
  ['discovered_attack', discoveredIn],
  ['removing_the_defender', removedDefenderIn],
  ['deflection', deflectionIn],
];

/** Every line tactic found, in a fixed order, each where it comes first in the line. */
export function lineTacticProofs(fen: string, line: string[]): TacticProof[] {
  const found = new Map<LineMotif, TacticProof>();
  const r = replay(fen, line);
  const whole = works(lineOutcome(fen, line));
  for (const start of START_PLIES) {
    // The line is over, or stopped at an illegal move, before this attempt starts.
    if (start >= line.length || start >= r.moves.length) break;
    const sub = replayFrom(r, line, start);
    const here = r.fens[start]!;
    // A later start counts only when the whole line wins too: the attacker must not have
    // given material away on the moves before it.
    if (start > 0 && !whole) break;
    for (const [motif, find] of DETECTORS) {
      // A fork or skewer also makes a piece move away. One name for one idea is enough.
      if (found.has(motif) || (motif === 'deflection' && found.size)) continue;
      const proof = find(here, sub);
      if (proof) found.set(motif, { motif, san: r.moves[start]!.san, ply: start, ...proof });
    }
  }
  return DETECTORS.flatMap(([motif]) => found.get(motif) ?? []);
}

/** The names of the line tactics found. */
export const lineMotifs = (fen: string, line: string[]): LineMotif[] =>
  lineTacticProofs(fen, line).map((p) => p.motif);

/** Does this tactic start on the line's first move? */
const starts = (find: (fen: string, line: string[]) => Found) => (fen: string, line: string[]) =>
  find(fen, line) !== null;
export const isLineFork = starts(forkIn);
export const isPin = starts(pinIn);
export const isSkewer = starts(skewerIn);
export const isDiscoveredAttack = starts(discoveredIn);
export const isRemovingTheDefender = starts(removedDefenderIn);
export const isDeflection = starts(deflectionIn);
