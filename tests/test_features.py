"""Play-by-play -> QER inputs, checked against workbook games.

The fixture holds every play from 10 games chosen to cover the edge cases:
spikes (2006 DEN-KC), two-point tries (2006 IND-DEN), intentional grounding
(2017 LA-SEA), a backup QB taking sacks (2023 CLE-DEN), plus 2026 games.
"""
from pathlib import Path

import pandas as pd
import pytest

from qer.features import qb_game_features
from qer.formula import score
from qer.params import QERParams

FIX = Path(__file__).parent / "fixtures"
PLAYS = pd.read_parquet(FIX / "plays_sample.parquet")
WB = pd.read_csv(FIX / "workbook_qer_v2_2.csv")
WB[["game_id", "qb_name"]] = WB.key.str.split("|", expand=True)


WORKBOOK_RULES = QERParams.v2_2()   # original workbook conventions


def _merge(params):
    feats = score(qb_game_features(PLAYS, params), params)
    return WB.merge(feats, on=["game_id", "qb_name"], suffixes=("_wb", ""))


@pytest.fixture(scope="module")
def merged():
    """Scored with the workbook's grounding rule, to compare like with like."""
    return _merge(WORKBOOK_RULES)


def test_all_fixture_games_found(merged):
    expected = WB[WB.game_id.isin(PLAYS.game_id.unique())]
    assert len(merged) == len(expected) == 11   # Romo and P.Manning share one game


@pytest.mark.parametrize("col", ["comp", "att", "yds", "td", "ints"])
def test_box_score(merged, col):
    assert (merged[f"{col}_wb"] == merged[col]).all()


@pytest.mark.parametrize("col", ["epy", "cpoe", "int_cost", "fumble_cost"])
def test_qer_inputs(merged, col):
    pd.testing.assert_series_equal(merged[f"{col}_wb"], merged[col], check_names=False, atol=1e-6)


def test_qer_matches_workbook_where_sacks_are_the_starters(merged):
    same = merged[merged.sacks_wb == merged.sacks]
    assert len(same) == len(merged) - 1
    assert (same.qer_wb == same.qer).all(), same.loc[same.qer_wb != same.qer, ["key", "qer_wb", "qer"]]


def test_backup_sacks_are_not_charged_to_starter(merged):
    """Workbook charged P.Walker's 4 sacks to D.Thompson-Robinson; we don't."""
    row = merged[merged.key == "2023_12_CLE_DEN|D.Thompson-Robinson"].iloc[0]
    assert row.sacks_wb == 4 and row.sacks == 0
    assert row.dropbacks == row.att + row.sacks + row.groundings


def test_grounding_counted_once_by_default():
    """R.Wilson 2017 Wk15: 30 attempts (1 is a grounding) + 7 sacks = 37 dropbacks."""
    default = _merge(QERParams())
    row = default[default.key == "2017_15_LA_SEA|R.Wilson"].iloc[0]
    assert row.groundings == 1 and row.att == 30 and row.sacks == 7
    assert row.dropbacks == 37            # workbook had 38 (grounding counted twice)


def test_workbook_rule_counts_grounding_twice(merged):
    row = merged[merged.key == "2017_15_LA_SEA|R.Wilson"].iloc[0]
    assert row.dropbacks == row.dropbacks_wb == 38


def test_one_row_per_qb_game():
    feats = qb_game_features(PLAYS)
    assert not feats.duplicated(["game_id", "qb_id"]).any()
    assert set(feats.result) <= {"W", "L", "T"}


def _with_extra_play(**kw):
    """The fixture plus one extra fumble play in Stafford's 2026 Wk2 game."""
    base = PLAYS[(PLAYS.game_id == "2026_02_NYG_LA") & (PLAYS.passer_player_name == "M.Stafford")].iloc[[0]].copy()
    fields = dict(play_id=999999, pass_attempt=0, complete_pass=0, sack=0, interception=0, rush_attempt=0,
                  passer_player_id=None, passer_player_name=None, fixed_drive_result="Punt",
                  fumble=1, fumble_lost=0, fumbled_2_player_id=None, aborted_play=1)
    base = base.assign(**(fields | kw))
    plays = pd.concat([PLAYS, base], ignore_index=True)
    row = lambda pl: qb_game_features(pl).set_index("qb_name").loc["M.Stafford"]  # noqa: E731
    return row(PLAYS), row(plays)


