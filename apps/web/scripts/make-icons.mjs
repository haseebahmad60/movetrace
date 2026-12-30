// Draws the app's icons as PNG from public/logo.svg (D-600, learn note 120). Phones want PNG
// files in fixed sizes. Run it again only when the logo changes, and commit what it writes:
//   node apps/web/scripts/make-icons.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dirname, '../public');
const logo = readFileSync(join(dir, 'logo.svg'), 'utf8');
// iPhone and Android cut out their own shape. So here the green goes to every edge, or the
// logo's round corners would show as white or black ones.
const full = logo.replace('rx="14"', '').replace(/<path d="M32 0 H50[^>]*>/, squares(0, 64));
// Android may cut a circle of 80% out of a "maskable" icon. The knight has to fit in it.
const maskable = full
  .replace('viewBox="0 0 64 64"', 'viewBox="-10 -10 84 84"')
  .replace('<rect width="64" height="64"', '<rect x="-10" y="-10" width="84" height="84"')
  .replace(squares(0, 64), squares(-10, 74));

// Android draws the small picture of a message in one color, and uses only its shape (D-615). So
// it is the knight alone, with its eye as a hole.
const knight = /<path d="([^"]+)" fill="#f4e3b5"/.exec(logo)[1];
const eye = 'M43.7 22.5 a1.8 1.8 0 1 0 3.6 0 a1.8 1.8 0 1 0 -3.6 0 Z';
const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="16.75 8.25 48 48">
  <path d="${knight} ${eye}" fill="#fff" fill-rule="evenodd"/></svg>`;

/** The two lighter squares, from edge to edge. */
function squares(from, to) {
  return `<path d="M32 ${from} H${to} V32 H32 Z M${from} 32 H32 V${to} H${from} Z" fill="#3a7a5b"/>`;
}

const icons = [
  ['icon-192.png', logo, 192],
  ['icon-512.png', logo, 512],
  ['maskable-512.png', maskable, 512],
  ['apple-touch-icon.png', full, 180],
  ['badge-96.png', badge, 96],
];

const browser = await chromium.launch(
  process.env.CHROME ? { executablePath: process.env.CHROME } : {},
);
for (const [name, svg, size] of icons) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw}</style>${svg}`);
  await page.screenshot({ path: join(dir, 'icons', name), omitBackground: true });
  await page.close();
}
await browser.close();
