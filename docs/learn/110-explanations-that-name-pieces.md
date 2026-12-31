# 110. Explanations that name the pieces

Decisions D-552 and D-627. Read notes 49 (true reasons) and 98 (labels you can trust) first.

## What it does

Before: "It allows a fork." Now: "Fork: Bxe7 attacks your rooks on d8 and f8 at once."

A quiet move often has one reason: next comes checkmate. That is said too (D-627): "Instead, Nb4 was better. It threatens checkmate with Nd3."

## How it works, step by step

1. The engine gives a line, for example the best answer to your mistake.
2. `lineTacticProofs` plays the line on a board and asks each detector: is this a fork, a pin, a skewer?
3. A detector used to answer yes or no. Now it returns what it found: which piece moves, which pieces it attacks, and on which squares. That is a `TacticProof`.
4. `tacticText` turns the proof into a sentence. `piecesText` joins the pieces: two rooks become "rooks on d8 and f8".
5. The old functions like `lineMotifs` are still there. They take the proofs and keep only the names.
6. A threat of checkmate is a fact about one move, so it is in `move-facts.ts`. `ifPassed` lets the other side do nothing. If you could then give checkmate, the move threatens it. If the other side could have done that before your move and can't after it, the move stopped it.

## Files to read, in this order

1. `packages/core/src/tactics.ts`: `TacticProof`, `lineTacticProofs`
2. `packages/core/src/explain.ts`: `tacticText`, `piecesText`, `explainMistake`
3. `packages/core/src/move-facts.ts`: `ifPassed`, `mateFacts`
4. `packages/core/test/explain.test.ts` and `move-facts.test.ts`

## Behind the scenes

- **Return the proof, not the verdict.** A function that says "yes" throws away what it saw. If it returns the evidence, others can use it: today for a sentence, later for an arrow on the board.
- **Finding and writing are apart.** The detectors know chess, the text functions know English. You can change a sentence without touching a rule.
- **Letting the other side pass** is an old trick of chess engines, called a null move. It doesn't work in check, because a check must be answered. So `ifPassed` gives nothing back there.
- **Checked by somebody else's code.** The 60 sentences about checkmate in 497 real mistakes were compared with python-chess, another chess library. If both libraries agree, an error in our own code is unlikely.
- **Nothing is saved.** The sentence is made when you open the page. So old mistakes have the new text without an update of the database.

## Common mistakes

- Writing a sentence that is only often true. If the proof doesn't have a square, the text must not name one.
- Saying "it threatens checkmate" when the checkmate was possible before the move too. Then the move is not the reason.
- Mixing up the sides. "Your rooks" is right for a tactic against you, and wrong for one that you missed.

## Try this

1. Change the text for a pin in `tacticText`, then run the core tests. Which one tells you?
2. Find a mistake with a fork in the app. Are all pieces in the sentence really attacked?
