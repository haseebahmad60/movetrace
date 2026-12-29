import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isChosen, pref, setPref } from '../src/settings/prefs';

describe('choices of this browser (D-341)', () => {
  let saved: Map<string, string>;
  let full = false;
  beforeEach(() => {
    saved = new Map();
    full = false;
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (full) throw new Error('QuotaExceededError');
        saved.set(key, value);
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('starts with the first value', () => {
    expect(pref('boardColors')).toBe('wood');
    expect(pref('onOpen')).toBe('nothing');
  });

  it('remembers a choice', () => {
    setPref('boardColors', 'green');
    expect(pref('boardColors')).toBe('green');
    expect(saved.get('movetrace:board')).toBe('green');
  });

  it('keeps what players chose before there was a settings row for it', () => {
    saved.set('movetrace:auto-next', 'off');
    saved.set('movetrace-live-engine', 'off');
    expect(pref('autoNext')).toBe('off');
    expect(pref('liveEngine')).toBe('off');
  });

  it('ignores a value this version does not know', () => {
    saved.set('movetrace:board', 'blue');
    expect(pref('boardColors')).toBe('wood');
  });

  it('knows whether the player ever chose, also when they keep the first value (D-527)', () => {
    expect(isChosen('onOpen')).toBe(false);
    setPref('onOpen', 'nothing');
    expect(isChosen('onOpen')).toBe(true);
    expect(isChosen('boardColors')).toBe(false);
  });

  it('works until the tab closes when nothing can be saved', () => {
    full = true;
    setPref('coordinates', 'off');
    expect(pref('coordinates')).toBe('off');
    expect(isChosen('coordinates')).toBe(true);
    full = false;
    setPref('coordinates', 'on');
    expect(pref('coordinates')).toBe('on');
  });

  it('works without any storage', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(pref('moveDots')).toBe('on');
  });
});
