import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, type FormEvent } from 'react';
import { api, type User } from '../account/api';
import {
  addOtherData,
  cameFromGoogle,
  changePassword,
  checkLogin,
  clearLoginNews,
  deleteAccount,
  leaveOtherData,
  logIn,
  logOut,
  logOutOthers,
  syncedText,
  useLogin,
} from '../account/login';
import { accountsWithoutGames } from '../data/scope';
import { FetchGames, WhereGamesAre } from '../games/FetchGames';
import { hrefFor } from '../ui/nav';
import { dataOfOtherLogin, lastLogin, syncNow, useRestoring, useSyncStatus } from '../account/sync';
import { SyncDetails } from '../account/SyncStatus';
import { focusSection, Question, Result, Row, Section, useAction } from './parts';

const GOOGLE_ERRORS: Record<string, string> = {
  google: "Google sign-in didn't work. Try again, or use your email and password.",
  'google-state': 'Google sign-in took too long or was started from another tab. Try again.',
};

/** Logging in and out, sync, password, other devices, and deleting the account. */
export function AccountSection({ params }: { params: URLSearchParams }) {
  const { login, news } = useLogin();
  const { signedIn } = useSyncStatus();
  const fromGoogle = params.get('signed_in') === 'google';
  const passwordRemoved = params.get('password') === 'removed';
  const googleError = GOOGLE_ERRORS[params.get('error') ?? ''];

  useEffect(() => {
    if (fromGoogle) {
      // The address is cleaned, so a reload doesn't say it again.
      history.replaceState(history.state, '', hrefFor('settings'));
      void cameFromGoogle(passwordRemoved);
    } else void checkLogin();
    window.addEventListener('online', checkLogin);
    return () => window.removeEventListener('online', checkLogin);
  }, [fromGoogle, passwordRemoved]);
  useEffect(() => clearLoginNews, []);

  // A sync can be the first to hear that the login ended.
  const lost = login.state === 'in' && !signedIn;
  useEffect(() => {
    if (lost) void checkLogin();
  }, [lost]);

  return (
    <Section id="account" title="Account">
      <Result of={news === null ? null : { text: news, failed: false }} />
      {login.state === 'checking' && (
        <p className="muted account-checking">Checking your login...</p>
      )}
      {login.state === 'unreachable' && <Unreachable />}
      {login.state === 'out' && <LoginForm ended={login.ended} googleError={googleError} />}
      {login.state === 'in' && (
        <>
          <OtherLoginQuestion email={login.user.email} />
          <GamesToFetch />
          <LoggedIn email={login.user.email} />
          <Password user={login.user} />
          <OtherDevices others={login.user.otherSessions} />
          <DeleteAccount user={login.user} />
        </>
      )}
    </Section>
  );
}

/** Offline, or the server is down. Everything but the account works, so say exactly that. */
function Unreachable() {
  const { signedIn } = useSyncStatus();
  const email = useLiveQuery(lastLogin, [])?.email;
  const { busy, outcome, run } = useAction();
  return (
    <div className="panel" data-testid="unreachable">
      <p>
        <strong>
          {navigator.onLine ? "Movetrace's server doesn't answer right now." : 'You are offline.'}
        </strong>{' '}
        {signedIn
          ? `You are still logged in${email ? ` as ${email}` : ''}. What you do here is saved in this browser and goes to your account later.`
          : 'Logging in has to wait. Everything else here works without it.'}
      </p>
      {signedIn && <SyncDetails />}
      <button
        type="button"
        className="secondary"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            await checkLogin();
            // With an answer, this box is gone and nobody reads this.
            return 'Still no answer.';
          })
        }
      >
        Try again
      </button>
      <Result of={outcome} />
    </div>
  );
}

