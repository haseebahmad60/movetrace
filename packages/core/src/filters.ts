import type { MistakeKind } from './classify';
import { isPuzzleTheme, puzzleThemes, THEME_LABEL, type PuzzleTheme } from './puzzle-themes';
import type { Mistake } from './mistakes';
import { MOTIF_LABEL, MOTIFS, type Motif } from './motifs';
import { PHASES, type Phase } from './phase';
import { CLOCK_BUCKETS, clockBucket, isClockBucket, type ClockBucket } from './clock-report';
import type { TimeClass } from './game';

/** Starting a move with under this many seconds on your clock counts as time trouble. */
export const TIME_TROUBLE_SECONDS = 60;

export type PatternKind = 'positions' | 'structures';

/**
 * Which mistakes to show or practice. Every field is optional; an empty filter matches
 * everything. It round-trips through the address bar (filterToParams / filterFromParams),
 * so "Practice fork mistakes" is a link like #/puzzles?motif=fork (decision D-041).
 */
export interface MistakeFilter {
  motif?: Motif;
  phase?: Phase;
  kind?: MistakeKind;
  /** Blunders and missed wins only. */
  serious?: boolean;
  /** Under TIME_TROUBLE_SECONDS on the clock. */
  timePressure?: boolean;
  gameId?: string;
  /** Opening family, as `openingFamily` gives it. */
  opening?: string;
  /** A deja vu pattern: the kind and its "color|key". */
  pattern?: { kind: PatternKind; key: string };
  /** Only mistakes from the player's last N games. */
  recent?: number;
  /** Only mistakes in positions or pawn structures the player keeps reaching. */
  dejaVu?: boolean;
  /** A puzzle theme, like mate in 2 or quiet move (D-055). */
  theme?: PuzzleTheme;
  /** A clock range from the clock report (D-066). */
  clock?: ClockBucket;
  /** Only mistakes from games of this time control. */
  timeClass?: TimeClass;
  /** Only mistakes from this move of the game on (D-659). */
  fromMove?: number;
}

/**
 * True when the filter asks for mistakes the player repeats. Those are puzzles even where many
 * moves are right (D-550): the lesson is to stop playing the usual move.
 */
export const asksForRepeated = (f: MistakeFilter): boolean => !!(f.dejaVu || f.pattern);

/** Facts about a mistake that live outside it (its game's opening, its deja vu keys). */
export interface FilterContext {
  openingOf?: (gameId: string) => string | null;
  patternKeyOf?: (m: Mistake, kind: PatternKind) => string | null;
  /** The ids of the player's last `recent` games. */
  recentGameIds?: ReadonlySet<string>;
  isDejaVu?: (m: Mistake) => boolean;
  timeClassOf?: (gameId: string) => TimeClass | null;
}

/** Ply 0 and 1 are move 1. */
export const moveNumber = (ply: number) => Math.floor(ply / 2) + 1;

export function matchesFilter(m: Mistake, f: MistakeFilter, ctx: FilterContext = {}): boolean {
  if (f.motif && !m.motifs.includes(f.motif)) return false;
  if (f.phase && m.phase !== f.phase) return false;
  if (f.kind && m.kind !== f.kind) return false;
  if (f.serious && m.kind === 'mistake') return false;
  if (f.timePressure && (m.clockBefore == null || m.clockBefore >= TIME_TROUBLE_SECONDS))
    return false;
  if (f.gameId && m.gameId !== f.gameId) return false;
  if (f.opening && ctx.openingOf?.(m.gameId) !== f.opening) return false;
  if (f.pattern && ctx.patternKeyOf?.(m, f.pattern.kind) !== f.pattern.key) return false;
  if (f.recent && !ctx.recentGameIds?.has(m.gameId)) return false;
  if (f.dejaVu && !ctx.isDejaVu?.(m)) return false;
  if (f.theme && !puzzleThemes(m).includes(f.theme)) return false;
  if (f.clock && (m.clockBefore == null || clockBucket(m.clockBefore) !== f.clock)) return false;
  if (f.fromMove && moveNumber(m.ply) < f.fromMove) return false;
  if (f.timeClass && ctx.timeClassOf?.(m.gameId) !== f.timeClass) return false;
  return true;
}

export function isEmptyFilter(f: MistakeFilter): boolean {
  return Object.values(f).every((v) => v === undefined || v === false);
}

