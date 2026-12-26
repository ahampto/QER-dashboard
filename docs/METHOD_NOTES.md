# QER method notes

These are the decisions I made while building QER and why I made them. Each entry covers
what I changed (or chose not to change), the reasoning, and the evidence behind it.

Unless I say otherwise, backtests use every regular-season start from 2006 to 2025.

---

## How I judge a change

Every formula change goes through the same three checks, in this order:

1. **Football logic first.** Does the change credit the QB for what he controls, and only
   that?
2. **The targeted check.** On the games the change is meant to fix, does it remove the bias?
   Do those games line up better with what actually happened (EPA, winning)?
3. **Guardrails on the overall number:**
   - no meaningful loss in how well QER matches the game (same-game EPA, winning);
   - no meaningful loss in repeatability (odd vs even games in a season).

Predicting future games is a guardrail, not the goal. QER grades games, and a more
predictive number can simply be picking up the team around the QB (see section 16). I look
at component-level numbers (consistency of B, C, and so on) to see where a change acts, but
the decision rests on the overall QER and the targeted check.

**I change things for a reason, not to hold the average.** If a change makes football
sense and passes the tests, the average start moves wherever it moves. I don't nudge a
setting just to pull it back. Scales are only re-derived with my standing rule (floors at
the 5th percentile, ceilings at the top 0.1%) when a change alters a component's input, and
whether the whole scale needs re-centering is its own separate decision.

**One change at a time.** Every old version stays reproducible as a preset in
`qer/params.py` (for example `QERParams.v2_11()`).

---

## 1. Three numbers, three jobs

| Number | Question it answers | Kind |
|---|---|---|
| **Game QER** | How well did he play in this game? | A grade. Fixed once posted. |
| **Season QER** | How did he grade this season? | A report built from his game grades. |
| **Power rating** | Who is the best QB right now? | A judgment, used to order the rankings. |

Game QER and season QER describe what happened. The power rating is deliberately more
skeptical, because it's what the rankings sort by and it has to resist small samples.

## 2. Game QER is per dropback, so game length doesn't change the scale

Every component is a rate:

- A (accuracy) uses CPOE, which is per attempt.
- B (efficiency) uses EPY per dropback.
- C (scoring) uses scoring credit per dropback.
- D (ball security) uses cost per dropback.

That means a 5-dropback game and a 40-dropback game are graded on the same 0 to 100 scale.
5/5 for 150 yards with 3 TD, 0 INT and 0 sacks would grade near 100. The one exception is
the win bonus, which only exists once the game is over.

## 3. Every game is reported and counts

- **Game logs show every game,** however few dropbacks. A short game (a QB hurt or pulled
  early) is a normal game, so I don't tag or hide it.
- **Season QER counts every game, weighted by dropbacks.** A 4-dropback game counts as 4
  dropbacks, not as a full start.
  - Why: short games swing to the extremes. A plain average would let 4 snaps move a
    season as much as a full start.
  - Example: a QB averaging 60 over 8 starts of 35 dropbacks, plus one 4-dropback game at
    about 10. The plain average is 54.4; the dropback-weighted average is 59.3.
  - The win bonus stays inside each game's grade, so it carries into the season number. I
    didn't pool the season's raw stats into one big game, because that would lose the bonus.
- **Last-N QER** uses the same dropback weighting.

## 4. Power rating

- **It starts from a baseline:** the QB's own last season, pulled toward that season's
  league average (m = 300 dropbacks). Rookies start from the league average.
