import pytest

from app.cohort_engine import CohortEngine


@pytest.fixture(scope="module")
def cohort():
    c = CohortEngine()
    c.load()
    return c


def test_cells_and_scores(cohort):
    d = cohort.cohort()
    assert d["hours"] == 336 and len(d["days"]) == 14 and d["start_local"] == "2026-11-20T00:00"
    assert len(d["bands"]) >= 10
    for b in d["bands"]:
        assert len(b["cells"]) == 336 and set(b["cells"]) <= set("012")
        assert len(b["scores"]) == 336
        assert {"resting_hr", "hrv_ms", "resp_rate", "worn_hours_w1", "worn_hours_w2"} <= set(b["baseline"])


def test_benchmark_keys(cohort):
    b = cohort.benchmark
    for k in ("n_pairs", "detection_rate", "mean_precision", "mean_recall", "median_latency_h", "roc_auc",
              "clean_false_alarm_rate", "false_windows_per_band_week", "threshold", "method"):
        assert k in b
    assert b["n_pairs"] > 0 and 0.5 <= b["roc_auc"] <= 1.0


def test_simulate_swap_shape(cohort):
    r = cohort.simulate_swap(seed=1)
    assert len(r["cells_a"]) == 336 and set(r["cells_a"]) <= set("012" "34")
    w = r["window"]
    assert w["end_index"] - w["start_index"] == 12 and w["start_index"] >= 168
    assert set(r["metrics"]) == {"precision", "recall", "detected", "latency_h", "swapped_worn_hours",
                                 "false_alarm_hours"}
    assert 6 <= len(r["report"]["lines"]) <= 10 and r["report"]["title"]
    assert r["band_a"] != r["band_b"] and len(r["scores_a"]) == 336 and "benchmark" in r
    assert all(a["start_index"] < a["end_index"] for a in r["anomaly_windows"])


def test_simulate_swap_deterministic_and_validation(cohort):
    assert cohort.simulate_swap(seed=5) == cohort.simulate_swap(seed=5)
    with pytest.raises(ValueError):
        cohort.simulate_swap(band_a="nope")
    with pytest.raises(ValueError):
        cohort.simulate_swap(band_a="u01", band_b="u01")
    with pytest.raises(ValueError):
        cohort.simulate_swap(band_a="u01", band_b="u02", start_index=10)
