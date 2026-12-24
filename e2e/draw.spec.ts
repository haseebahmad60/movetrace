import { expect, test, type Page } from '@playwright/test';
import { draw, squareAt } from './draw';

/*
 * Arrows drawn with the right mouse button (D-420), on the two boards that need no analyzed games.
 * layout.spec.ts draws on the others.
 */

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const lines = (page: Page) => page.getByRole('main').locator('.cg-shapes line');
const circles = (page: Page) => page.getByRole('main').locator('.cg-shapes circle');
const YELLOW = '#e68f00';

test('arrows and circles are drawn, colored, taken back and cleared', async ({ page }) => {
  await page.goto('/#/settings?section=appearance');
  await expect(page.getByRole('main').locator('cg-board piece').first()).toBeVisible();
  await page.getByRole('main').locator('cg-board').scrollIntoViewIfNeeded();

  await draw(page, 'd1', 'd7');
  await expect(lines(page)).toHaveCount(1);
  await expect(lines(page)).toHaveAttribute('stroke', YELLOW);
  await draw(page, 'a2', 'a4', 'Shift');
  await draw(page, 'b2', 'b4', 'Control');
  await draw(page, 'c2', 'c4', 'Alt');
  // Not a line any piece moves on: it still ends where the button was released.
  await draw(page, 'a1', 'h5');
  await expect(page.getByRole('main').locator('.cg-shapes [cgHash*="a1,h5"]')).toHaveCount(1);
  await draw(page, 'e4', 'e4');
  await expect(lines(page)).toHaveCount(5);
  await expect(circles(page)).toHaveCount(1);
  const colors = await lines(page).evaluateAll((all) => all.map((l) => l.getAttribute('stroke')));
  expect(colors.sort()).toEqual([YELLOW, YELLOW, '#15781B', '#882020', '#68217a'].sort());

  // The same arrow again takes it back.
  await draw(page, 'd1', 'd7');
  await expect(lines(page)).toHaveCount(4);
  // A left-click clears the rest, also on a piece, and that click still picks it up.
  await page.mouse.click(...(await squareAt(page, 'b3')));
  await expect(lines(page)).toHaveCount(0);
  await expect(circles(page)).toHaveCount(0);
  await expect(page.getByRole('main').locator('square.selected')).toHaveCount(1);

  // Without a right button: Shift and the left one. It draws and moves no piece.
  await page.keyboard.down('Shift');
  await page.mouse.move(...(await squareAt(page, 'b3')));
  await page.mouse.down();
  await page.mouse.move(...(await squareAt(page, 'b8')), { steps: 4 });
  await page.waitForTimeout(100);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(lines(page)).toHaveCount(1);
  await expect(lines(page)).toHaveAttribute('stroke', '#15781B');
  await expect(page.getByTestId('board-preview')).toContainText('White mates in two.');
});

test('drawings stay until the position changes', async ({ page }) => {
  await page.goto(`/#/analysis?fen=${encodeURIComponent(START)}`);
  const main = page.getByRole('main');
  await expect(main.locator('cg-board piece').first()).toBeVisible();
  await draw(page, 'e4', 'e4');
  await expect(circles(page)).toHaveCount(1);
  // Flipping turns the board around, not the position.
  await main.getByRole('button', { name: /^Flip/ }).click();
  await expect(main.locator('.orientation-black')).toBeVisible();
  // The board redraws a frame later, and a circle that is about to go still counts until then.
  await page.waitForTimeout(300);
  await expect(circles(page)).toHaveCount(1);
  await main.getByLabel('Type a move').fill('e4');
  await main.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(circles(page)).toHaveCount(0);
});

test("the browser's menu stays closed when an arrow ends beside the board", async ({ page }) => {
  await page.goto('/#/analysis');
  await expect(page.getByRole('main').locator('cg-board piece').first()).toBeVisible();
  // Windows asks for the menu when the button is released, Linux when it is pressed. The tests
  // run on Linux, so this one plays the events of Windows.
  const stopped = await page.evaluate(() => {
    const button = { button: 2, bubbles: true };
    document.querySelector('main cg-board')!.dispatchEvent(new MouseEvent('mousedown', button));
    document.body.dispatchEvent(new MouseEvent('mouseup', button));
    const menu = () => {
      const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      document.body.dispatchEvent(e);
      return e.defaultPrevented;
    };
    return [menu(), menu()];
  });
  // The first one belongs to the arrow. The next right-click on the page opens the menu again.
  expect(stopped).toEqual([true, false]);
});