- **The baseline fades as he plays.** It's worth k = 250 dropbacks, about 7 games.
- **Recent games count a little more:** each week back counts 5% less (decay 0.95).
- **Every game counts, weighted by dropbacks.** Until November 2026, games under 10
  dropbacks were dropped entirely. A backtest of 1,916 QB-weeks (power through weeks 4, 8
  and 12, against each QB's average QER over the rest of the season) backed the change:

  | Games counted | Average miss | Average miss for QBs who had a short game |
  |---|---|---|
  | By dropbacks, games under 10 skipped (old) | 7.48 | 8.09 |
  | **By dropbacks, every game (current)** | **7.47** | **8.07** |
  | Each game counted equally, every game | 7.48 | 8.32 |

  The game grade is valid at any length, but a short game says less about the QB: a few
  plays carry more luck than forty. That matters for a judgment like the power rating, not
  for a report like season QER.
- **Ranking eligibility:** 2 starts (games of 10+ dropbacks), and he has to have played
  within the last 3 weeks. That keeps one-snap backups off the list.
- **Why the baseline matters:** a backup with three hot games can have a higher QER average
  than a starter, but power still ranks him lower until he's played enough to earn it.
  Drew Lock at 2026 week 12 averaged 65.3 QER (3rd) on 98 dropbacks but had a power of 53.9
  (11th). It works the other way too: Tommy DeVito's 37.9 on 60 dropbacks was pulled up to
  48.1. This is shrinkage toward a prior, the same reason an 8-for-12 hitter isn't treated
  as a .667 hitter. The 250-dropback weight was set by judgment; a stabilization study is on
  my roadmap to test it.

## 5. Why short games can't win gold or count as a "best game"

| Starts, 2006 to 2025 | Games | Scored 90+ | Scored under 15 | Spread (SD) |
|---|---|---|---|---|
| Under 14 dropbacks | 2,101 | 11.3% | 18.0% | 30.4 |
| 14+ dropbacks | 11,048 | 1.6% | 3.9% | 19.6 |

A short game is about 7 times as likely to score 90+. That's not because those QBs played
better; one great play is the whole sample. Baseball's batting title needs a minimum number
of plate appearances for the same reason. So:

- **Week page:** the rankings and gold/green highlights use starts of 14+ dropbacks. Shorter
  games are listed underneath as "Also played."
- **Best game, and the elite/poor counts on Compare,** use starts only.

## 6. Dropback thresholds (still open)

I use two thresholds right now:

- **10 dropbacks:** what counts as a start for ranking eligibility, best game, Compare's
  elite/poor counts and median, the non-QB rule (section 7), and when the live estimate
  first appears.
- **14 dropbacks:** the week-page ranking and highlights, the distribution and scatter
  charts, the "better than X% of starts" percentiles, and the starts the live model trains
  on.

I'm leaning toward 14 for everything that means "a real start," and keeping 10 only as the
point where the live estimate shows up. Not decided yet.

## 7. Only quarterbacks

Trick-play passes by running backs and receivers (776 since 2006) aren't QB games, so I
drop them. A player counts if nflverse lists him as a QB, or if he had a game of 10 or more
dropbacks. The second rule keeps real starts by players listed at another position today,
like Taysom Hill and Terrelle Pryor.

## 8. Plays QER leaves out

- **Spikes** are clock plays: not attempts or dropbacks. They don't affect A or B, and they
  come out of C's drive credit.
- **Kneels** aren't rushes or dropbacks.
- **Two-point tries** aren't dropbacks or carries. They stay in the drive's total EPA.

## 9. Passer rating on the site follows the NFL's official count

I show passer rating next to QER for comparison. It counts a spike as an incomplete attempt,
like the NFL and ESPN do: Bryce Young at GB in 2026 went 23/41 for 68.0, not 23/40 for 69.7.
This only affects the displayed passer rating, not QER.

My original v2.2 spreadsheet left spikes out of passer rating, so Stafford vs NYG in 2026
showed 134.3 there and 131.3 officially.

## 10. Live QER estimate

- **Scale.** It predicts the end-of-game QER from the QB's current per-dropback rates, so
  it reads as "on pace for," not a grade for the half.
- **Two linear models,** fit on starts of 14+ dropbacks:
  - **Box score:** completion %, yards per attempt, TD/INT/sack rates, passer rating,
    rushing, fumbles lost and the score.
  - **The same plus ESPN's live QBR,** used whenever ESPN has posted a real QBR.
- **Backtest** (fit on 2006 to 2019, tested on 2020 on):

  | Inputs | Average miss | Within 10 points |
  |---|---|---|
  | Old box-score model | 6.95 | 76% |
  | Passer rating alone | 8.77 | 64% |
  | QBR alone | 9.84 | 58% |
  | Box score + passer rating + extras | 6.61 | 78% |
  | Box score + QBR | 6.29 | 80% |

  Passer rating alone and QBR alone are each worse than the box score. Passer rating is a
  fixed formula of the same box-score numbers. QBR rewards things QER leaves out, like YAC
  and clutch weighting, but combined with the box score it adds real information.
- **Mid-game caveats:** the estimate appears at 10 dropbacks, so samples are small, and its
  "± typical" is the full-game miss. The score features use the current score, so a leading
  QB gets some win-bonus credit early.
- **Live QBR.** I only use ESPN's adjusted-QBR field. Values off the 0 to 100 scale, or
  equal to the passer rating, get rejected, because ESPN's box score labels passer rating
  "QBR."
- **After the game.** Once the play-by-play posts, the game card switches to the official
  QER, passer rating and QBR, and keeps the estimate for comparison.
- **Why not live play-by-play yet.** ESPN's live plays have no EPA or CPOE. C and D could be
  rebuilt live with an expected-points table and B approximated from "short"/"deep," but A
  has no live substitute.
- **Estimates on the Week and Matchups pages.** A game that's been played (or is in
  progress) but isn't in the official data yet gets an estimate from ESPN's box score. On
  the Week page it's ranked with the official starts as a dashed card labeled "Estimate" or
  "Live est.", with no component bar since A to D only come with the official QER. On
  Matchups it's marked "est." The next update replaces it automatically. Estimates stay out
  of the scatter, distribution and "where they disagree" panels.

## 11. Matchups page metrics

- **Power rating:** each QB's rating going into the game.
- **QER, passer rating or QBR, game played:** that game's number for the QB who played
  most, so it shows how the matchup turned out.
