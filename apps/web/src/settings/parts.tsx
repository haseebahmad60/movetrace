import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '../account/api';
import { useBackCloses } from '../ui/back-closes';

/*
 * What the sections of Settings are made of (D-340). A section is a list of rows: what a
 * setting does on the left, its control on the right, and under both what came of it. A row
 * has a name, and the ids of its parts follow from it: `name` is the control, `name-title`
 * and `name-help` are the texts that describe it to a screen reader.
 */

export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={`settings-${id}`} aria-labelledby={`settings-${id}-title`}>
      <h2 id={`settings-${id}-title`} tabIndex={-1}>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** For after a click that takes away the thing that was clicked. */
export function focusSection(id: string) {
  document.getElementById(`settings-${id}-title`)?.focus({ preventScroll: true });
}

export function Row({
  name,
  title,
  help,
  control,
  field = false,
  children,
}: {
  name: string;
  title: ReactNode;
  help?: ReactNode;
  control?: ReactNode;
  /** The control is a form field, so a click on the title belongs to it too. */
  field?: boolean;
  /** Over the whole width: results, questions and forms. */
  children?: ReactNode;
}) {
  return (
    <div className="setting" data-testid={name}>
      <div className="setting-text">
        <h3 id={`${name}-title`}>{field ? <label htmlFor={name}>{title}</label> : title}</h3>
        {help && (
          <div id={`${name}-help`} className="muted small">
            {help}
          </div>
        )}
      </div>
      {control && <div className="setting-control">{control}</div>}
      {children}
    </div>
  );
}

/** On or off. For a Row with `field`. */
export function Switch({
  name,
  on,
  onChange,
}: {
  name: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      className="switch"
      id={name}
      aria-describedby={`${name}-help`}
      checked={on}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

/** One of a few, all in view. */
export function Choice<T extends string | number>({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: T | undefined;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-labelledby={`${name}-title`}>
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          className={v === value ? 'tab active' : 'tab'}
          aria-pressed={v === value}
          onClick={() => onChange(v)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Doing something, and saying what came of it.

export interface Outcome {
  text: string;
  failed: boolean;
}

/**
 * Runs what a button does. Each row has its own, so the answer stands next to the button that
 * was pressed. A task gives the text to show, or nothing when the page shows the result itself.
 * `ifItFails` is what else to say then, such as that nothing was deleted.
 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  async function run(task: () => Promise<string | void>, ifItFails = '') {
    setBusy(true);
    setOutcome(null);
    try {
      const text = await task();
      if (text) setOutcome({ text, failed: false });
    } catch (err) {
      setOutcome({ text: `${whatWentWrong(err)} ${ifItFails}`.trim(), failed: true });
    } finally {
      setBusy(false);
    }
  }
  return { busy, outcome, run, clear: () => setOutcome(null) };
}

function whatWentWrong(err: unknown): string {
  if (err instanceof ApiError)
    return err.status < 500
      ? err.message
      : `The server has a problem right now (${err.status}). Try again in a minute.`;
  // What fetch throws without a connection. Each browser has its own words for it.
  if (err instanceof TypeError)
    return "Couldn't reach the server. Check your connection and try again.";
  return err instanceof Error ? err.message : String(err);
}

/**
 * How it ended. The line is always there, empty or not, because a screen reader only reads out
 * changes in an element that it already knows.
 */
export function Result({ of }: { of: Outcome | null }) {
  return (
    <p role="status" className={of?.failed ? 'setting-result error' : 'setting-result'}>
      {of?.text}
    </p>
  );
}

/**
 * Asks before something that can't be undone. It is part of the page and not a browser dialog,
 * so there is room to say what goes and what stays. It takes the focus (its field, if it has
 * one), Escape and Back close it, and the focus goes back to the button that opened it.
 */
export function Question({
  name,
  title,
  onCancel,
  children,
}: {
  name: string;
  title: string;
  onCancel: () => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useBackCloses(true, onCancel);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    (box.current?.querySelector('input') ?? box.current)?.focus();
    return () => opener?.focus();
  }, []);
  return (
    <div
      ref={box}
      className="panel setting-question"
      role="group"
      aria-labelledby={`${name}-question`}
      tabIndex={-1}
      onKeyDown={(e) => e.key === 'Escape' && onCancel()}
    >
      <h4 id={`${name}-question`}>{title}</h4>
      {children}
    </div>
  );
}

/** "1 game", "2,154 games". */
export const count = (n: number, one: string) =>
  `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`;