function LoginForm({ ended, googleError }: { ended: boolean; googleError: string | undefined }) {
  const [kind, setKind] = useState<'login' | 'signup'>('login');
  /** Null until the player types: then the email of the last login here. */
  const [typed, setTyped] = useState<string | null>(null);
  const last = useLiveQuery(lastLogin, []);
  const email = typed ?? last?.email ?? '';
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [googleOn, setGoogleOn] = useState(false);
  const { busy, outcome, run, clear } = useAction();
  const signup = kind === 'signup';

  useEffect(() => {
    api<{ google: boolean }>('GET', '/auth/options')
      .then((o) => setGoogleOn(o.google))
      .catch(() => setGoogleOn(false));
  }, []);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(() => logIn(kind, email, password));
  }

  return (
    <>
      <p>
        {ended ? (
          <strong>
            Your login has ended. Log in again to go on syncing. Nothing in this browser is lost.
          </strong>
        ) : (
          'An account is optional. It keeps your puzzles and progress safe when this browser loses them, and brings them to your other devices.'
        )}
      </p>
      <div className="panel login">
        {googleOn && (
          <a className="button" href="/api/auth/google/start">
            Continue with Google
          </a>
        )}
        {googleError && <p className="error">{googleError}</p>}
        {googleOn && <p className="divider muted small">or with email</p>}
        <form className="form" onSubmit={onSubmit}>
          <div className="login-fields">
            <label>
              Email
              <input
                type="email"
                value={email}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="email"
                required
              />
            </label>
            <div className="password-field">
              <label>
                {signup ? 'Password (at least 10 characters)' : 'Password'}
                <input
                  type={shown ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={signup ? 'new-password' : 'current-password'}
                  minLength={signup ? 10 : undefined}
                  required
                />
              </label>
              <ShowButton shown={shown} onChange={setShown} />
            </div>
          </div>
          <div className="row">
            <button type="submit" disabled={busy}>
              {signup ? 'Create account' : 'Log in'}
            </button>
            <button
              type="button"
              className="nav-link"
              onClick={() => {
                setKind(signup ? 'login' : 'signup');
                clear();
              }}
            >
              {signup ? 'Have an account? Log in' : 'New here? Create an account'}
            </button>
          </div>
        </form>
        <Result of={outcome} />
        {signup ? (
          <p className="muted small">
            Movetrace can&apos;t send emails yet, so a forgotten password can&apos;t be reset. Keep
            it somewhere safe.
          </p>
        ) : (
          <details className="small">
            <summary>Forgot your password?</summary>
            <p>Movetrace can&apos;t send emails yet, so it can&apos;t be reset. What works:</p>
            <ul>
              {googleOn && (
                <li>
                  If your email is also a Google account, use &quot;Continue with Google&quot;. It
                  opens the same account.
                </li>
              )}
              <li>
                In the browser that has your games, create a new account with another email.
                Movetrace then offers to put everything from that browser in it.
              </li>
            </ul>
          </details>
        )}
      </div>
    </>
  );
}

function ShowButton({ shown, onChange }: { shown: boolean; onChange: (shown: boolean) => void }) {
  return (
    <button
      type="button"
      className="secondary"
      aria-label={shown ? 'Hide password' : 'Show password'}
      onClick={() => onChange(!shown)}
    >
      {shown ? 'Hide' : 'Show'}
    </button>
  );
}

/**
 * Another account was logged in here before, and its games and puzzles are still in this
 * browser. Nobody but the player knows whether they belong in this account too (D-344).
 */
function OtherLoginQuestion({ email }: { email: string }) {
  const other = useLiveQuery(dataOfOtherLogin, []);
  const { busy, outcome, run } = useAction();
  if (!other) return null;
  return (
    <div className="panel" data-testid="other-login">
      <p>
        <strong>Add the games and puzzles in this browser to this account?</strong> They were saved
        while you were logged in as {other}. {email} doesn&apos;t have them yet.
      </p>
      <div className="row">
        <button type="button" disabled={busy} onClick={() => void run(addOtherData)}>
          Add them to this account
        </button>
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => void run(leaveOtherData)}
        >
          Leave them out
        </button>
      </div>
      <Result of={outcome} />
    </div>
  );
}

/** The next step after the first login on a device: a login brings no games (D-630). */
function GamesToFetch() {
  const names = useLiveQuery(accountsWithoutGames, []);
  const restoring = useRestoring();
  if (restoring || !names?.length) return null;
  return (
    <Row
      name="fetch-games"
      title="Your games are not on this device yet"
      help={<WhereGamesAre />}
      control={<FetchGames names={names} />}
    />
  );
}

function LoggedIn({ email }: { email: string }) {
  const sync = useAction();
  const logout = useAction();
  return (
    <>
      <Row
        name="login"
        title={`Logged in as ${email}`}
        help="Your puzzles, progress and daily goal are saved in this account and follow you to other devices."
        control={
          <button
            type="button"
            className="secondary"
            disabled={logout.busy}
            onClick={() => void logout.run(logOut)}
          >
            Log out
          </button>
        }
      >
        <Result of={logout.outcome} />
      </Row>
      <Row
        name="sync"
        title="Sync"
        help={<SyncDetails />}
        control={
          <button
            type="button"
            className="secondary"
            disabled={sync.busy}
            onClick={() =>
              void sync.run(async () => {
                // When it fails, the details beside this button say why.
                const synced = await syncNow().catch(() => null);
                return synced ? `Synced. ${syncedText(synced) || 'Nothing was new.'}` : undefined;
              })
            }
          >
            Sync now
          </button>
        }
      >
        <Result of={sync.outcome} />
      </Row>
    </>
  );
}