def test_center_charged_snap_fumble_does_not_count():
    """Scorer charges the center (like 2024's 'C.Rush Aborted. 56-C.Beebe FUMBLES'): QB untouched."""
    before, after = _with_extra_play(fumbled_1_player_id="00-CENTER", fumble_lost=1, epa=-4.0)
    assert after.fumbles == before.fumbles and after.fumble_cost == before.fumble_cost


def test_recovered_qb_fumble_costs_expected_cost():
    p = QERParams()
    qb = PLAYS[PLAYS.passer_player_name == "M.Stafford"].passer_player_id.iat[0]
    before, after = _with_extra_play(fumbled_1_player_id=qb, fumble_lost=0, epa=-1.0)
    assert after.fumbles == before.fumbles + 1
    assert after.fumble_cost == pytest.approx(before.fumble_cost + p.fumble_expected_cost)


def test_lost_qb_fumble_costs_more_than_recovered():
    qb = PLAYS[PLAYS.passer_player_name == "M.Stafford"].passer_player_id.iat[0]
    _, rec = _with_extra_play(fumbled_1_player_id=qb, fumble_lost=0, epa=-1.0)
    _, lost = _with_extra_play(fumbled_1_player_id=qb, fumble_lost=1, epa=-5.0)
    assert lost.fumble_cost - rec.fumble_cost == pytest.approx(0.5 * 5.0)


def test_expected_yac_rule_v27():
    """v2.7: air yards + half of the lesser of actual and expected YAC, on every completion."""
    import pandas as pd

    from qer.features import _epy_per_play
    from qer.params import QERParams
    pl = pd.DataFrame({  # 4-yd catch, 59 YAC (6 expected) / 12-yd, 30 YAC (5 exp.) / screen -3, 12 YAC (9 exp.)
        "complete_pass": [1, 1, 1, 0], "passing_yards": [63, 42, 9, 0], "yards_after_catch": [59, 30, 12, None],
        "air_yards": [4, 12, -3, 20], "xyac_mean_yardage": [6.0, 5.0, 9.0, None]})
    assert _epy_per_play(pl, QERParams.v2_9()).tolist() == [7.0, 14.5, 1.5, 0.0]
    assert _epy_per_play(pl, QERParams()).tolist() == [7.0, 14.5, 4.5, 0.0]           # v2.10: screen air at 0
    assert _epy_per_play(pl, QERParams.v2_6()).tolist() == [4.0, 12.0, -3.0, 0.0]     # old rule: no short YAC
    no_x = pl.assign(xyac_mean_yardage=None)                                             # missing -> old rule
    assert _epy_per_play(no_x, QERParams.v2_9()).tolist() == [4.0, 12.0, -3.0, 0.0]


def test_drawn_dpi_is_neutral_v28():
    """v2.8: a drawn DPI (no-play, no passer) is left out of the drive's EPA."""
    import pandas as pd

    from qer.features import drive_credits
    from qer.params import QERParams
    base = dict(game_id="g", posteam="AAA", drive=1, qb_spike=0, fixed_drive_result="Touchdown",
                complete_pass=1, passing_yards=10, yards_after_catch=0, air_yards=10, xyac_mean_yardage=None,
                rusher_player_id=None, play_id=1, wp=0.5)
    pl = pd.DataFrame([{**base, "passer_player_id": "QB", "epa": 2.0, "penalty_type": None},
                       {**base, "play_id": 2, "passer_player_id": None, "epa": 2.0, "complete_pass": 0,
                        "passing_yards": 0, "penalty_type": "Defensive Pass Interference"}])
    assert drive_credits(pl, QERParams.v2_7()).share.iat[0] == 0.5    # DPI counted against his share
    assert drive_credits(pl, QERParams()).share.iat[0] == 1.0         # v2.8: neutral


