# 57. One recommendation, and does practice help?

Decisions D-250 to D-253, and D-410. Read note 51 and note 55 first.

## What it does

The home page tells you one thing to work on. It says why, how sure it is, and opens the exercise. Below it are your last 7 days. The Progress page shows if practiced positions go better in your later games.

## How it works, step by step

1. **Name the tactics of both players.** `errorTactics` runs the tactic finder on the errors of both sides. `tagTactics` saves the result, so it happens once for each game.
2. **Make rates.** `compareWeaknesses` counts errors per 100 moves for you and for your opponents, in the same games.
3. **Ask if the gap is clear.** `compareRatios` looks at how much the gap changes from game to game. Only a gap bigger than 2.5 standard errors counts.
4. **Give it a price.** The extra errors, times what they cost on average, become points per 20 games.
5. **Price the repeated mistakes.** Deja vu knows how much each one cost in your newest 200 games.
6. **Pick one.** `pickPriority` takes the highest price. If even that is below `MIN_COST`, it would be shown as "0.0 points", so there is no advice (D-410). A mistake you just drilled rests until it comes back.
7. **Say it.** `planText` turns the numbers into sentences. `planHref` makes the link to the exercise.
8. **Tell the week.** `weekSummary` compares the last 7 days with the 7 before.
9. **Check later games.** `carryOver` splits the returns to an old mistake into "practiced before" and "not practiced".

## Files to read, in this order

1. `packages/core/src/insights.ts`: `WEAKNESSES`, then `compareWeaknesses`
2. `packages/core/src/priority.ts`
3. `packages/core/src/week.ts`
4. `packages/core/test/priority.test.ts`
5. `apps/web/src/priority.ts`
6. `apps/web/src/components/plan-text.ts` and `NextStep.tsx`

## Behind the scenes

- **Why are the opponents a fair measure?** Same games, same engine, same rules, and about the same rating. If the engine is too strict, it is too strict for both.
- **Why count by game and not by move?** Errors in one game are connected. One bad day can bring five. Counting moves as independent would make chance look like proof.
- **Why does it take a moment the first time?** Finding a tactic replays the moves of the engine's line. The work is cut into slices of 30 ms, so the page still reacts.
- **Regression to the mean.** Positions are on the list because they went wrong. Even without practice the next try is better on average. That is why both sides of `carryOver` start after the first mistake.

## Common mistakes

- Calling your most common mistake your weakness. Hanging pieces are common for everyone.
- Saying "practice worked" because a number went up. We can only say that it went up after practice.
- Lowering the bar because "nothing stands out" looks boring. It is often the true answer.

## Try this

1. Change `CLEAR_SE` from 2.5 to 1. Which weak spots appear on the sample games? Would you believe them?
2. Set `REPEAT_GAMES` to 20. When does the advice change?
3. In `carryOver`, count the first mistake too. Which test fails, and which side looks worse now?
