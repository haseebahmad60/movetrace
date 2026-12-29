import { useState } from 'react';
import { setPref, usePref, type PrefValue } from './prefs';
import { setTheme, themeChoice, type ThemeChoice } from './theme';
import '../board/board-colors.css';
import { loadable } from '../ui/loadable';
import { Choice, Row, Section, Switch } from './parts';

/** The board code is bigger than the rest of this page, so the page doesn't wait for it. */
const BoardPreview = loadable(
  () => import('./BoardPreview').then((m) => m.default),
  <div className="board-preview" />,
);

const THEMES: readonly (readonly [ThemeChoice, string])[] = [
  ['system', 'Same as my device'],
  ['light', 'Light'],
  ['dark', 'Dark'],
];
const BOARDS: readonly (readonly [PrefValue<'boardColors'>, string])[] = [
  ['wood', 'Wood'],
  ['brown', 'Brown'],
  ['green', 'Green'],
  ['gray', 'Gray'],
];

/** How the app and its boards look, beside a board that shows every choice at once (D-341). */
export function AppearanceSection() {
  const [theme, setThemeState] = useState<ThemeChoice>(themeChoice);
  const board = usePref('boardColors');
  const coordinates = usePref('coordinates');
  const moveDots = usePref('moveDots');
  return (
    <Section id="appearance" title="Appearance">
      <Row
        name="theme"
        title="Theme"
        control={
          <Choice
            name="theme"
            value={theme}
            options={THEMES}
            onChange={(t) => {
              setTheme(t);
              setThemeState(t);
            }}
          />
        }
      />
      <div className="with-board">
        <div>
          <Row
            name="board-colors"
            title="Board"
            help="Brown is like on Lichess, green like on Chess.com."
          >
            <div className="board-choice" role="group" aria-labelledby="board-colors-title">
              {BOARDS.map(([colors, label]) => (
                <button
                  key={colors}
                  type="button"
                  aria-pressed={colors === board}
                  onClick={() => setPref('boardColors', colors)}
                >
                  <span className="board-swatch" data-board={colors} />
                  {label}
                </button>
              ))}
            </div>
          </Row>
          <Row
            name="coordinates"
            field
            title="Letters and numbers"
            help="On the edge of the board, to read moves like Nf3."
            control={
              <Switch
                name="coordinates"
                on={coordinates === 'on'}
                onChange={(on) => setPref('coordinates', on ? 'on' : 'off')}
              />
            }
          />
          <Row
            name="move-dots"
            field
            title="Dots on possible moves"
            help="Where the piece you picked up can go."
            control={
              <Switch
                name="move-dots"
                on={moveDots === 'on'}
                onChange={(on) => setPref('moveDots', on ? 'on' : 'off')}
              />
            }
          />
          <Row
            name="draw-arrows"
            title="Draw arrows"
            help="Hold the right mouse button on a board and drag. A right-click alone circles a square. Shift makes it green, Ctrl red and Alt purple. A left-click clears everything. Without a right button, hold Shift and drag."
          />
        </div>
        <BoardPreview />
      </div>
    </Section>
  );
}
