import { Board } from './Board';

/** The board on the home page: a picture of one position. Loaded after the text around it. */
export default function HomeBoard({
  fen,
  color,
  label,
}: {
  fen: string;
  color: 'white' | 'black';
  label: string;
}) {
  return <Board fen={fen} orientation={color} label={label} draw={false} />;
}