- **QER, passer rating or QBR, upcoming game:** each QB's season number going in.
- **The rank on each card follows the tab:** "QER No. 14" on the QER tab, "Power No. 8" on
  the power tab.

## 12. How the live model weights old seasons

The weight depends on a season's age, not on how much new data there is. Each season back
counts 0.9 times the one after it: last season 0.9, 2016 about 0.35, 2006 about 0.12.

As 2026 adds games its share grows on its own: about 5% of the model's weight after week 8,
about 11% after a full season. When 2027 starts, 2026 drops to 0.9 and everything older
ages a step.

Walk-forward test, 2020 to 2026:

| Weighting | Average miss | 2026's share after week 8 |
|---|---|---|
| Equal weights | 6.58 | 2% |
| 0.9 per season (current) | 6.53 | 5% |
| 0.7 per season | 6.51 | 15% |

How box scores relate to QER has barely changed since 2006, so old seasons are still useful,
which is why a steeper roll-off gains so little. I haven't tested within-season week
weighting.

## 13. Tested and not adopted: throwaways in A (November 2026)

**The idea.** A smart throwaway counts as a miss in A (CPOE), which can make a QB look less
accurate for making the right decision.

**What I found:**
- **nflverse already leaves most throwaways out of CPOE.** 82% of FTN-charted throwaways
  (2022-2026) have no intended receiver, and CPOE needs one, so A never counts them.
- **The other 18% (601 plays) still count.** They're logged with a receiver and average
  CPOE -56. They show up in 20% of starts, where A is understated by 1.6 points on average
  (up to 9; Goff 2025 week 15 would go 66.4 -> 75.4).
- **Those 601 can't be found without FTN.** A model trained on every play-by-play field
  scored F1 0.09; they look exactly like ordinary misses. Using them would make QER
  provisional until FTN posts, about 4 days after the game.
- **Removing them with FTN didn't improve QER** (2022-2025, 2,315 starts):

  | Measure | Now | Throwaways removed |
  |---|---|---|
  | Consistency of A (odd vs even games) | 0.318 | 0.316 |
  | Consistency of QER | 0.483 | 0.479 |
  | Predicting rest-of-season EPA/dropback | 0.474 | 0.470 |
  | Predicting rest-of-season win % | 0.365 | 0.363 |

  It also pushes more games to A's 20-point cap (14.4% -> 15.6%).

**Decision:** not adopted. Worth another look now that A has room above +10 CPOE.

Other FTN flags can't be learned from play-by-play either:

| FTN flag | Best F1 from play-by-play |
|---|---|
| Drops | 0.32 |
| Interceptions that weren't the QB's fault | 0.38 |
| QB-fault sacks | 0.49, no better than flagging every sack |

So any FTN-based change to the official QER would make it provisional until FTN posts. That's
why I eventually used FTN for a separate context number instead (section 24).

## 14. Adopted: A recalibrated (QER v2.6, November 2026)

**The change.** A is still a straight line in CPOE, but now it runs from CPOE -23 (0
points) to +21 (full 20 points), where it used to run from -10 to +10. -23 and +21 are the
1st and 99th percentiles of 2006-2025 starts.

**Why.**
- **Under v2.5, 27% of starts sat on a clipped end.** +12 and +25 earned the same 20
  points, and -11 and -40 both earned 0.
- **EPA per dropback keeps rising steadily with CPOE past both ends,** about +0.13 per 5
  CPOE points with no flattening. So the shape stays a straight line, just wider.

**Effect (all seasons recomputed).**
- Average start 48.0 -> 48.3.
- Starts clipped at an end: 27% -> 2%.
- Average change per start 2.8 points; 90% move 5 or less.
- Good-but-not-extreme accuracy games lose a few points (Geno Smith, 2026 week 8, CPOE
  +10.8: 82.4 -> 77.8). Poor-but-not-disastrous ones gain a few.

**Backtest** (2006-2025; 2022-2025 in brackets):

| Measure | v2.5 | v2.6 |
|---|---|---|
| Consistency of A (odd vs even games) | 0.417 (0.318) | 0.445 (0.372) |
| Predicting rest-of-season EPA/dropback | 0.489 (0.474) | 0.490 (0.494) |
| Predicting rest-of-season win % | 0.403 (0.365) | 0.409 (0.376) |

**What I rejected.**
- A curve like B's tied on the tests but contradicts the straight-line CPOE-EPA
  relationship, and it would undervalue elite accuracy.
- A range of -15 to +27 (the 5th-percentile/top-0.1% rule I use for B, C and D) lowered
  every QER by about 3, because CPOE is centered on 0.

## 15. Adopted: expected YAC replaces the 13-air-yard rule (QER v2.7, November 2026)

**The change.** On every completion, the QB's earned yards (EPY) = air yards + half of the
lesser of actual YAC and expected YAC. Expected YAC is nflverse's per-play estimate from
where the ball was caught, down, distance and field position. The same per-play credit
filters his pass EPA in C.

