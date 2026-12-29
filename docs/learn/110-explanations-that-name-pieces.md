# 110. Explanations that name the pieces

Decision D-552. Read notes 49 (true reasons) and 98 (labels you can trust) first.

## What it does

Before: "It allows a fork." Now: "Fork: Bxe7 attacks your rooks on d8 and f8 at once."

## How it works, step by step

1. The engine gives a line, for example the best answer to your mistake.
2. `lineTacticProofs` plays the line on a board and asks each detector: is this a fork, a pin, a skewer?
3. A detector used to answer yes or no. Now it returns what it found: which piece moves, which pieces it attacks, and on which squares. That is a `TacticProof`.
4. `tacticText` turns the proof into a sentence. `piecesText` joins the pieces: two rooks become "rooks on d8 and f8".
5. The old functions like `lineMotifs` are still there. They take the proofs and keep only the names.

## Files to read, in this order

1. `packages/core/src/tactics.ts`: `TacticProof`, `lineTacticProofs`
2. `packages/core/src/explain.ts`: `tacticText`, `piecesText`, `explainMistake`
3. `packages/core/test/explain.test.ts`

## Behind the scenes

- **Return the proof, not the verdict.** A function that says "yes" throws away what it saw. If it returns the evidence, others can use it: today for a sentence, later for an arrow on the board.
- **Finding and writing are apart.** The detectors know chess, the text functions know English. You can change a sentence without touching a rule.
- **Nothing is saved.** The sentence is made when you open the page. So old mistakes have the new text without an update of the database.

## Common mistakes

- Writing a sentence that is only often true. If the proof doesn't have a square, the text must not name one.
- Mixing up the sides. "Your rooks" is right for a tactic against you, and wrong for one that you missed.

## Try this

1. Change the text for a pin in `tacticText`, then run the core tests. Which one tells you?
2. Find a mistake with a fork in the app. Are all pieces in the sentence really attacked?
