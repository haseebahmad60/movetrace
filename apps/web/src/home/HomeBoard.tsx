import { Board } from '../board/Board';

export interface HomePosition {
  fen: string;
  color: 'white' | 'black';
  label: string;
  lastMove?: string;
}

/** The board on the home page: a picture of one position. Loaded after the text around it. */
export default function HomeBoard({ fen, color, label, lastMove }: HomePosition) {
  return <Board fen={fen} orientation={color} label={label} lastMove={lastMove} draw={false} />;
}