The old rule gave no YAC credit on throws under 13 air yards and half of all YAC on 13+, so
one yard of depth could swing his credit by 15+ yards: a 12-yard catch with 30 YAC earned 12
yards, and a 13-yard catch with 30 YAC earned 28.

**Why each piece.**
- **Expected:** the QB gets credit for the normal YAC his placement and timing set up.
  Broken tackles and long runs stay the receiver's.
- **Lesser of actual and expected:** he never gets credit for YAC that didn't happen.
- **Half:** normal YAC is shared between QB and receiver. Half also limits how far
  screen-heavy games can climb.

Where expected YAC is missing (about 5% of completions), the play keeps the old rule.

**Recalibration** (standing rule only): B floor 2.53 (5th percentile) and B ceiling 10.10
(top 0.1%) of EPY per dropback; C ceiling 1.074. C's slope stays 4.5. A first draft lowered
it to 4.21 just to hold the average at 48.3, and I reverted that.

**Backtest, all 11,048 starts 2006-2025:**

| Measure | v2.6 | v2.7 |
|---|---|---|
| Consistency of QER (odd vs even games) | 0.498 | 0.507 |
| Consistency of B | 0.495 | 0.500 |
| Consistency of C | 0.458 | 0.467 |
| QER vs same-game EPA/dropback | 0.861 | 0.876 |
| Predicting rest-of-season EPA/dropback | 0.491 | 0.498 |
| Predicting rest-of-season win % | 0.408 | 0.414 |
| Predicting own rest-of-season QER | 0.507 | 0.514 |
| Average start | 48.3 | 49.0 |
| Median start | 47.9 | 48.7 |

The average rises because QBs now earn some short-throw YAC, which also raises their share of
scoring drives. The gains hold in 2006-2013 and 2014-2021. 2022-2025 is mixed: consistency
0.498 -> 0.491, but every prediction measure improves.

**Size of the change.** Average change per start +0.7 (1.7 points either way).
- Biggest drops: games built on long YAC after deep throws, which used to get half of all
  of it. Hasselbeck 2011 week 4: two 15-yard throws became 65- and 42-yard runs where about 4
  YAC was expected, and his credit on those two plays fell from 83.5 to 33.7 yards.
- Biggest gains: short-passing games with normal YAC.

**What I rejected** (2022-2025 test): full expected YAC (consistency 0.498 -> 0.465), the
lesser of actual and expected at full weight (0.481), and half of expected YAC even when
the actual was lower (0.483). They lifted screen and dump-off games too much.

**Test game: Burrow vs TEN and Maye at MIA, 2026 week 8.**

| | v2.5 | v2.6 | v2.7 |
|---|---|---|---|
| Maye | 83.3 | 80.1 | 78.0 |
| Burrow | 78.6 | 76.7 | 78.0 |

Expected YAC is now ingested with the plays (`xyac_mean_yardage`).

## 16. Tested and not adopted: C and D per drive instead of per dropback (November 2026)

**The idea.** C (scoring credit) and D (turnover/sack cost) are divided by dropbacks, so a
high-volume passer needs more scoring to earn the same C, and each of his turnovers costs
less in D. The alternative was to divide by the drives he played (median 10 per start, about
3.3 dropbacks per drive).

**Results.** Per drive is a different unit (about 3x per dropback), so for a fair comparison
I matched each version's scale to today's average, for testing only. 2006-2025, with
2022-2025 in brackets:

| Version | Consistency QER | Consistency C | Consistency D | Same-game win | Predict EPA | Predict win % | Predict own QER |
|---|---|---|---|---|---|---|---|
| Now: both per dropback | 0.506 (0.492) | 0.468 (0.485) | 0.249 (0.252) | 0.538 (0.513) | 0.499 (0.509) | 0.414 (0.385) | 0.515 (0.496) |
| C per drive | 0.538 (0.479) | 0.544 (0.434) | same | 0.498 (0.479) | 0.494 (0.495) | 0.400 (0.391) | 0.540 (0.490) |
| C per sqrt(dropbacks x drives) | 0.524 (0.487) | 0.509 (0.462) | same | 0.519 (0.498) | 0.498 (0.504) | 0.408 (0.388) | 0.528 (0.493) |
| D per drive | 0.489 (0.499) | same | 0.193 (0.212) | 0.560 (0.533) | 0.493 (0.503) | 0.418 (0.372) | 0.499 (0.488) |

- **C per drive** is more repeatable in older seasons but less in 2022-2025. In both eras it
  tracks winning less and predicts EPA and wins worse. Scoring per drive leans on the
  offense around the QB (run game, number of drives), which repeats because the team
  repeats, not because the QB does.
- **D per drive** makes D less repeatable in both eras.

**Decision:** keep both per dropback. (On the test game, C per drive would have moved Maye
77.6 -> 69.6, with 11 drives on only 23 dropbacks, and Burrow 77.6 -> 78.5.)

## 17. Adopted: drawn pass interference is neutral (QER v2.8, November 2026)

