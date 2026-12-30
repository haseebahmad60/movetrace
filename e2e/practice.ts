import { expect, type Page } from '@playwright/test';

// A Lichess puzzle on the practice page (D-300).

export const main = (page: Page) => page.getByRole('main');
export const board = (page: Page) => main(page).getByTestId('practice');

export async function play(page: Page, uci: string) {
  const input = main(page).getByPlaceholder('e4 or Nf3');
  await input.fill(uci);
  await input.press('Enter');
}

/** Plays the answers until the puzzle is over. */
export async function solve(page: Page) {
  const step = async () => {
    const at = await board(page).getAttribute('data-status');
    return at === 'solved' ? at : at === 'solving' && (await board(page).getAttribute('data-fen'));
  };
  let last: unknown = false;
  for (;;) {
    await expect.poll(async () => ![false, last].includes(await step())).toBe(true);
    last = await step();
    if (last === 'solved') return;
    await play(page, (await board(page).getAttribute('data-best'))!);
  }
}
