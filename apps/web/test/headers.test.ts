import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(import.meta.dirname, '..', path), 'utf8');

/** The Content-Security-Policy of the live site (D-452). */
describe('_headers', () => {
  const policy = /Content-Security-Policy: (.*)/.exec(read('public/_headers'))![1]!;

  it('allows the one script inside index.html, by the hash of its exact text', () => {
    const inline = [...read('index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)];
    expect(inline).toHaveLength(1);
    const hash = createHash('sha256').update(inline[0]![1]!).digest('base64');
    // Changed the script? Then put this hash in public/_headers, or the browser blocks it.
    expect(policy).toContain(`'sha256-${hash}'`);
  });

  it('allows no other code', () => {
    const scripts = /script-src ([^;]*)/.exec(policy)![1]!;
    expect(scripts).not.toContain("'unsafe-inline'");
    expect(scripts).not.toContain("'unsafe-eval'");
    expect(scripts).not.toMatch(/https?:|\*/);
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("frame-ancestors 'none'");
  });
});
