import { onePerPosition, countWaiting } from '@movetrace/core';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { db } from '../db';
import { useDeepScan } from '../engine/deep';
import { useRepeatCheck } from '../engine/repeat-run';
import { minutesLeft, useAnalysisRun } from '../engine/run';
import { reportError } from '../errors';
import { groupOf, GROUPS, hrefFor, menuPage, type PageId } from '../nav';
import {
  chooseAccount,
  forgetScopeAccount,
  scopedMistakes,
  setScopeAccount,
  useScopeAccount,
} from '../scope';
import { useRestoring } from '../sync';
import { NavIcon } from './nav-icons';
import { ProgressChip } from './ProgressChip';
import { SyncChip } from './SyncStatus';
import './site-header.css';

/** Puzzles whose review is due, for the badge on Training. New ones wait without a hurry. */
async function reviewsDue(now = Date.now()) {
  const [mistakes, saved] = await Promise.all([scopedMistakes(), db.reviews.toArray()]);
  const reviews = new Map(saved.map((x) => [x.puzzleId, x]));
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

/** A tap on the page you are on goes to its top, as in most apps. */
function toTop() {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
}

/**
 * The five groups, and the pages of the group you are in (D-279). All links stay where they
 * are when you move around. On a phone the groups are a bar at the bottom (D-472).
 */
function SiteNav({ page, due }: { page: PageId; due: number }) {
  const here = groupOf(page);
  const at = menuPage(page);
  return (
    <nav id="site-nav" className="site-nav" aria-label="Pages">
      <ul className="nav-groups">
        {GROUPS.map((g) => {
          const first = g.pages[0]!;
          const single = g.pages.length === 1;
          return (
            <li key={g.label}>
              <a
                href={hrefFor(first.id)}
                className={g === here ? 'nav-item here' : 'nav-item'}
                aria-current={g !== here ? undefined : single ? 'page' : 'true'}
                onClick={first.id === page ? toTop : undefined}
              >
                <NavIcon name={g.label} />
                <span className="nav-label">{g.label}</span>
                {g.label === 'Training' && due > 0 && (
                  <span className="count">
                    {due}
                    <span className="sr-only"> reviews due</span>
                  </span>
                )}
              </a>
            </li>
          );
        })}
      </ul>
      {here.pages.length > 1 && (
        <ul className="nav-pages">
          {here.pages.map((p) => (
            <li key={p.id}>
              <a
                href={hrefFor(p.id)}
                className={p.id === at ? 'nav-item here' : 'nav-item'}
                aria-current={p.id === at ? 'page' : undefined}
                onClick={p.id === page ? toTop : undefined}
              >
                {p.label}
              </a>
            </li>
          ))}
        </ul>
      )}
    </nav>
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
  const due = useLiveQuery(() => (paused ? 0 : reviewsDue()), [account, paused]) ?? 0;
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
        <ProgressChip />
        <SyncChip />
        <AccountPicker account={account} />
      </div>
    </header>
  );
}
