"""Context-adjusted QER: what the same formula gives once three kinds of luck are taken out,
using FTN's play charting (2022 on).

  * a dropped pass counts as a catch: its air yards plus an average run after the catch
  * a sack the charters did not put on the QB costs nothing (a blocking breakdown)
  * an interception-worthy throw that was not picked counts as an interception, at the
    season's median interception EPA

It is context only. The official QER is computed from the real plays and never uses charting,
so it stays comparable across every season. A game FTN has not charted yet gets no context row.
"""
from __future__ import annotations

import pandas as pd

from .features import qb_game_features
from .formula import score
from .params import DEFAULT_PARAMS, QERParams

FLAGS = ["is_drop", "is_qb_fault_sack", "is_interception_worthy"]
CONTEXT_COLUMNS = ["qer_ctx", "drops", "drop_yds", "int_worthy_unpicked", "qb_fault_sacks", "sacks_charted"]


def adjust_plays(plays: pd.DataFrame, ftn: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Return (adjusted plays, flagged plays) for the games FTN charted."""
    f = ftn[["game_id", "play_id"] + [c for c in FLAGS if c in ftn]].copy()
    f["play_id"] = f["play_id"].astype(float)
    pl = plays[plays.game_id.isin(set(f.game_id))].copy()
    for c in ["xyac_mean_yardage", "air_yards", "yards_after_catch", "cpoe"]:   # older or sample data may lack some
        if c not in pl:
            pl[c] = float("nan")
    pl["play_id"] = pl["play_id"].astype(float)
    pl = pl.merge(f, on=["game_id", "play_id"], how="left")
    flag = lambda c: pd.to_numeric(pl[c], errors="coerce").eq(1) if c in pl else pd.Series(False, index=pl.index)  # noqa: E731
    att = pl.pass_attempt.fillna(0).eq(1)
    drop = flag("is_drop") & att & pl.complete_pass.fillna(0).eq(0)
    sack = pl.sack.fillna(0).eq(1)
    charted_sack = sack & pd.to_numeric(pl.get("is_qb_fault_sack"), errors="coerce").notna()
    not_his = charted_sack & ~flag("is_qb_fault_sack")
    worthy = flag("is_interception_worthy") & att & pl.interception.fillna(0).eq(0)

    adj = pl.copy()
    real = adj.complete_pass.fillna(0).eq(1) & adj.xyac_mean_yardage.notna()
    xyac_fill = adj.loc[real, "xyac_mean_yardage"].median() if real.any() else 5.0
    adj.loc[drop, "complete_pass"] = 1
    adj.loc[drop, "yards_after_catch"] = adj.loc[drop, "xyac_mean_yardage"].fillna(xyac_fill)
    air = adj.loc[drop, "air_yards"].clip(lower=0).fillna(0)
    adj.loc[drop, "passing_yards"] = air + adj.loc[drop, "yards_after_catch"]
    adj.loc[drop, "cpoe"] = adj.loc[drop, "cpoe"] + 100            # a catch instead of a miss on the same throw
    adj.loc[not_his, "epa"] = 0.0
    ints = plays.interception.fillna(0).eq(1)
    int_epa = float(plays.loc[ints, "epa"].median()) if ints.any() else -3.4
    adj.loc[worthy, ["interception", "complete_pass"]] = [1, 0]
    adj.loc[worthy, "epa"] = int_epa

    pl["f_drop"], pl["f_not_his"], pl["f_worthy"], pl["f_charted_sack"] = drop, not_his, worthy, charted_sack
    return adj.drop(columns=[c for c in FLAGS if c in adj]), pl


def context_scores(plays: pd.DataFrame, ftn: pd.DataFrame, p: QERParams = DEFAULT_PARAMS) -> pd.DataFrame:
    """One row per charted QB-game: qer_ctx plus the counts behind it."""
    if ftn is None or ftn.empty:
        return pd.DataFrame(columns=["game_id", "qb_id"] + CONTEXT_COLUMNS)
    adj, pl = adjust_plays(plays, ftn)
    if adj.empty:
        return pd.DataFrame(columns=["game_id", "qb_id"] + CONTEXT_COLUMNS)
    ctx = score(qb_game_features(adj, p), p)[["game_id", "qb_id", "qer"]].rename(columns={"qer": "qer_ctx"})
    by = ["game_id", "passer_player_id"]
    d = pl[pl.f_drop].assign(drop_yds=lambda x: x.air_yards.clip(lower=0).fillna(0) + x.xyac_mean_yardage.fillna(0))
    counts = pd.concat([
        d.groupby(by).size().rename("drops"),
        d.groupby(by).drop_yds.sum().round(0),
        pl[pl.f_worthy].groupby(by).size().rename("int_worthy_unpicked"),
        pl[pl.f_charted_sack & ~pl.f_not_his].groupby(by).size().rename("qb_fault_sacks"),
        pl[pl.f_charted_sack].groupby(by).size().rename("sacks_charted"),
    ], axis=1).reset_index().rename(columns={"passer_player_id": "qb_id"})
    out = ctx.merge(counts, on=["game_id", "qb_id"], how="left")
    for c in CONTEXT_COLUMNS[1:]:
        out[c] = out[c].fillna(0).astype(int)
    return out
