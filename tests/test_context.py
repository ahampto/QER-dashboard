"""Context-adjusted QER (FTN charting): a separate column that never changes the official QER."""
import pandas as pd

from qer import db
from qer.pipeline import compute, ingest
from tests.test_pipeline import PLAYS, SEASON, fake_loaders


def _stafford_drop():
    """FTN-style rows: one of Stafford's incompletions charted as a drop."""
    p = PLAYS[(PLAYS.season == SEASON) & (PLAYS.passer_player_name == "M.Stafford")
              & (PLAYS.pass_attempt == 1) & (PLAYS.complete_pass == 0) & (PLAYS.interception == 0)
              & PLAYS.air_yards.notna()].iloc[0]
    return pd.DataFrame([{"season": SEASON, "week": int(p.week), "game_id": p.game_id, "play_id": float(p.play_id),
                          "is_drop": 1, "is_qb_fault_sack": pd.NA, "is_interception_worthy": 0}])


def _run(tmp_path, name, with_ftn):
    eng = db.get_engine(f"sqlite:///{tmp_path / name}")
    loaders = fake_loaders()
    if with_ftn:
        loaders.load_ftn = lambda s: _stafford_drop()
    ingest(eng, [SEASON], loaders=loaders)
    compute(eng, [SEASON])
    return db.read_sql(eng, "SELECT * FROM qb_games WHERE qb_name = 'M.Stafford'").iloc[0]


def test_official_qer_unchanged_and_drop_counted(tmp_path):
    plain = _run(tmp_path, "plain.db", with_ftn=False)
    ctx = _run(tmp_path, "ctx.db", with_ftn=True)
    assert ctx.qer == plain.qer                     # charting never touches the official QER
    assert ctx.drops == 1 and ctx.drop_yds > 0
    assert ctx.qer_ctx > ctx.qer                    # the dropped ball counted as a catch helps him
    assert "qer_ctx" not in plain or pd.isna(plain.get("qer_ctx"))   # no charting, no context column
