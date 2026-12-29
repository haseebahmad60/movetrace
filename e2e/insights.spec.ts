import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/*
 * The Insights and Tutor views on the Progress page (D-150, D-151): questions, filters,
 * "Look closer", and the comparison with opponents and with Lichess averages. The moves are
 * the sample games'; the engine scores are made up, so that the player slips late in the game.
 */
const { games: sample } = JSON.parse(
  readFileSync(
    new URL('../packages/core/test/fixtures/chesscom-month.json', import.meta.url),
    'utf8',
  ),
) as { games: { pgn: string }[] };

const plies = (pgn: string) =>
  pgn
    .replace(/^\[.*\]$/gm, '')
    .replace(/\{[^}]*\}/g, '')
    .split(/\s+/)
    .filter((t) => t && !/^(\d+\.+|1-0|0-1|1\/2-1\/2|\*)$/.test(t)).length;

const made = Array.from({ length: 48 }, (_, i) => {
  const pgn = sample[i % sample.length]!.pgn;
  const color = i % 2 ? 'white' : 'black';
  const id = `chesscom:${300_000 + i}`;
  // My score: small steps around 0, and from move 25 on a slip of 180 now and then.
  let mine = 0;
  const cps = [0];
  for (let ply = 0; ply < plies(pgn); ply++) {
    const myMove = (ply % 2 === 0) === (color === 'white');
    if (myMove && ply > 50 && ply % 14 === (color === 'white' ? 0 : 1)) mine -= 180 + (i % 5) * 20;
    else mine += myMove ? -((ply + i) % 9) : mine < 0 ? 25 : -((ply + i) % 7);
    cps.push(color === 'white' ? mine : -mine);
  }
  return {
    game: {
      id,
      platform: 'chesscom',
      platformGameId: String(300_000 + i),
      account: 'tester',
      url: 'https://www.chess.com/game/live/1',
      pgn,
      playedAt: 1_790_000_000_000 + i * 7 * 3_600_000,
      timeClass: 'rapid',
      timeControl: '600',
      color,
      result: (['win', 'loss', 'win', 'draw', 'loss'] as const)[i % 5],
      opponent: `opponent${i}`,
      playerRating: 1250 + (i % 20),
      opponentRating: 1220 + ((i * 7) % 90),
      openingEco: null,
    },
    analysis: {
      gameId: id,
      depth: 14,
      positions: cps.map((cp) => ({ eval: { cp }, bestUci: 'a1a1' })),
      analyzedAt: 1,
      ms: 1,
    },
  };
});
const backup = {
  format: 'movetrace-backup',
  version: 2,
  exportedAt: 1,
  accounts: [],
  games: made.map((g) => g.game),
  analyses: made.map((g) => g.analysis),
  mistakes: [],
  attempts: [],
  reviews: [],
  settings: [],
};

test('insights answer questions with filters, and the tutor compares levels', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/#/settings');
  const main = page.getByRole('main');
  await main.getByLabel('Import a backup').setInputFiles({
    name: 'insights.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await main.getByRole('button', { name: "Add what's new" }).click();
  await expect(main.getByTestId('backup')).toContainText('Imported.');

  // The old address of the view still opens it.
  await page.goto('/#/progress?view=explore');
  const box = main.getByTestId('explorer-insights');
  await box.getByRole('button', { name: 'Do I relax when I am winning?' }).click();
  await expect(
    box.getByRole('heading', { name: 'Errors per 100 moves by how you stood' }),
  ).toBeVisible();

  // A question with a filter in it, then the filter goes and the split stays.
  await box.getByRole('button', { name: 'Which openings score best as White?' }).click();
  const chips = box.getByTestId('insight-filters');
  await expect(chips).toContainText('White or Black: White');
  await expect(box.getByText(/\d+ won, \d+ drawn, \d+ lost/).first()).toBeVisible();
  await chips.getByRole('button', { name: /Remove filter/ }).click();
  await expect(chips).toHaveCount(0);

  // Look closer keeps the group as a filter; Back returns to the wider view.
  await box.getByRole('button', { name: 'Which phase do I play worst?' }).click();
  await box.getByRole('button', { name: 'Look closer at Endgame' }).click();
  await expect(chips).toContainText('Game phase: Endgame');
  await page.goBack();
  await expect(chips).toHaveCount(0);

  // The filter panel.
  await box.getByRole('button', { name: 'Filters' }).click();
  await box.locator('.insight-filters').getByLabel('Opponent strength').selectOption('similar');
  await expect(chips).toContainText('About your rating');

  await main.getByRole('link', { name: 'Tutor' }).click();
  const tutor = main.getByTestId('peers');
  await expect(tutor.getByTestId('tutor-weak')).toBeVisible();
  await expect(tutor.getByTestId('peer-endgame')).toContainText(
    /Behind by [\d.]+ points of opponents/,
  );
  await expect(tutor.getByTestId('peer-endgame')).toContainText('Practice endgame mistakes');
  await expect(tutor.getByTestId('level-note')).toContainText('approximate');
  const before = await tutor.getByTestId('peer-accuracy').innerText();
  await tutor.getByLabel(/Compare with Lichess players/).selectOption({ index: 0 });
  await expect(tutor.getByTestId('peer-accuracy')).not.toHaveText(before);

  await page.setViewportSize({ width: 390, height: 844 });
  const sideways = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await sideways()).toBe(0);
  await main.getByRole('link', { name: 'Insights' }).click();
  await expect(box).toBeVisible();
  // On a phone the questions are one list to pick from.
  await box.getByLabel('Question', { exact: true }).selectOption('Do I relax when I am winning?');
  await expect(
    box.getByRole('heading', { name: 'Errors per 100 moves by how you stood' }),
  ).toBeVisible();
  expect(await sideways()).toBe(0);
  expect(errors).toEqual([]);
});
