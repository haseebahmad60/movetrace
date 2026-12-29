import { expect, test } from 'vitest';
import { drawBrush } from '../src/board/draw';

const none = { shiftKey: false, ctrlKey: false, altKey: false };

test('the keys pick the color of an arrow as on Chess.com', () => {
  expect(drawBrush(none)).toBe('yellow');
  expect(drawBrush({ ...none, shiftKey: true })).toBe('green');
  expect(drawBrush({ ...none, ctrlKey: true })).toBe('red');
  expect(drawBrush({ ...none, altKey: true })).toBe('blue');
});
