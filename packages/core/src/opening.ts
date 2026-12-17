/**
 * The opening family of a Chess.com game, like "Sicilian Defense" or "Italian Game".
 *
 * Chess.com puts the full opening in the PGN as a link:
 *   [ECOUrl "https://www.chess.com/openings/Sicilian-Defense-Najdorf-Variation-6.Be3"]
 * We keep the words up to the first "Defense", "Opening", "Game", "Gambit", "Attack" or
 * "System", which is the family. Variations are too fine-grained for a filter: most would
 * have one or two games. Falls back to the ECO code's broad group.
 */
const FAMILY_END = new Set(['Defense', 'Opening', 'Game', 'Gambit', 'Attack', 'System']);

/** Chess.com's links drop apostrophes: "Kings Pawn", "Alekhines Defense". */
const POSSESSIVE = /\b(Kings|Queens|Bishops|Alekhines|Petrovs|Owens|Birds|Larsens)\b/g;

const ECO_GROUPS: Record<string, string> = {
  A: 'Flank openings (ECO A)',
  B: 'Semi-open games (ECO B)',
  C: 'Open games and French (ECO C)',
  D: 'Closed games (ECO D)',
  E: 'Indian defenses (ECO E)',
};

export function openingFamily(pgn: string): string | null {
  const url = /\[ECOUrl "[^"]*\/openings\/([^"]+)"\]/.exec(pgn)?.[1];
  if (url) {
    const words = url.split('-').filter((w) => /^[A-Za-z']+$/.test(w));
    const end = words.findIndex((w) => FAMILY_END.has(w));
    const family = (end === -1 ? words.slice(0, 3) : words.slice(0, end + 1)).join(' ');
    if (family) return family.replace(POSSESSIVE, (w) => `${w.slice(0, -1)}'s`);
  }
  const eco = /\[ECO "([A-E])\d\d"\]/.exec(pgn)?.[1];
  return eco ? ECO_GROUPS[eco]! : null;
}

/**
 * The full opening name with its variation, like "Sicilian Defense Najdorf Variation",
 * from the same ECOUrl. Move numbers in the link ("6.Be3") are dropped. Null without a link.
 */
export function openingVariation(pgn: string): string | null {
  const url = /\[ECOUrl "[^"]*\/openings\/([^"]+)"\]/.exec(pgn)?.[1];
  if (!url) return null;
  const words = url.split('-').filter((w) => /^[A-Za-z']+$/.test(w));
  const name = words.join(' ').replace(POSSESSIVE, (w) => `${w.slice(0, -1)}'s`);
  return name || null;
}

/**
 * The moves of a PGN in SAN, read straight from the text: headers, {comments},
 * (variations), move numbers, $NAGs and the result are skipped. Much faster than
 * replaying the game with chess.js, which matters for hundreds of games (D-056).
 * The moves are not checked for legality; Chess.com's PGNs are already legal.
 */
export function pgnSans(pgn: string): string[] {
  let text = pgn.replace(/^\s*\[[^\]]*\]\s*$/gm, '').replace(/\{[^}]*\}/g, ' ');
  // Remove variations, innermost first.
  while (/\([^()]*\)/.test(text)) text = text.replace(/\([^()]*\)/g, ' ');
  return text
    .split(/\s+/)
    .map((t) => t.replace(/^\d+\.+/, ''))
    .filter((t) => t && !/^(\$\d+|1-0|0-1|1\/2-1\/2|\*)$/.test(t));
}

/** Full moves in a game: 41 plies is 21 moves. */
export function moveCount(pgn: string): number {
  return Math.ceil(pgnSans(pgn).length / 2);
}
