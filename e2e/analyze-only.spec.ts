import { expect, test } from '@playwright/test';

/*
 * Only rapid games (D-641), on a phone: the choice stands beside the button that starts the
 * analysis, and every page that offers an analysis follows it.
 */
const games = ['rapid', 'blitz', 'rapid', 'bullet', 'blitz'].map((timeClass, n) => ({
  id: `chesscom:${400_000 + n}`,
  platform: 'chesscom',
  platformGameId: String(400_000 + n),
  account: 'tester',
  url: `https://www.chess.com/game/live/${400_000 + n}`,
  pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 *',
  playedAt: 1_700_000_000_000 + n * 86_400_000,
  timeClass,
  timeControl: '600',
  color: 'white',
  result: 'win',
  opponent: 'someone',
  playerRating: 1200,
  opponentRating: 1200,
  openingEco: null,
}));
const backup = {
  format: 'movetrace-backup',
  version: 3,
  exportedAt: 1,
  accounts: [],
  games,
  analyses: [],
  mistakes: [],
  attempts: [],
  reviews: [],
  settings: [],
};

test('the analysis takes only rapid games once that is chosen', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 760 });
  await page.goto('/#/settings');
  const main = page.getByRole('main');
  await main.getByLabel('Import a backup').setInputFiles({
    name: 'games.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await main.getByRole('button', { name: "Add what's new" }).click();
  await expect(main.getByTestId('backup')).toContainText('Imported.');
  await page.goto('/#/games');
  await expect(main.getByText('5 games are waiting for analysis.')).toBeVisible();
  const choice = main.getByLabel('Which games to analyze');
  await expect(choice).toBeInViewport({ ratio: 1 });
  await choice.selectOption('rapid');
  await expect(main.getByText('2 rapid games are waiting for analysis.')).toBeVisible();

  // The first page follows, also after a reload.
  await page.goto('/#/');
  await page.reload();
  await expect(main.getByTestId('next-step')).toContainText('2 rapid games are waiting');
  await expect(choice).toHaveValue('rapid');

  await page.goto('/#/games');
  await main.getByRole('button', { name: 'Analyze 2 rapid games' }).click();
  await expect(main.getByText('No rapid games are waiting for analysis.')).toBeVisible({
    timeout: 120_000,
  });
  await expect(main.getByTestId('games-line')).toContainText('2 of them analyzed');

  // A list of blitz games is a choice too, and the one for this press.
  await main.getByLabel('Time control').selectOption('blitz');
  await expect(main.getByRole('button', { name: 'Analyze 2 games' })).toBeVisible();
});
