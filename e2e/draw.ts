import { expect, type Page } from '@playwright/test';

/** The middle of a square, on a board with White at the bottom. */
export async function squareAt(page: Page, square: string) {
  const box = (await page.getByRole('main').locator('cg-board').boundingBox())!;
  return [
    box.x + ((square.charCodeAt(0) - 97 + 0.5) * box.width) / 8,
    box.y + ((8 - Number(square[1]) + 0.5) * box.height) / 8,
  ] as const;
}

/** Holds the right button from one square to another. The same square twice is a circle. */
export async function draw(
  page: Page,
  from: string,
  to: string,
  key?: 'Shift' | 'Control' | 'Alt',
) {
  await page.mouse.move(...(await squareAt(page, from)));
  if (key) await page.keyboard.down(key);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(...(await squareAt(page, to)), { steps: 4 });
  // chessground follows the mouse once per frame.
  await page.waitForTimeout(100);
  await page.mouse.up({ button: 'right' });
  if (key) await page.keyboard.up(key);
}

/** Draws a purple circle, a color the app never uses itself, and clears it with a left-click. */
export async function expectDrawing(page: Page) {
  const circle = page.getByRole('main').locator('.cg-shapes circle[stroke="#68217a"]');
  await draw(page, 'e4', 'e4', 'Alt');
  await expect(circle).toHaveCount(1);
  await page.mouse.click(...(await squareAt(page, 'e4')));
  await expect(circle).toHaveCount(0);
}
