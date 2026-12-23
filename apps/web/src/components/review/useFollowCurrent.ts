import { useEffect, useRef } from 'react';

/** A ref for a scrolling move list. It keeps the current move in view when `at` changes. */
export function useFollowCurrent(at: number) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('.current')?.closest('li');
    if (!box) return;
    // Scroll the list only. scrollIntoView would move the page away from the board.
    box.scrollTop = row ? row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2 : 0;
  }, [at]);
  return list;
}
