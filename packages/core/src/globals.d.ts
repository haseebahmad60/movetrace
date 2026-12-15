/**
 * The few runtime globals core uses that exist in browsers, Web Workers AND Node.
 * We declare only these instead of loading the full DOM types, so code that touches
 * `window` or `document` (browser only) fails to compile in core.
 * (Apps that import core have the real definitions from their own DOM or Node types.)
 */
declare function fetch(url: string): Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;
declare function setTimeout(callback: () => void, ms: number): unknown;
