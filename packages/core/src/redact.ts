/*
 * Error reports must not carry personal data: no emails, no usernames, no games (D-200).
 * An error message is free text, so both the web app and the API clean it here first.
 */

const MAX_LENGTH = 300;

const RULES: [RegExp, string][] = [
  // Drizzle puts the values of a failed query (an email, for example) after "params:".
  [/\s*\bparams:[\s\S]*$/i, ''],
  // Text the player gave, or a move, repeated by the PGN reader.
  [/(invalid (?:move|pgn|fen)[^:]*:)[\s\S]*$/i, '$1 [removed]'],
  // Links first, because they can hold an email or a name. Our own files keep their path.
  [/\bhttps?:\/\/[^\s"'`)]+/gi, '[link]'],
  [/[^\s@"'`<>()]+@[^\s@"'`<>()]+\.[^\s@"'`<>()]+/g, '[email]'],
  // The first field of a FEN is enough to know a position.
  [/(?:[pnbrqk1-8]{1,8}\/){7}[pnbrqk1-8]{1,8}(?: [wb] \S+ \S+(?: \d+ \d+)?)?/gi, '[position]'],
  [/\{[\s\S]*\}/g, '[data]'],
  [/\bchesscom:\S+/gi, '[game]'],
  [/\b\d{6,}\b/g, '[number]'],
];

const OWN_FILE = /\bhttps?:\/\/[^\s"'`)/]+(\/(?:assets|engine)\/[\w.-]+)[^\s"'`)]*/gi;

/** Quoted words that name code, not data: "(reading 'x')", 'column "x"', 'constraint "x"'. */
const QUOTED =
  /(\b(?:reading|setting|property|column|relation|table|constraint|index|schema|type|store|export named) )?(["'`])((?:(?!\2)[^\n])*)\2/gi;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * An error message without personal data. `names` are usernames we know, which can appear
 * without quotes.
 */
export function redact(text: string, names: readonly string[] = []): string {
  let out = text.replace(OWN_FILE, '$1');
  for (const [pattern, replacement] of RULES) out = out.replace(pattern, replacement);
  // The text of a failed query is ours: its values are not in it, they were in the params.
  if (!/^failed query:/i.test(out))
    out = out.replace(QUOTED, (all: string, before: string | undefined) =>
      before && !/\s/.test(all.slice(before.length)) ? all : `${before ?? ''}[text]`,
    );
  for (const name of names)
    if (name)
      out = out.replace(new RegExp(`(?<![\\w-])${escape(name)}(?![\\w-])`, 'gi'), '[player]');
  return out.length > MAX_LENGTH ? `${out.slice(0, MAX_LENGTH)}...` : out;
}

/**
 * Stops one broken thing from using up the free plan: the same report counts once per
 * `everyMs`, and there are at most `max` in that time.
 */
export class ReportLimit {
  private seen = new Map<string, number>();
  constructor(
    private readonly max: number,
    private readonly everyMs: number,
  ) {}

  allow(key: string, now: number): boolean {
    for (const [k, at] of this.seen) if (now - at >= this.everyMs) this.seen.delete(k);
    if (this.seen.has(key) || this.seen.size >= this.max) return false;
    this.seen.set(key, now);
    return true;
  }
}
