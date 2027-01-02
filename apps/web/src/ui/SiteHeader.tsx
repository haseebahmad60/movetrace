import { onePerPosition, countWaiting } from '@movetrace/core';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { db } from '../data/db';
import { useDeepScan } from '../engine/deep';
import { useRepeatCheck } from '../engine/repeat-run';
import { minutesLeft, useAnalysisRun } from '../engine/run';
import { useImportRun } from '../games/import-run';
import { isApp } from '../install/install';
import { useNewVersion } from '../install/new-version';
import { useBackCloses } from './back-closes';
import { reportError } from '../errors';
import { hrefFor, MAIN_PAGES, menuPage, MORE_PAGES, type PageId } from './nav';
import {
  chooseAccount,
  forgetScopeAccount,
  scopedMistakes,
  setScopeAccount,
  useScopeAccount,
} from '../data/scope';
import { useRestoring } from '../account/sync';
import { pref, usePref } from '../settings/prefs';
import { NavIcon } from './nav-icons';
import { ProgressChip } from '../progress/ProgressChip';
import { SyncChip } from '../account/SyncStatus';
import './site-header.css';

/**
 * Puzzles whose review is due, for the badge on Puzzles. Only for a player who wants repeats
 * between the new ones (D-652). It counts again after every puzzle, so it reads the mistakes
 * that were tried and not all of them (D-655): those stopped a phone at each solve.
 */
async function reviewsDue(now = Date.now()) {
  if (pref('repeats') === 'off') return 0;
  const saved = await db.reviews.toArray();
  const reviews = new Map(saved.map((x) => [x.puzzleId, x]));
  const mistakes = await scopedMistakes([...reviews.keys()]);
  const ids = onePerPosition(mistakes, reviews).map((m) => m.id);
  return countWaiting(ids, reviews, now).due;
}

/**
 * Which Chess.com account the stats, puzzles and reports are about (D-078). Shown only
 * once two or more accounts are imported.
 */
