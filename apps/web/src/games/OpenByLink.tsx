import { useState, type FormEvent } from 'react';
import { hrefForShared } from './shared';

/** Opens one game from its Chess.com link, where a phone can't share it to the app (D-613). */
export function OpenByLink({ autoFocus = false }: { autoFocus?: boolean }) {
  const [text, setText] = useState('');
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (text.trim()) window.location.hash = hrefForShared(text);
  }
  return (
    <form className="open-by-link" onSubmit={onSubmit}>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoFocus={autoFocus}
        aria-label="Link of a Chess.com game"
        placeholder="Paste the link of a Chess.com game"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
      />
      <button type="submit" className="secondary" disabled={!text.trim()}>
        Open
      </button>
    </form>
  );
}