**The change.** A scoring drive's total EPA, which is the denominator of the QB's share in
C, now leaves out drawn defensive pass interference. A DPI neither lowers nor raises his
share.

**Why.**
- **A drawn DPI is logged as a no-play with no passer.** Its EPA (about +1.9 on average)
  counted in the drive's total but never in the QB's numbers, so drawing a deep flag lowered
  his share.
- **Size, 2006-2025:** 3,597 of 46,362 scoring drives (7.8%) include one. The QB's average
  share on them was 0.32; with the DPI left out it's 0.45. That was about 1 QER point per
  drive.
- **Neutral rather than credited,** because the receiver and the defender cause the flag
  too, and neutral doesn't require parsing the play text.

**Backtest** (2006-2025; 2022-2025 in brackets):

| Measure | v2.7 | v2.8 |
|---|---|---|
| Consistency of QER | 0.507 (0.491) | 0.509 (0.493) |
| Consistency of C | 0.467 (0.478) | 0.470 (0.480) |
| Predicting rest-of-season EPA/dropback | 0.498 (0.509) | 0.499 (0.511) |
| Predicting rest-of-season win % | 0.414 (0.382) | 0.415 (0.387) |
| Predicting own rest-of-season QER | 0.514 (0.495) | 0.518 (0.493) |
| Average start | 49.0 | 49.3 |

Only starts with a drawn DPI on a scoring drive change: +0.6 with one, +1.2 with two, +2.0
with three or more. Biggest: Josh Johnson 2025 week 18 (4 DPIs), 44.6 -> 54.8.

## 18. Adopted: garbage time counts half (QER v2.9, November 2026)

**The change.** A dropback taken when the offense's pre-snap win probability is under 5%
or over 95% counts 0.5x in every component: weighted CPOE in A, weighted EPY over weighted
dropbacks in B, weighted costs over weighted dropbacks in D, and in C each scoring drive is
weighted by the win probability when it started. A game decided almost from the start
(under 10 weighted dropbacks) is graded on all its plays. About 16% of dropbacks are in
garbage time, and 58% of starts have at least one.

**Why.** Plays after the game is decided say little about the QB. A trailing QB can pile up
yards against a soft defense protecting a lead, and a leading QB's late mistakes don't
matter much. Plays that built the lead count in full, so QBs who create blowouts aren't
punished.

**Backtest** (2006-2025; 2022-2025 in brackets), against v2.7:

| Measure | Every play equal | Decided plays half (adopted) | Decided plays left out |
|---|---|---|---|
| Consistency of QER | 0.507 (0.491) | 0.501 (0.520) | 0.464 (0.529) |
| QER vs same-game EPA/dropback | 0.876 (0.873) | 0.866 (0.865) | 0.821 (0.821) |
| QER vs winning that game | 0.539 (0.515) | 0.556 (0.531) | 0.560 (0.530) |
| Predicting rest-of-season win % | 0.414 (0.382) | 0.420 (0.385) | 0.420 (0.387) |
| Predicting own rest-of-season QER | 0.514 (0.495) | 0.518 (0.508) | 0.504 (0.508) |
| Typical change per start | | 1.5 (90% within 4.7) | 3.6 (90% within 10.9) |

- QER tracks winning better and predicts future games better in both eras.
- It's much more repeatable in recent seasons, slightly less over 2006-2025 overall.
- It drifts a little from raw EPA, which counts every snap equally.
- QBs in losses drop about 0.8 on average, QBs in wins rise about 0.5.
- Leaving decided plays out entirely was too much: single games swung by up to 60 points
  (Eli Manning 2006 week 3, 60.7 -> 0.0).

