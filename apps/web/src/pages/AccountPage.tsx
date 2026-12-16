import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, type FormEvent } from 'react';
import { DAILY_GOALS } from '@movetrace/core';
import { api, currentUser, type User } from '../api';
import { BUY_ME_A_COFFEE_URL } from '../links';
import { dailyGoal, setDailyGoal } from '../progress';
import { pullState, syncNow } from '../sync';

export function AccountPage() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const goal = useLiveQuery(() => dailyGoal(), []);

  useEffect(() => {
    currentUser()
      .then(setUser)
      .catch(() => setUser(null));
  }, []);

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

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const res = await api<{ user: User }>('POST', `/auth/${mode}`, { email, password });
      setUser(res.user);
      setPassword('');
      const pulled = await pullState();
      const pushed = await syncNow();
      return `Logged in. Restored ${pulled.mistakes} mistakes and ${pulled.reviews} reviews, sent ${pushed.games} games.`;
    });
  }

  return (
    <section>
      <h1>Account and settings</h1>

      {user === undefined ? (
        <p className="muted">Checking login...</p>
      ) : user ? (
        <div className="card">
          <p>Logged in as {user.email}.</p>
          <p className="muted">
            Your mistakes and puzzle progress are saved to your account, so they follow you to other
            devices. Games and engine analysis stay in this browser.
          </p>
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
              className="nav-link"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api('POST', '/auth/logout');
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
        <form className="card form" onSubmit={onSubmit}>
          <p className="muted">
            An account is optional. It keeps your progress safe if you clear this browser, and syncs
            it between devices.
          </p>
          <label>
            Email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          </label>
          <label>
            Password (at least 10 characters)
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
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
      )}
      {message && <p role="status">{message}</p>}

      <h2>Daily goal</h2>
      <label className="card form">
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

      <h2>Support</h2>
      <p>
        Movetrace is free and open source. If it helps your chess, you can{' '}
        <a href={BUY_ME_A_COFFEE_URL} target="_blank" rel="noreferrer">
          buy me a coffee
        </a>
        .
      </p>
    </section>
  );
}
