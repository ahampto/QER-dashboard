# Roadmap

What I'm planning to work on next, roughly in priority order. Formula ideas get tested
before anything changes (see "How I judge a change" in METHOD_NOTES), and every old version
stays reproducible as a preset in `qer/params.py`.

## Next up

- **Stabilization study.** How many dropbacks before a QB's QER average predicts his next
  games better than his baseline? I'll use split-half reliability at different sample sizes
  and find where it reaches 0.5. That number is what the power rating's baseline weight
  (currently 250 dropbacks, set by judgment) should be.
- **Rebuild the live estimate as a proper model comparison.** Right now it's linear
  regression (about 6.5 points of average miss, 6.1 with ESPN's QBR). I want to compare it
  against gradient boosting, validate season by season, and show calibration.
- **Presentation.** A README written for someone seeing the project for the first time, a
  short write-up of the method, and screenshots.

## Formula ideas to test

- **Interception context.** One interception (about 4.4 EPA) costs about 4 QER points
  through D. EPA already makes a deep arm-punt cheaper than a short pick, since it lands like
  a punt, but some picks are desperation (Hail Marys, 4th-and-long, end of half) and some are
  just bad decisions. I want to check whether D needs a rule on top of EPA, in both
  directions: a minimum cost for any interception, and less cost for true desperation
  throws. Josh Allen's cheap pick vs CHI in 2026 week 16 (-1.1 EPA, a deep ball that worked
  like a punt) is a good test case.
- **Opponent adjustment, light and separate.** Game QER should stay a grade against the
  defense actually faced. A separate, deliberately mild opponent-adjusted QER would help
  compare across schedules, shrunk toward zero so a tough defense never turns a poor game
  into a good one. One YAC-specific piece: adjust expected YAC for how well each defense
  tackles.
- **Scoring share by yards in C.** Measure his share of a scoring drive in credited yards
  (his EPY / the drive's yards) instead of filtered EPA, so C doesn't discount YAC a second
  time after B already does.
- **Depth-of-target check in A.** CPOE is largely driven by depth of target, so check
  whether short-passing QBs get easy CPOE. Showing aDOT next to CPOE could help either way.
- **Success rate as a companion stat.** How often a dropback keeps the offense on schedule,
  shown next to QER, not added as a fifth component.
- **Other defensive penalties on completions** (face mask, unnecessary roughness on the
  receiver), handled the same way as roughing the passer in v2.12.
- **A reliever's share of the points** measured only over the time he played, for the win
  bonus. Right now a reliever or a starter who leaves early gets a smaller share by
  definition.
- **The 10 vs 14 dropback thresholds:** probably unify on 14 for "a real start" (METHOD_NOTES
  section 6).

## Done

- v2.6: A recalibrated to CPOE -23 to +21 (section 14).
- v2.7: expected YAC replaced the 13-air-yard rule (section 15).
- v2.8: drawn pass interference neutral (section 17).
- v2.9 and v2.11: garbage-time weighting, then by side (sections 18 and 21).
- v2.10: screens caught behind the line count 0 air yards (section 20).
- v2.12: roughing the passer neutral; win bonus follows his share of the points (section 22).
- v2.13: goal-line QB runs and shovel passes count like a handoff (section 23).
- Context-adjusted QER from FTN charting: drops, QB-fault sacks, interception-worthy throws.
  Context only, never part of the official QER (section 24).
- Tested and kept as is: throwaways in A (section 13) and C/D per drive (section 16).
- Not pursuing: reworking the win bonus around clutch moments. The 25/45/65/80 bands stay.

## Data notes

- **FTN charting** (free on nflverse, 2022 on) has drops, catchable balls, QB-fault sacks,
  interception-worthy throws, throwaways, screens, play action, out of pocket and QB sneaks.
  None of these can be learned from play-by-play (METHOD_NOTES section 13).
- **Timing:** charting for Sunday games has been arriving around Thursday, a little later
  for Thursday and holiday games. That's why I only use it for the context QER.
- **The `is_qb_sneak` flag** could make the v2.13 goal-line rule more precise from 2022 on,
  but play type plus scramble works for every season, so I'm keeping the play-by-play
  version.

## Models

- **Live estimate:** see "Next up." Later step: compute EPA live from ESPN's play-by-play
  (down, distance, field position) with an open expected-points model. CPOE stays hard
  without live air yards.
- **Estimates for seasons before 2006.**

## Site ideas

- Performance band labels on the site. I'd like Elite to start at 85+ (about the top 3%);
  the other cutoffs still need deciding from real games and the distribution.
- A tag for average depth of target.
- A live QER that updates play by play during games.
- Option to mark the Super Bowl winner's QB in gold on the Week page even when the loser had
  the higher QER.
- Compare more than two QBs at once.
- News feed.
- A simulation game using players with 1999+ data, last.

## Test games I re-run

Whenever I test a formula change, I re-run these and check that they move the way the
football says they should:

- **Mahomes at DEN, 2026 week 8 (L 24-28).** 30/41, 321 yards, 3 TD, 0 INT, but 22 of 30
  completions were within 5 yards of the line (12 behind it). Only 74 air yards; receivers
  added 247 YAC, 69 above expected. This led to v2.10.
- **Carr at DAL, 2024 week 2 (W 44-19).** Outstanding while the game was live, then a sack
  and an interception with the game decided. This led to v2.11.
- **Burrow vs TEN and Maye at MIA, 2026 week 8.** Two very different games that tied at 78.0
  under v2.7: Burrow with volume (51 dropbacks, 462 yards, 5 TD, 3 deep INTs), Maye
  efficient and clean (23 dropbacks).
- **Rudolph vs DEN, 2026 week 12.** A low-volume win where the defense scored 14 of 27. This
  led to v2.12.
- **Allen's goal-line games, 2025 week 8.** Two 1-yard TD runs. This led to v2.13.
- **Milton vs SEA, 2026 week 15.** A 73-yard TD that was 7 air yards and 66 after the catch:
  QER credits him for about 9 yards of it, which is the YAC rule working as intended.

## Reading list

- **When Does DVOA Stabilize?** (theanalyticssay.substack.com)
  - Team offense DVOA reaches about 50% of its final-season signal around week 4 and about
    70% around weeks 7-8. Defense lags (weeks 6-10).
  - Prior-year DVOA explains about 20-25% and is overtaken by in-season data around weeks
    3-4. Blending a prior with current results works best early.
  - For QER: this supports how the power rating starts from last season and fades. My
    stabilization study should measure the same thing for QER.
- **NFL Advanced Stats** (SumerSports)
  - EPA is "yards with context" and works best for units and teams. As an individual QB
    stat it gives odd rankings (it would rank the 2022 and 2023 MVPs 13th-14th), because
    public play-by-play can't split credit between the QB, receivers, line and play design.
  - CPOE is largely driven by depth of target, so read it next to aDOT.
  - For QER: it backs splitting credit (YAC filter, expected YAC, drive share) instead of
    using raw EPA, and it's why the depth-of-target check is on my list.
