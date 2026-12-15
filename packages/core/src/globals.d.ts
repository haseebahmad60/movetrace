/**
 * The few runtime globals core uses that exist in browsers, Web Workers AND Node.
 * We declare only these instead of loading the full DOM types, so code that touches
 * `window` or `document` (browser only) fails to compile in core.
 */
interface FetchResponseLike {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}
declare function fetch(url: string): Promise<FetchResponseLike>;
declare function setTimeout(callback: () => void, ms: number): unknown;