function AccountPicker({ account }: { account: string }) {
  const accounts = useLiveQuery(() => db.accounts.toArray(), []);
  const restoring = useRestoring();
  const names = accounts?.map((a) => a.username.toLowerCase());
  // A chosen account that is gone (or the only one left) would hide everything: drop it.
  const stale =
    names !== undefined && account !== '' && (names.length < 2 || !names.includes(account));
  // Two players' numbers in one make no sense, so without a choice one is picked (D-360).
  const count = names?.length ?? 0;
  useEffect(() => {
    if (stale) forgetScopeAccount();
    if (count > 1 && !restoring)
      chooseAccount().catch((err: unknown) => reportError(err, 'Choosing an account'));
  }, [stale, count, restoring]);
  if (!names || names.length < 2) return null;
  return (
    <label className="account-picker">
      <span className="sr-only">Showing the account</span>
      <select
        value={names.includes(account) ? account : ''}
        onChange={(e) => setScopeAccount(e.target.value)}
        data-testid="account-picker"
      >
        <option value="">all accounts</option>
        {names.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Says that the games on the page are a stranger's, and leads to your own (D-570). */
function DemoChip({ account, page }: { account: string; page: PageId }) {
  const accounts = useLiveQuery(() => db.accounts.toArray(), []);
  const shown = accounts?.filter((a) => !account || a.username === account);
  if (page === 'import' || !shown?.length || !shown.every((a) => a.sample)) return null;
  return (
    <a className="chip" href={hrefFor('import')} data-testid="demo-chip">
      <span className="demo-word">Sample games.</span> Import yours
    </a>
  );
}

/**
 * On a new device: the way to the puzzles of your account (D-630). Not for a player who has
 * something here already. An account is optional, and Settings has the login too.
 */
function LoginChip({ page }: { page: PageId }) {
  const nothingHere = useLiveQuery(async () => {
    const signedIn = (await db.settings.get('syncSignedIn'))?.value === true;
    return !signedIn && !(await db.accounts.count());
  }, []);
  if (!nothingHere || page === 'settings') return null;
  return (
    <a className="chip" href={hrefFor('settings', { section: 'account' })} data-testid="login-chip">
      Log in
    </a>
  );
}

/** A tap on the page you are on goes to its top, as in most apps. */
function toTop() {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
}

/**
 * Four pages and "More" (D-572). They stay where they are when you move around. On a phone
 * they are a bar at the bottom (D-472).
 */
function SiteNav({ page, due }: { page: PageId; due: number }) {
  const at = menuPage(page);
  return (
    <nav id="site-nav" className="site-nav" aria-label="Pages">
      <ul className="nav-main">
        {MAIN_PAGES.map((p) => (
          <li key={p.id}>
            <a
              href={hrefFor(p.id)}
              className={p.id === at ? 'nav-item here' : 'nav-item'}
              aria-current={p.id === at ? 'page' : undefined}
              onClick={p.id === page ? toTop : undefined}
            >
              <NavIcon name={p.label} />
              <span className="nav-label">{p.label}</span>
              {p.id === 'puzzles' && due > 0 && (
                <span className="count">
                  {due}
                  <span className="sr-only"> reviews due</span>
                </span>
              )}
            </a>
          </li>
        ))}
        <MoreMenu at={at} />
      </ul>
    </nav>
  );
}

/** The other pages. Escape, Back, a click elsewhere and leaving it with Tab close it. */
function MoreMenu({ at }: { at: PageId }) {
  const [open, setOpen] = useState(false);
  useBackCloses(open, () => setOpen(false));
  const box = useRef<HTMLLIElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const here = MORE_PAGES.some((p) => p.id === at);
  return (
    <li
      ref={box}
      className="nav-more"
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        className={here ? 'nav-item here' : 'nav-item'}
        aria-expanded={open}
        aria-controls="more-pages"
        onClick={() => setOpen(!open)}
      >
        <NavIcon name="More" />
        <span className="nav-label">More</span>
      </button>
      <ul id="more-pages" className="more-pages" hidden={!open}>
        {MORE_PAGES.map((p) => (
          <li key={p.id}>
            <a
              href={hrefFor(p.id)}
              aria-current={p.id === at ? 'page' : undefined}
              onClick={() => setOpen(false)}
            >
              <strong>{p.label}</strong>
              <span>{p.about}</span>
            </a>
          </li>
        ))}
        {!isApp() && (
          <li>
            <a href={hrefFor('settings', { section: 'app' })} onClick={() => setOpen(false)}>
              <strong>Install the app</strong>
              <span>With its own icon, on a computer or phone</span>
            </a>
          </li>
        )}
      </ul>
    </li>
  );
}

/** A check of fewer positions is over before anyone has read about it. */
const LONG_CHECK = 100;

/** The felt at the top of every page: where you are, today's goal, and what is running. */
export function SiteHeader({ page, gameId }: { page: PageId; gameId: string | null }) {
  const run = useAnalysisRun();
  const deep = useDeepScan();
  const repeats = useRepeatCheck();
  const account = useScopeAccount();
  const paused = useRestoring();
  const mixed = usePref('repeats');
  const due = useLiveQuery(() => (paused ? 0 : reviewsDue()), [account, paused, mixed]) ?? 0;
  const importing = useImportRun().running;
  const newVersion = useNewVersion();
  // A reload would stop these, so the offer waits until they are done.
  const working = run.running || deep?.status === 'running' || importing;
  const left = run.progress ? minutesLeft(run.progress) : null;
  return (
    <header className="header">
      <a className="logo" href={hrefFor('overview')} aria-label="Movetrace, home">
        <img src="/logo.svg" alt="" width={28} height={28} className="logo-mark" />
        <span className="logo-word">Movetrace</span>
      </a>
      <SiteNav page={page} due={due} />
      <div className="header-chips">
        {run.running && run.progress && (
          <a className="chip chip-busy" href={hrefFor('games')} data-testid="analysis-chip">
            Analyzing {run.progress.done}/{run.progress.total}
            {left !== null && <span className="chip-more">, {left} min left</span>}
          </a>
        )}
        {/* On its own review page the card says the same. */}
        {deep && !(page === 'review' && gameId === deep.game.id) && (
          <a
            className="chip chip-busy"
            href={hrefFor('review', { game: deep.game.id })}
            data-testid="deep-chip"
          >
            {deep.status === 'running'
              ? `Deep scan ${Math.floor((100 * deep.done) / (deep.total || 1))}%`
              : deep.status === 'done'
                ? 'Deep scan ready'
                : 'Deep scan stopped'}
          </a>
        )}
        {repeats.status === 'running' && repeats.total >= LONG_CHECK && (
          <a className="chip chip-busy" href={hrefFor('dejavu')} data-testid="repeat-chip">
            Deja vu check {Math.floor((100 * repeats.done) / repeats.total)}%
          </a>
        )}
        {newVersion && !working && (
          <button
            type="button"
            className="chip chip-new"
            onClick={() => window.location.reload()}
            data-testid="new-version"
          >
            Update ready
          </button>
        )}
        <DemoChip account={account} page={page} />
        <LoginChip page={page} />
        <ProgressChip />
        <SyncChip />
        <AccountPicker account={account} />
      </div>
    </header>
  );
}