**Example.** Derek Carr 2024 week 2 (won 44-19): 13 live dropbacks for 243 yards, CPOE +22,
+20.8 EPA; then 4 dropbacks with the game decided: 0 completions, a sack and an interception
at 100% win probability. Half weight on those 4 moved him from 79.2 to 91.9 (92.3 with
v2.8's DPI rule). I revisited this in v2.11.

On the site, the worked example shows counted dropbacks ("17 dropbacks (15.0 counted)") and
how many came with the game decided. EPY per dropback is per counted dropback; EPA per
dropback stays per actual dropback.

## 19. Performance bands (v2.9, November 2026)

**Source:** every 2006-2025 start with 14+ dropbacks (11,048). Average 49.2, median 49.0,
standard deviation 18.5.

| QER | Band | Share of starts | Team won | Avg EPA/dropback |
|---|---|---|---|---|
| 80+ | Elite | 5.3% | 96% | +0.65 |
| 65-79 | Great | 14.8% | 86% | +0.38 |
| 55-64 | Good | 17.1% | 71% | +0.21 |
| 45-54 | Average | 20.7% | 50% | +0.06 |
| 35-44 | Below average | 19.7% | 32% | -0.09 |
| 20-34 | Bad | 17.0% | 13% | -0.29 |
| 0-19 | Awful | 5.5% | 7% | -0.59 |

Elite is about the top 5% and Awful the bottom 5%. The Average band (45-54) is centered on
the median, and its team wins exactly half the time. Win rate and EPA rise steadily band by
band.

These numbers were from v2.9. Since December 2026 the "What's a good QER?" table on the site
computes the share, win % and EPA for each band from the current version on every update,
so it never goes stale. The bands also show up in the week-card tooltip and the worked
example.

## 20. Adopted: designed screens don't cost the QB yards (QER v2.10, November 2026)

**The change.** A completion caught behind the line of scrimmage counts 0 air yards instead
of negative. The QB still gets half of the lesser of actual and expected YAC. A screen caught
3 yards back that gains 15, with 9 expected YAC, credited him 1.5 yards and now credits 4.5.

**Why.** On a designed screen the QB's job is timing and placement. The ball being thrown
behind the line is the play call, not a loss he caused.

I noticed this on Mahomes at DEN, 2026 week 8: 30/41 for 321 yards, 3 TD, 0 INT, but QER
credited him only 138 of the 321 yards because 12 completions were behind the line. The
targeted check found a real bias. Screen-heavy starts (the top 20% by catches behind the
line, 2006-2025) were graded about 1.0 point below what their EPA predicts, and a
screen-heavy win averaged 58.6 against 60.1 for other wins.

**Recalibration** (standing rule only): B floor 2.87, B ceiling 10.93, C ceiling 1.163.

Targeted check, screen-heavy starts:

| Measure | v2.9 | v2.10 |
|---|---|---|
| Graded vs their EPA | -1.0 | +0.4 |
| Wins: screen-heavy vs other wins | 58.6 vs 60.1 | 59.7 vs 59.4 |
| Match with same-game EPA | 0.845 | 0.854 |
| Match with winning | 0.546 | 0.553 |
| Same two, top 5% most screen-heavy | 0.831 / 0.528 | 0.843 / 0.532 |

Guardrails, all starts:

| Measure | v2.9 | v2.10 |
|---|---|---|
| Consistency 2006-2025 | 0.503 | 0.502 |
| Consistency 2022-2025 | 0.522 | 0.512 (small cost) |
| vs same-game EPA | 0.866 | 0.871 |
| vs winning | 0.556 | 0.564 |
| Predicting win % | 0.421 | 0.422 |

Average start 49.2 -> 48.9. Average change per start 1.2 points; 90% move 2.2 or less. A
failed screen now also counts partly against the QB in C, which is consistent: screens carry
real credit both ways. Mahomes at DEN went 45.3 -> 47.9 (Willis 48.9).

## 21. Adopted: garbage time depends on which side he's on (QER v2.11, November 2026)

**The change.** Weights for plays with the game decided (win probability under 5% or over
95% at the snap):

| | Good plays | Mistakes (interception, sack, his own fumble) |
|---|---|---|
| Way behind | 0.5 | 0.75 |
| Way ahead | 0.75 | 0.75 |

In v2.9-v2.10, every decided-time play counted 0.5 for both sides.

**Why.**
- **Padding comes from a defense protecting a big lead by giving up yards underneath.** It
  mainly helps the trailing QB, so his good plays stay at half.
- **His mistakes still count most of their cost (0.75).** Forced throws while chasing are
  partly the situation, but they're still his.
- **For the leading QB, the defense relaxes some, but his good plays are mostly earned and
  his late mistakes are still bad throws.** Everything counts 0.75.

**How I got there.** Carr 2024 week 2 (section 18) got 90.9 with a late interception and a
sack halved. I tested two alternatives first:
- **Mistakes at full weight when leading.** It cut the overrating of late-mistake games
  while leading (+5.1 vs their EPA, down to +2.8), but at full weight for both sides,
  desperate trailing throws were over-penalized (-1.8).
- **Way-ahead plays in full.** Consistency 0.500 (2022-2025: 0.500) and match with winning
  0.557, both below v2.10.

I set the 0.5/0.75 weights from the football logic above, and they beat both alternatives:

| Measure | v2.10 | v2.11 |
|---|---|---|
| Consistency | 0.502 (0.512) | 0.504 (0.511) |
| vs same-game EPA | 0.871 (0.870) | 0.875 (0.875) |
| vs winning | 0.564 (0.540) | 0.568 (0.544) |
| Predicting win % | 0.422 | 0.423 |
| Predicting own QER | 0.522 (0.479) | 0.522 (0.478) |
| Average start | 48.9 | 48.5 |

| Game | v2.10 | v2.11 |
|---|---|---|
| Carr 2024 week 2 (INT + sack while up 25) | 90.9 | 83.8 |
| Brady 2012 week 12 (sharp while up 30) | 67.9 | 75.4 |
| Carson Wentz 2025 week 3 (W 48-10) | 60.4 | 66.4 |
| Cousins 2021 week 14 (sloppy while ahead) | 55.8 | 48.5 |
| Bollinger 2008 week 9 (17 dropbacks trailing big) | 34.7 | 22.6 |
| Lamar 2019 week 1 | 100.0 | 100.0 |

The settings are `garbage_weight` (behind, good plays), `garbage_mistake_weight_behind`,
`garbage_weight_leading` and `garbage_mistake_weight_leading`, plus the 5%/95% cutoffs.

## 22. Adopted: roughing the passer is neutral, and the win bonus follows his share of the points (QER v2.12, November 2026)

I looked closely at Rudolph 2026 week 12 (Pittsburgh 27, Denver 5): 9/15 for 142 yards
scored 74.3, fourth that week. The defense scored 14 of the 27 (a fumble return and a
pick-six), and a roughing-the-passer flag added 15 yards to one of his completions. The two
defensive TDs never counted for him, because C only credits drives where his offense had the
ball, but the flag's yards did, and the win bonus treated the win as his.

**Change 1: roughing the passer is neutral in C.** It's the defender's mistake, like drawn
pass interference (section 17), so only the throw's own value counts, for the QB and the
drive alike:
- On a completion with the flag, the penalty yards' part of the EPA comes out: EPA x yards
  gained / (yards gained + penalty yards). Rudolph's 7-yard catch + 15 yards counted +1.71
  EPA; now it's about +0.54.
- A flag that wipes out the play has no passer, so it never counted for the QB, but it
  counted in the drive's total and lowered his share. Now it's left out of the drive.
- A, B and D were never affected, since passing yards don't include penalty yards.
- New raw column: `penalty_yards`.

836 of 11,656 starts (10+ dropbacks) move, 514 up and 322 down, by up to about 6 points
(Cutler 2014 week 3, a 7-yard catch + 15 on a TD drive: 46.3 -> 39.9; D. Carr 2009 week 5, a
wiped-out flag on a TD drive: 60.8 -> 66.6). Guardrails unchanged to within 0.001.

**Change 2: the win bonus follows his share of the team's points.**
- Share = points credited to his scoring drives (the same credit C uses) / points scored.
- A typical winner's share is 0.38 (median of 5,493 wins, 2006-2025).
- Every win keeps at least 1 point, because I think a win should always earn something. The
  rest of the band's bonus scales with share / 0.38 and is full at or above it:
  bonus = 1 + (band bonus - 1) x min(1, share / 0.38).
- The 25/45/65/80 bands don't change.

2,521 of 5,670 wins lose some bonus, 0.5 on average and 2 at most. Wins driven by the defense
or the run game earn less; wins the QB carried keep the full bonus:

| Start | Share | Bonus | QER v2.11 -> v2.12 |
|---|---|---|---|
| Rudolph 2026 week 12 | 0.21 | 4 -> 2.7 | 74.3 -> 68.6 (with change 1) |
| Tagovailoa 2023 week 3 (70-20) | 0.21 | 5 -> 3.2 | 90.7 -> 89.0 |
| Caleb Williams 2024 week 1 (defensive and special-teams TDs) | 0.00 | 1 -> 1 | 18.0 -> 18.0 |
| Burrow 2026 week 12 | 0.75 | 4 -> 4 | 72.2 -> 72.2 |

**Backtest** (2006-2025, 10+ dropbacks; 2022-2025 in brackets). I rebuilt my backtest script
for this version, so its v2.11 baseline differs slightly from section 21's. Compare within
this table only.

| Measure | v2.11 | Change 1 | v2.12 (both, floor 1) | Both, no floor |
|---|---|---|---|---|
| Consistency | 0.506 (0.476) | 0.505 (0.475) | 0.505 (0.473) | 0.504 (0.471) |
| vs same-game EPA | 0.875 | 0.874 | 0.874 | 0.873 |
| vs winning | 0.560 (0.534) | 0.560 (0.534) | 0.554 (0.529) | 0.550 (0.524) |
| Predicting win % / EPA / own QER | 0.381 / 0.463 / 0.503 | 0.381 / 0.464 / 0.503 | 0.380 / 0.463 / 0.503 | 0.379 / 0.463 / 0.503 |
| Average start | 49.0 | 49.1 | 49.0 | 48.9 |

The drop in match with winning is mechanical: the bonus is a win switch, so giving some
winners less can only make QER track wins a little less. I decided the football logic (a win
carried by others isn't his) was worth that cost, and the floor of 1 cuts it by about 40%.
Scaling by share directly, with no 0.38 reference, cost more (vs winning 0.527).

One edge case: a reliever, or a starter who left early, has a smaller share of the final
score by definition (Barkley 2020 week 17, 13 dropbacks in relief: bonus 4 -> 1.9, QER 71.6
-> 69.6).

The settings are `rtp_rule`, `bonus_share_ref` and `bonus_floor`.

## 23. Adopted: goal-line runs and shovel passes count like a handoff (QER v2.13, December 2026)

Inside the 5, a lot of QBs just hand off. A QB who keeps it himself (a sneak or a push) was
getting scoring credit for a play call, and Josh Allen does this more than anyone (33 short
rushing TDs since 2024). QER doesn't count TDs, only each play's EPA, so a 1-yard TD adds
little (about +1.3 EPA on average), but it was still enough to lift his share of the drive.
Compared with a handoff on the same play, the QB's credit on those drives was 3.45 points vs
2.34.

**The rule.** Inside the opponent's 5 (`yardline_100` <= 5, a new raw column), a designed QB
run (`play_type` run, not a scramble) and a pass caught at or behind the line (air yards <= 0)
stay in the drive's EPA but not in the QB's share, as if he'd handed off. Scrambles still
count as his. Only C is affected; A, B, D and the box score don't change. It works both ways:
a failed sneak doesn't cost him anymore either.

1,715 of 11,294 starts (2006-2025, 10+ dropbacks) move, 1,252 down and 463 up, by at most
12.5 points (Vick 2006 week 2):

| Game | v2.12 | v2.13 | Why |
|---|---|---|---|
| Allen 2025 week 8 | 53.7 | 43.8 | Two 1-yard TD runs |
| Mahomes 2018 week 1 | 75.5 | 65.8 | Two shovel TDs from the 1 |
| Hurts 2022 week 11 | 51.1 | 58.7 | Two failed sneaks no longer count against him |

Over full seasons the effect is small: Allen 2025 56.1 -> 54.8 and 2026 58.9 -> 58.3, Hurts
2025 54.6 -> 53.8, Lamar Jackson and Burrow unchanged.

| Measure | v2.12 | v2.13 |
|---|---|---|
| Consistency | 0.505 (0.473) | 0.508 (0.475) |
| vs same-game EPA | 0.874 | 0.873 |
| vs winning | 0.554 (0.529) | 0.553 (0.527) |
| Predicting win % / EPA / own QER | 0.380 / 0.463 / 0.503 | 0.380 / 0.463 / 0.503 |
| Average start | 48.95 | 48.84 |

Consistency actually improved, so QBs' scores hold steadier from game to game with
goal-line play calls taken out. The settings are `goal_line_rule` and `goal_line_yards`.

## 24. Added: context-adjusted QER (December 2026, context only)

I've watched a lot of Jordan Love games, and his receivers drop a lot of passes. The data
agrees: they led the NFL with 30 drops through 2026 week 15, 6.1% of his attempts against a
4.1% league average. QER treats a drop as an incompletion, like passer rating and QBR do.

Instead of changing QER, I added a **context QER**: what the same formula gives with three
kinds of luck taken out, using FTN's play charting (nflverse `ftn_charting`, 2022 on):

- a **dropped pass** counts as a catch: its air yards plus the expected yards after the
  catch;
- a sack **not charted as the QB's fault** costs nothing (FTN puts about 1 in 6 sacks on the
  QB);
- an **interception-worthy throw** that wasn't picked counts as an interception, at the
  season's median interception EPA.

It's a separate column (`qer_ctx`, plus `drops`, `drop_yds`, `int_worthy_unpicked`,
`qb_fault_sacks` and `sacks_charted`). **The official QER never uses charting,** so it stays
comparable across every season, and `tests/test_context.py` checks that the official QER is
identical with and without charting data. I kept it out of the formula for three reasons:
there's no charting before 2022, it posts a few days after each game, and it's the charters'
judgment rather than a recorded event.