function Password({ user }: { user: User }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [shown, setShown] = useState(false);
  const { busy, outcome, run } = useAction();
  const type = shown ? 'text' : 'password';

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const others = user.otherSessions;
      await changePassword(current, next);
      setOpen(false);
      setCurrent('');
      setNext('');
      return `Password saved.${others ? ' Your other devices are logged out.' : ''}`;
    });
  }

  return (
    <Row
      name="password"
      title="Password"
      help={
        !user.hasPassword
          ? 'You log in with Google. With a password you can also log in with your email.'
          : `${user.google ? 'You can log in with your password or with Google. ' : ''}Changing it logs out your other devices.`
      }
      control={
        <button
          type="button"
          className="secondary"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {user.hasPassword ? 'Change password' : 'Set a password'}
        </button>
      }
    >
      {open && (
        <form className="panel form" onSubmit={onSubmit}>
          {/* So a password manager knows which login it should update. */}
          <input type="email" autoComplete="username" value={user.email} readOnly hidden />
          <div className="login-fields">
            {user.hasPassword && (
              <label>
                Current password
                <input
                  type={type}
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </label>
            )}
            <div className="password-field">
              <label>
                New password (at least 10 characters)
                <input
                  type={type}
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                  autoComplete="new-password"
                  minLength={10}
                  required
                />
              </label>
              <ShowButton shown={shown} onChange={setShown} />
            </div>
          </div>
          <button type="submit" disabled={busy}>
            Save password
          </button>
        </form>
      )}
      <Result of={outcome} />
    </Row>
  );
}

function OtherDevices({ others }: { others: number | undefined }) {
  const { busy, outcome, run } = useAction();
  // An older server doesn't say.
  if (others === undefined) return null;
  return (
    <Row
      name="other-devices"
      title="Other devices"
      help={
        others
          ? `This account is also open in ${others === 1 ? 'one other browser' : `${others} other browsers`}, on this or another device.`
          : 'This is the only browser where you are logged in.'
      }
      control={
        others > 0 && (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await logOutOthers();
                return 'Logged out everywhere else.';
              })
            }
          >
            Log out everywhere else
          </button>
        )
      }
    >
      <Result of={outcome} />
    </Row>
  );
}

function DeleteAccount({ user: { email, hasPassword } }: { user: User }) {
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState('');
  const { busy, outcome, run } = useAction();
  const close = () => {
    setAsking(false);
    setTyped('');
  };

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      await deleteAccount(hasPassword ? typed : undefined);
      // The rows above are gone now, so go to where it says what happened.
      document.getElementById('settings-account')?.scrollIntoView();
      focusSection('account');
    });
  }

  return (
    <Row
      name="delete-account"
      title="Delete my account"
      help="Deletes the account and everything saved in it. What is in this browser stays."
      control={
        <button
          type="button"
          className="secondary danger"
          aria-expanded={asking}
          onClick={() => (asking ? close() : setAsking(true))}
        >
          Delete my account
        </button>
      }
    >
      {asking && (
        <Question name="delete-account" title={`Delete ${email}?`} onCancel={close}>
          <p>
            The puzzles, progress and login saved on the server are deleted for good. The games and
            puzzles in this browser stay, so a new account could have them again.
          </p>
          <form className="form" onSubmit={onSubmit}>
            <label>
              {hasPassword ? 'Type your password to confirm' : 'Type your email to confirm'}
              <input
                type={hasPassword ? 'password' : 'email'}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete={hasPassword ? 'current-password' : 'off'}
              />
            </label>
            <div className="row">
              <button
                type="submit"
                className="secondary danger"
                disabled={busy || (hasPassword ? !typed : typed.trim().toLowerCase() !== email)}
              >
                Delete for good
              </button>
              <button type="button" className="secondary" onClick={close}>
                Cancel
              </button>
            </div>
          </form>
        </Question>
      )}
      <Result of={outcome} />
    </Row>
  );
}
