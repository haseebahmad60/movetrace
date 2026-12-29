# 49. True reasons and playable mistakes

Decisions D-180 and D-181.

## What it does

1. The explanation of a mistake gives a reason only when the engine's lines prove it.
2. "Try a better move" puts the position before a mistake on the board. You move, the engine judges the move and plays back.

## How the explanation works, step by step

1. `explainMistake` has two lines: what happens after your move, and the better line.
2. `lineBalance` counts the material each line wins or loses.
3. If both lines lose the same knight, the knight is not the reason. So it is not named.
4. If only your line loses it, `howItFell` looks at the board before and after your move. Was the piece attacked already? Did your move stop guarding it? Did it open the line?
5. If nothing fits, the text says that there is no clear reason in the first moves.

## How playing works, step by step

1. `usePlayOut` keeps the start position and a list of turns. A turn is your move and the engine's answer.
2. `answerMove` judges your move with `judgeMove`. Then it asks the engine for the best reply.
3. Your move stays on the board for a short moment, then the reply is played.
4. The win chance after your move is what your next move is compared with.
5. "Try another move" removes the last turn. The board follows, because its position is worked out from the list.

## Files to read, in order

1. `packages/core/src/balance.ts`, then `packages/core/src/explain.ts`.
2. The tests under "only true reasons" in `packages/core/test/explain.test.ts`. They use positions from real games.
3. `apps/web/src/board/playout.ts` and `apps/web/test/playout.test.ts`.
4. `apps/web/src/board/usePlayOut.ts`, then `PlayPanel.tsx`.
5. `ReviewPage.tsx` and `MistakeDetail.tsx`: the same hook used in two pages.

## Behind the scenes

The engine answers later. You may have taken the move back by then. `run.current` goes up on every change, and an answer with an old number is dropped.

## Common mistakes

- **A true fact used as a wrong reason.** "You lose a knight" was true. But the better move lost it too.
- **Trusting the end of an engine line.** The last moves of a line are searched less deeply. A pawn lost there often comes back.
- **Asking "is it attacked?" when you mean "can it be taken?"** A pinned piece attacks squares but can't move. `couldTake` asks for a legal move.

## Try this

1. Remove `now.net < bestNet` in explain.ts. Which test fails, and what does the text say then?
2. Change `REPLY_MS` in usePlayOut.ts to 0. Is it still easy to see what happened?
3. Play a bad move, then play on. Can you save the position?
