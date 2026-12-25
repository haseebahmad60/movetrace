import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SITE = 'https://movetrace-54w.pages.dev';
const web = join(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(web, path), 'utf8');
const all = (html: string, pattern: RegExp) => [...html.matchAll(pattern)].map((m) => m[1]!);

/** Every page a search engine may show, by its address. Cloudflare serves x.html as /x. */
const pages = new Map([
  ['/', read('index.html')],
  ...readdirSync(join(web, 'public'))
    .filter((name) => name.endsWith('.html') && name !== '404.html')
    .map((name) => [`/${name.replace('.html', '')}`, read(`public/${name}`)] as const),
]);

/** What search engines read (D-490 to D-492). */
describe('pages for search engines', () => {
  it.each([...pages])('%s has its own title, description and address', (path, html) => {
    const titles = all(html, /<title>([^<]+)<\/title>/g);
    const descriptions = all(html, /<meta\s+name="description"\s+content="([^"]+)"/g);
    expect(titles).toHaveLength(1);
    expect(descriptions).toHaveLength(1);
    // Search results cut off longer ones.
    expect(titles[0]!.length).toBeLessThanOrEqual(65);
    expect(descriptions[0]!.length).toBeLessThanOrEqual(160);
    expect(all(html, /<link\s+rel="canonical"\s+href="([^"]+)"/g)).toEqual([SITE + path]);
    expect(all(html, /<meta\s+property="og:url"\s+content="([^"]+)"/g)).toEqual([SITE + path]);
    expect(all(html, /<(h1)>/g)).toHaveLength(1);
    expect(html).not.toContain('noindex');
  });

  it('no two pages have the same title or description', () => {
    const html = [...pages.values()];
    for (const pattern of [/<title>([^<]+)/g, /name="description"\s+content="([^"]+)/g])
      expect(new Set(html.flatMap((h) => all(h, pattern))).size).toBe(pages.size);
  });

  it('the sitemap lists exactly these pages', () => {
    const listed = all(read('public/sitemap.xml'), /<loc>([^<]+)<\/loc>/g);
    expect(listed.sort()).toEqual([...pages.keys()].map((path) => SITE + path).sort());
    expect(read('public/robots.txt')).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  });

  it('every link and picture leads somewhere, and pictures have a size', () => {
    for (const [path, html] of pages) {
      if (path === '/') continue;
      for (const link of all(html, /<a[^>]*\shref="(\/[^"]*)"/g))
        expect(pages.has(link), `${path} links to ${link}`).toBe(true);
      for (const img of all(html, /(<img[^>]*>)/g)) {
        expect(existsSync(join(web, 'public', all(img, /src="([^"]+)"/g)[0]!)), img).toBe(true);
        expect(img).toMatch(/width="\d+"[\s\S]*height="\d+"[\s\S]*alt="/);
      }
    }
  });

  it('the home page links to every page, also without JavaScript', () => {
    const plain = /<noscript>([\s\S]*)<\/noscript>/.exec(pages.get('/')!)![1]!;
    for (const path of pages.keys()) if (path !== '/') expect(plain).toContain(`href="${path}"`);
  });

  it('the app information for search engines is valid JSON', () => {
    const data = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(pages.get('/')!)!;
    const { '@graph': graph } = JSON.parse(data[1]!) as { '@graph': { url: string }[] };
    expect(graph.map((g) => g.url)).toEqual([`${SITE}/`, `${SITE}/`]);
  });
});