const KINDS: readonly MistakeKind[] = ['blunder', 'mistake', 'missed_win'];
const TIME_CLASSES: readonly TimeClass[] = ['bullet', 'blitz', 'rapid', 'daily'];

/** For links: only the fields that are set. */
export function filterToParams(f: MistakeFilter): Record<string, string> {
  const out: Record<string, string> = {};
  if (f.motif) out.motif = f.motif;
  if (f.phase) out.phase = f.phase;
  if (f.kind) out.type = f.kind;
  if (f.serious) out.serious = '1';
  if (f.timePressure) out.time = 'pressure';
  if (f.gameId) out.game = f.gameId;
  if (f.opening) out.opening = f.opening;
  if (f.pattern) {
    out.pattern = f.pattern.kind;
    out.key = f.pattern.key;
  }
  if (f.recent) out.recent = String(f.recent);
  if (f.dejaVu) out.dejavu = '1';
  if (f.theme) out.theme = f.theme;
  if (f.clock) out.clock = f.clock;
  if (f.timeClass) out.tc = f.timeClass;
  if (f.fromMove) out.from = String(f.fromMove);
  return out;
}

/** Reads a filter back from the address bar. Unknown values are dropped. */
export function filterFromParams(p: { get(name: string): string | null }): MistakeFilter {
  const f: MistakeFilter = {};
  const motif = p.get('motif');
  if (motif && (MOTIFS as readonly string[]).includes(motif)) f.motif = motif as Motif;
  const phase = p.get('phase');
  if (phase && (PHASES as readonly string[]).includes(phase)) f.phase = phase as Phase;
  const kind = p.get('type');
  if (kind && (KINDS as readonly string[]).includes(kind)) f.kind = kind as MistakeKind;
  if (p.get('serious') === '1') f.serious = true;
  if (p.get('time') === 'pressure') f.timePressure = true;
  const game = p.get('game');
  if (game) f.gameId = game;
  const opening = p.get('opening');
  if (opening) f.opening = opening;
  // "kind" was the deja vu parameter before Dec 2026; old links still work.
  const pattern = p.get('pattern') ?? p.get('kind');
  const key = p.get('key');
  if ((pattern === 'positions' || pattern === 'structures') && key)
    f.pattern = { kind: pattern, key };
  const recent = Number(p.get('recent'));
  if (Number.isInteger(recent) && recent > 0 && recent <= 1000) f.recent = recent;
  if (p.get('dejavu') === '1') f.dejaVu = true;
  const theme = p.get('theme');
  if (theme && isPuzzleTheme(theme)) f.theme = theme;
  const clock = p.get('clock');
  if (clock && isClockBucket(clock)) f.clock = clock;
  const tc = p.get('tc');
  if (tc && (TIME_CLASSES as readonly string[]).includes(tc)) f.timeClass = tc as TimeClass;
  const from = Number(p.get('from'));
  if (Number.isInteger(from) && from > 1 && from <= 100) f.fromMove = from;
  return f;
}

const KIND_WORDS: Record<MistakeKind, string> = {
  blunder: 'blunders',
  mistake: 'mistakes',
  missed_win: 'missed wins',
};

/** A short label like "fork mistakes in the endgame". */
export function describeFilter(f: MistakeFilter): string {
  const parts: string[] = [];
  if (f.motif) parts.push(MOTIF_LABEL[f.motif].toLowerCase());
  if (f.timePressure) parts.push('time-pressure');
  if (f.dejaVu) parts.push('deja vu');
  if (f.theme) parts.push(THEME_LABEL[f.theme].toLowerCase());
  if (f.timeClass) parts.push(f.timeClass);
  let noun = f.kind ? KIND_WORDS[f.kind] : f.serious ? 'blunders and missed wins' : 'mistakes';
  if (f.pattern)
    noun = `${noun} from one deja vu ${f.pattern.kind === 'positions' ? 'position' : 'pawn structure'}`;
  const where: string[] = [];
  if (f.phase) where.push(`in the ${f.phase}`);
  if (f.fromMove) where.push(`from move ${f.fromMove} on`);
  if (f.opening) where.push(`in the ${f.opening}`);
  if (f.gameId) where.push('from one game');
  if (f.recent) where.push(`from your last ${f.recent} games`);
  if (f.clock)
    where.push(
      `with ${CLOCK_BUCKETS.find((b) => b.id === f.clock)!.label.toLowerCase()} on the clock`,
    );
  return [...parts, noun, ...where].join(' ');
}
