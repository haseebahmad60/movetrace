import type { HTMLAttributes } from 'react';

// chessground's piece images are styled on a custom <piece> element
// (".cg-wrap piece.queen.white"). This lets the promotion picker reuse them.
declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      piece: HTMLAttributes<HTMLElement>;
    }
  }
}