Everyone's context QER is higher than his QER (league +4.2 through 2026 week 15), so the
useful reading is the rank or the gain against the league. Love goes 56.9 -> 61.2 (+4.3): the
drops cost him, but 11 interception-worthy throws also went uncaught, so his luck roughly
evens out and he's 9th either way. Most unlucky: Milton +8.7, Watson +7.0. Luckiest: Purdy
and Stroud +1.8.

Pipeline: `sources.load_ftn` -> raw table `ftn_charting` (by season) -> `qer/context.py`
scores an adjusted copy of the plays with the same settings -> columns joined onto
`qb_games`. On the site it's one line in the game popup and on the QB page, and "Context
QER" in the Rankings metrics (2022 on).

---

## Version summary

| Version | Change | Average start, 2006-2025 |
|---|---|---|
| v2.5 | Scale calibrated on all starts | 48.0 |
| v2.6 | A runs CPOE -23 to +21 | 48.3 |
| v2.7 | Expected YAC replaces the 13-air-yard rule | 49.0 |
| v2.8 | Drawn DPI neutral in scoring share | 49.3 |
| v2.9 | Garbage time counts half | 49.2 |
| v2.10 | Catches behind the line count 0 air yards | 48.9 |
| v2.11 | Garbage time by side: trailing plays 0.5 / mistakes 0.75; leading everything 0.75 | 48.5 |
| v2.12 | Roughing the passer neutral in C; win bonus follows his share of the points (floor 1) | 48.4 |
| v2.13 | Goal-line QB runs and shovel passes count like a handoff in C | 48.3 |

From v2.5 to v2.9 the average start moved 3.5 points, and 90% of starts moved 7.1 or less.
The "QER versions" table on the site's How QER Works page shows the same history.
