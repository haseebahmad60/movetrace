import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, type FormEvent } from 'react';
import { DAILY_GOALS } from '@movetrace/core';
import { api, currentUser, type User } from '../api';
import { db } from '../db';
import { defaultPoolSize } from '../engine/analyze';
import { engineCores, setEngineCores } from '../engine/run';
import { BUY_ME_A_COFFEE_URL } from '../links';
import { go } from '../nav';
import { dailyGoal, setDailyGoal } from '../progress';
import { BackupCard, DataLocation } from '../components/Backup';
import { SyncDetails } from '../components/SyncStatus';
import { setTheme, themeChoice, type ThemeChoice } from '../theme';
import { pullState, setSignedIn, syncNow } from '../sync';

const GOOGLE_ERRORS: Record<string, string> = {
  google: "Google sign-in didn't work. Try again, or use your email and password.",
  'google-state': 'Google sign-in took too long or was started from another tab. Try again.',
};

/**
 * Everything the user can change, on one page: account and sign-in, password, training,
 * analysis, and their data. Sections are in the order people look for them.
 */
export function SettingsPage({ params }: { params: URLSearchParams }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [googleOn, setGoogleOn] = useState(false);
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [theme, setThemeState] = useState<ThemeChoice>(themeChoice);
  const goal = useLiveQuery(() => dailyGoal(), []);
  const cores = useLiveQuery(() => engineCores(), []);
  const maxCores = Math.max(1, navigator.hardwareConcurrency || 2);
  const signedInWith = params.get('signed_in');
  const error = params.get('error');

  useEffect(() => {
    currentUser()
      .then((u) => {
        setUser(u);
        // Keep auto-sync in step with the server: a session can expire or be logged out elsewhere.
        void setSignedIn(u !== null);
      })
      .catch(() => setUser(null));
    api<{ google: boolean }>('GET', '/auth/options')
      .then((o) => setGoogleOn(o.google))
      .catch(() => setGoogleOn(false));
  }, []);

  // Back from Google: bring this browser and the account in step, like a password login.
  useEffect(() => {
    if (signedInWith !== 'google') return;
    void run(async () => {
      await setSignedIn(true);
      const pulled = await pullState();
      const pushed = await syncNow();
      go('settings');
      return `Signed in with Google. Restored ${pulled.mistakes} mistakes and ${pulled.reviews} reviews, sent ${pushed.games} games.`;
    });
  }, [signedInWith]);

  async function run(task: () => Promise<string>) {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await task());
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function onLogin(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await api('POST', `/auth/${mode}`, { email, password });
      setUser(await currentUser());
      setPassword('');
      await setSignedIn(true);
      const pulled = await pullState();
      const pushed = await syncNow();
      return `Logged in. Restored ${pulled.mistakes} mistakes and ${pulled.reviews} reviews, sent ${pushed.games} games.`;
    });
  }

  function onChangePassword(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await api('POST', '/auth/password', { current: current || undefined, next });
      setCurrent('');
      setNext('');
      setUser(await currentUser());
      return 'Password saved.';
    });
  }

  return (
    <section className="settings">
      <h1>Settings</h1>

      <div className="setting">
        <h2>Account</h2>
        <div>
          {user === undefined ? (
            <p className="muted">Checking login...</p>
          ) : user ? (
            <div className="card">
              <p>
                Logged in as <strong>{user.email}</strong>
                {user.google && <span className="muted"> · Google linked</span>}.
              </p>
              <p className="muted">
                Your mistakes and puzzle progress are saved to your account, so they follow you to
                other devices. Games and engine analysis stay in this browser (see Your data below).
                Changes sync by themselves a few seconds after you make them.
              </p>
              <SyncDetails />
              <div className="row">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const r = await syncNow();
                      return `Synced ${r.games} games and ${r.progress} puzzle results.${r.skipped ? ` ${r.skipped} waiting for their games.` : ''}`;
                    })
                  }
                >
                  Sync now
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await api('POST', '/auth/logout');
                      await setSignedIn(false);
                      setUser(null);
                      return 'Logged out.';
                    })
                  }
                >
                  Log out
                </button>
              </div>
            </div>
          ) : (
            <div className="card">
              <p className="muted">
                An account is optional. It keeps your progress safe if you clear this browser, and
                syncs it between devices.
              </p>
              {googleOn && (
                <>
                  <a className="button google" href="/api/auth/google/start">
                    Continue with Google
                  </a>
                  <p className="divider muted small">or with email</p>
                </>
              )}
              <form className="form" onSubmit={onLogin}>
                <label>
                  Email
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    required
                  />
                </label>
                <label>
                  Password (at least 10 characters)
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    minLength={mode === 'signup' ? 10 : undefined}
                    required
                  />
                </label>
                <div className="row">
                  <button type="submit" disabled={busy}>
                    {mode === 'login' ? 'Log in' : 'Create account'}
                  </button>
                  <button
                    type="button"
                    className="nav-link"
                    onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}
                  >
                    {mode === 'login' ? 'New here? Create an account' : 'Have an account? Log in'}
                  </button>
                </div>
              </form>
            </div>
          )}
          {error && GOOGLE_ERRORS[error] && <p className="error">{GOOGLE_ERRORS[error]}</p>}
          {message && <p role="status">{message}</p>}
        </div>
      </div>

      {user && (
        <div className="setting">
          <h2>Password</h2>
          <form className="form" onSubmit={onChangePassword}>
            {user.hasPassword ? (
              <label>
                Current password
                <input
                  type="password"
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </label>
            ) : (
              <p className="muted">
                You sign in with Google. Set a password if you also want to log in with your email.
              </p>
            )}
            <label>
              New password (at least 10 characters)
              <input
                type="password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
                autoComplete="new-password"
                minLength={10}
                required
              />
            </label>
            <div>
              <button type="submit" disabled={busy}>
                {user.hasPassword ? 'Change password' : 'Set password'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="setting">
        <h2>Training</h2>
        <label className="form">
          Puzzles to solve each day
          <select
            value={goal ?? ''}
            onChange={(e) => void setDailyGoal(Number(e.target.value))}
            data-testid="daily-goal"
          >
            {DAILY_GOALS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          <span className="muted">Your streak counts the days in a row you meet this goal.</span>
        </label>
      </div>

      <div className="setting">
        <h2>Analysis</h2>
        <label className="form">
          Stockfish engines to run at once
          <select
            value={cores ?? ''}
            onChange={(e) => void setEngineCores(Number(e.target.value))}
            data-testid="engine-cores"
          >
            {Array.from({ length: maxCores }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
                {n === defaultPoolSize() ? ' (recommended)' : ''}
              </option>
            ))}
          </select>
          <span className="muted">
            Your computer has {maxCores} cores. More engines finish sooner but make the computer
            busier. Takes effect from the next analysis.
          </span>
        </label>
      </div>

      <div className="setting">
        <h2>Appearance</h2>
        <label className="form">
          Theme
          <select
            value={theme}
            onChange={(e) => {
              const t = e.target.value as ThemeChoice;
              setTheme(t);
              setThemeState(t);
            }}
            data-testid="theme"
          >
            <option value="system">Same as my device</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
          <span className="muted">Saved in this browser only.</span>
        </label>
      </div>

      <div className="setting">
        <h2>Your data</h2>
        <div>
          <DataLocation signedIn={!!user} />
          <BackupCard />
          <div className="card">
            <p>
              Your Chess.com usernames are on the <a href="#/import">Import page</a>, where you can
              add another account or fetch new games.
            </p>
            <div className="row">
              <button
                type="button"
                className="secondary danger"
                disabled={busy}
                onClick={() => {
                  if (
                    !window.confirm(
                      'Delete all games, analysis and puzzle progress saved in this browser? Anything not synced to your account is lost.',
                    )
                  )
                    return;
                  void db.delete().then(() => {
                    // Dexie closes the database after deleting it; a reload opens a fresh one.
                    window.location.hash = '#/overview';
                    window.location.reload();
                  });
                }}
              >
                Clear this browser
              </button>
              {user && (
                <button
                  type="button"
                  className="secondary danger"
                  disabled={busy}
                  onClick={() => {
                    if (
                      !window.confirm(
                        `Delete the account ${user.email} and everything saved in it? This can't be undone. Data in this browser stays.`,
                      )
                    )
                      return;
                    void run(async () => {
                      await api('DELETE', '/account');
                      await setSignedIn(false);
                      setUser(null);
                      return 'Your account is deleted.';
                    });
                  }}
                >
                  Delete my account
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {BUY_ME_A_COFFEE_URL && (
        <div className="setting">
          <h2>Support</h2>
          <p>
            Movetrace is free and open source. If it helps your chess, you can{' '}
            <a href={BUY_ME_A_COFFEE_URL} target="_blank" rel="noreferrer">
              buy me a coffee
            </a>
            .
          </p>
        </div>
      )}
    </section>
  );
}
