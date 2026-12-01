"""QER scoring must reproduce the QER v2.2 workbook exactly."""
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from qer.formula import component_a, component_c, component_d, passer_rating, score
from qer.params import QERParams

WB = pd.read_csv(Path(__file__).parent / "fixtures" / "workbook_qer_v2_2.csv")


V22 = QERParams.v2_2()


def test_reproduces_all_140_workbook_games():
    scored = score(WB.assign(won=WB.result.str.startswith("W")), V22)
    mismatches = WB.loc[scored.qer != WB.qer, "key"].tolist()
    assert not mismatches, f"QER differs for {mismatches}"


def test_passer_rating_matches_workbook():
    pr = passer_rating(WB.comp, WB.att, WB.yds, WB.td, WB.ints)
    np.testing.assert_allclose(pr, WB.passer_rating, atol=1e-9)


def test_perfect_passer_rating():
    assert passer_rating([20], [20], [400], [5], [0])[0] == 158.3


def test_c_curve_is_continuous_and_capped():
    p = QERParams()
    eps = 1e-9
    assert component_c(p.c_pivot_z - eps, p) == pytest.approx(component_c(p.c_pivot_z + eps, p), abs=1e-6)
    assert component_c(p.c_ceiling_z, p) == p.c_max
    assert component_c(5.0, p) == p.c_max


def test_qer_capped_at_100():
    row = pd.DataFrame([dict(cpoe=40, epy=500, dropbacks=40, int_cost=0, fumble_cost=0,
                             sack_cost=0, credit_z=3, won=True)])
    assert score(row).qer.iat[0] == 100


def test_v23_components_can_reach_their_max():
    p = QERParams()
    assert component_a(21.0, p) == p.a_max                       # v2.6: CPOE +21 earns full A
    assert component_a(-23.0, p) == 0 and abs(component_a(0.0, p) - 23 / 44 * p.a_max) < 1e-9
    assert component_a(10.0, QERParams.v2_5()) == p.a_max         # v2.5: CPOE +10 earned full A
    assert component_d(0, 0, 0, 30, p) == p.d_max                 # clean game earns full D
    assert component_a(10.0, V22) == 1.5 and component_d(0, 0, 0, 30, V22) == 1.5


def test_weights_must_sum_to_100():
    with pytest.raises(ValueError):
        score(WB.head(1).assign(won=True), QERParams(w_a=30))


def test_win_bonus_scales_with_share_of_points_v212():
    """v2.12: every win keeps 1; the rest of the band's bonus scales with his share of the
    team's points relative to a typical winner (0.38), full at or above it."""
    from qer.formula import win_bonus
    p = QERParams()
    raw = np.array([70.0, 70.0, 70.0, 70.0, 20.0, 70.0])            # 70 -> +4 band, 20 -> +1 band
    won = np.array([True, True, True, True, True, False])
    share = np.array([0.0, 0.19, 0.38, 0.75, 0.0, 0.9])
    assert np.allclose(win_bonus(raw, won, p, share), [1.0, 2.5, 4.0, 4.0, 1.0, 0.0])
    assert np.allclose(win_bonus(raw, won, QERParams.v2_11(), share), [4, 4, 4, 4, 1, 0])
    assert np.allclose(win_bonus(raw, won, p, np.full(6, np.nan)), [4, 4, 4, 4, 1, 0])   # unknown -> full
