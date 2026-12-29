/** Opening names by positionKey, like "C50 Italian Game". */
export type OpeningNames = Record<string, string>;

let loading: Promise<OpeningNames> | null = null;

/**
 * The names of known opening positions (D-093), from the lichess-org/chess-openings list
 * (CC0). The file is large, so it is its own chunk and is only downloaded by pages that
 * ask for it. A failed download is tried again on the next call.
 */
export function loadOpeningNames(): Promise<OpeningNames> {
  loading ??= import('../data/opening-names.json')
    .then((m) => m.default as OpeningNames)
    .catch((err: unknown) => {
      loading = null;
      throw err;
    });
  return loading;
}

/** "C50 Italian Game" without its ECO code. */
export function withoutEco(name: string): string {
  return name.replace(/^[A-E]\d\d /, '');
}
