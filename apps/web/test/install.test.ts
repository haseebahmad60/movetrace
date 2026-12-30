import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SHARED } from '../src/games/shared';
import { isOld } from '../src/install/new-version';
import { installSteps, startsEmpty } from '../src/install/steps';
import { PAGE_IDS, parseHash } from '../src/ui/nav';

const pub = join(import.meta.dirname, '../public');

describe('the manifest (D-600)', () => {
  const manifest = JSON.parse(readFileSync(join(pub, 'manifest.webmanifest'), 'utf8')) as {
    icons: { src: string; sizes: string; purpose?: string }[];
    screenshots: { src: string; sizes: string; form_factor: string }[];
    shortcuts: { url: string }[];
    [key: string]: unknown;
  };

  /** The real size of a PNG, or of a JPEG from its "start of frame" part. */
  function size(path: string): string {
    const b = readFileSync(join(pub, path));
    if (path.endsWith('.png')) return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
    let at = 2;
    while (b[at + 1]! < 0xc0 || b[at + 1]! > 0xc2) at += 2 + b.readUInt16BE(at + 2);
    return `${b.readUInt16BE(at + 7)}x${b.readUInt16BE(at + 5)}`;
  }

  it('has what Chrome asks for before it offers to install', () => {
    expect(manifest).toMatchObject({ id: '/', start_url: '/', scope: '/', display: 'standalone' });
    const plain = manifest.icons.filter((i) => !i.purpose).map((i) => i.sizes);
    expect(plain).toEqual(['192x192', '512x512']);
    expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
    expect(new Set(manifest.screenshots.map((s) => s.form_factor))).toEqual(
      new Set(['wide', 'narrow']),
    );
  });

  it('gives every picture its true size', () => {
    for (const { src, sizes } of [...manifest.icons, ...manifest.screenshots])
      expect(size(src), src).toBe(sizes);
    expect(size('/icons/apple-touch-icon.png')).toBe('180x180');
  });

  it('takes what a phone shares, under the names the app reads (D-613)', () => {
    expect(manifest.share_target).toEqual({
      action: '/',
      method: 'GET',
      enctype: 'application/x-www-form-urlencoded',
      params: { title: SHARED[0], text: SHARED[1], url: SHARED[2] },
    });
  });

  it('has shortcuts to pages that exist', () => {
    for (const { url } of manifest.shortcuts) {
      const id = url.replace('/#/', '');
      expect(PAGE_IDS).toContain(id);
      expect(parseHash(`#/${id}`).page).toBe(id);
    }
  });
});

describe('how to install, per browser (D-601)', () => {
  const chrome = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0';
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
  const safari = `${mac} AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15`;
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15';
  const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';

  it.each([
    ['Safari on an iPhone', `${iphone} Version/26.0 Mobile/15E148 Safari/604.1`, 5, /Share/, true],
    ['Chrome on an iPhone', `${iphone} CriOS/156.0 Mobile/15E148 Safari/604.1`, 5, /Share/, true],
    ['Safari on an iPad', safari, 5, /Share/, true],
    ['Safari on a Mac', safari, 0, /Add to Dock/, true],
    ['Chrome on a Mac', `${mac} ${chrome} Safari/537.36`, 0, /Install page as app/, false],
    ['Chrome on Windows', `${windows} ${chrome} Safari/537.36`, 0, /Install page as app/, false],
    ['Edge on Windows', `${windows} ${chrome} Safari/537.36 Edg/156.0`, 10, /as an app/, false],
    ['Firefox on Windows', `${windows} Gecko/20100101 Firefox/146.0`, 0, /taskbar/, false],
    [
      'Firefox on Linux',
      'Mozilla/5.0 (X11; Linux x86_64) Firefox/146.0',
      0,
      /only.*Windows/,
      false,
    ],
    [
      'Chrome on Android',
      `Mozilla/5.0 (Linux; Android 10; K) ${chrome} Mobile Safari/537.36`,
      5,
      /Install app/,
      false,
    ],
  ])('%s', (_, userAgent, maxTouchPoints, steps, empty) => {
    expect(installSteps({ userAgent, maxTouchPoints })).toMatch(steps);
    expect(startsEmpty({ userAgent, maxTouchPoints })).toBe(empty);
  });
});

describe('a new version while the app is open (D-602)', () => {
  const worker = 'const FILES = ["/","/assets/index-new.js","/assets/vendor-1.js"];\n';

  it('sees that its own file is not in the newest version', () => {
    expect(isOld(worker, ['/assets/index-old.js'])).toBe(true);
    expect(isOld(worker, ['/assets/index-new.js'])).toBe(false);
  });

  it('learns nothing from an answer that is not our file list', () => {
    expect(isOld('<html>Log in to the hotel Wi-Fi</html>', ['/assets/index-old.js'])).toBeNull();
  });
});