def test_garbage_time_weight_v211():
    """v2.11: trailing big, plays 0.5 and mistakes 0.75; leading big, everything 0.75."""
    import pandas as pd

    from qer.features import _garbage_w
    from qer.params import QERParams
    pl = pd.DataFrame({"wp": [0.5, 0.03, 0.03, 0.97, 0.97, None]})
    mistake = pd.Series([False, False, True, False, True, False])
    assert _garbage_w(pl, QERParams(), mistake).tolist() == [1.0, 0.5, 0.75, 0.75, 0.75, 1.0]
    assert _garbage_w(pl, QERParams.v2_10(), mistake).tolist() == [1.0, 0.5, 0.5, 0.5, 0.5, 1.0]
    assert _garbage_w(pl, QERParams.v2_8(), mistake).tolist() == [1.0] * 6


def test_roughing_the_passer_is_neutral_v212():
    """v2.12: roughing-the-passer yards count for neither the QB nor the drive."""
    import pandas as pd

    from qer.features import drive_credits
    from qer.params import QERParams
    base = dict(game_id="g", posteam="AAA", drive=1, qb_spike=0, fixed_drive_result="Touchdown",
                complete_pass=1, passing_yards=10, yards_gained=10, yards_after_catch=0, air_yards=10,
                xyac_mean_yardage=None, rusher_player_id=None, wp=0.5, penalty_yards=0)
    # his 10-yard catch worth 2.0 EPA; a 5-yard catch + 15 roughing yards worth 2.0; a wiped-out
    # roughing play (no passer) worth 2.0 that a teammate's 2.0-EPA run also sits beside
    pl = pd.DataFrame([{**base, "play_id": 1, "passer_player_id": "QB", "epa": 2.0, "penalty_type": None},
                       {**base, "play_id": 2, "passer_player_id": "QB", "epa": 2.0, "passing_yards": 5,
                        "yards_gained": 5, "penalty_yards": 15, "penalty_type": "Roughing the Passer"},
                       {**base, "play_id": 3, "passer_player_id": None, "epa": 2.0, "complete_pass": 0,
                        "passing_yards": 0, "yards_gained": 0, "penalty_yards": 15,
                        "penalty_type": "Roughing the Passer"}])
    old = drive_credits(pl, QERParams.v2_11()).iloc[0]
    new = drive_credits(pl, QERParams()).iloc[0]
    assert old.qb_pass_epa == 4.0 and old.drive_epa == 6.0            # flag yards counted
    assert new.qb_pass_epa == 2.5 and new.drive_epa == 2.5            # 2.0 + 2.0 x 5/20; wiped play out
    assert new.share == 1.0 and abs(old.share - 2 / 3) < 1e-9


def test_goal_line_runs_and_shovels_count_like_a_handoff_v213():
    """v2.13: inside the 5, a designed QB run or a pass caught behind the line stays in the
    drive's EPA but not in the QB's share; a scramble still counts."""
    import pandas as pd

    from qer.features import drive_credits
    from qer.params import QERParams
    base = dict(game_id="g", posteam="AAA", drive=1, qb_spike=0, fixed_drive_result="Touchdown", penalty_type=None,
                penalty_yards=0, wp=0.5, xyac_mean_yardage=None, yards_after_catch=0, qb_scramble=0)
    pas = dict(play_type="pass", pass_attempt=1, complete_pass=1, rusher_player_id=None, passer_player_id="QB")
    run = dict(play_type="run", pass_attempt=0, complete_pass=0, passer_player_id=None, air_yards=None,
               passing_yards=None, yards_gained=1)
    pl = pd.DataFrame([
        {**base, **pas, "play_id": 1, "yardline_100": 40, "air_yards": 20, "passing_yards": 20,
         "yards_gained": 20, "epa": 2.0},
        {**base, **pas, "play_id": 2, "yardline_100": 3, "air_yards": -2, "passing_yards": 2,
         "yards_gained": 2, "epa": 1.0},
        {**base, **run, "play_id": 3, "yardline_100": 1, "rusher_player_id": "QB", "epa": 1.0},
        {**base, **run, "play_id": 4, "yardline_100": 4, "rusher_player_id": "QB", "qb_scramble": 1, "epa": 1.0}])
    old = drive_credits(pl, QERParams.v2_12()).iloc[0]
    new = drive_credits(pl, QERParams()).iloc[0]
    assert old.drive_epa == new.drive_epa == 5.0                  # the drive keeps every play
    assert old.qb_rush_epa == 2.0 and new.qb_rush_epa == 1.0      # the sneak is out, the scramble stays
    assert new.qb_pass_epa < old.qb_pass_epa                      # the shovel is out
