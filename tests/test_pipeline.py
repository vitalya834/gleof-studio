"""Тесты модулей на коротком синтетическом фрагменте (без настоящей песни и без сети)."""
import numpy as np
import pytest

from gleof import audio, board, qc

SR = 22050


def synth(seconds=12.0, bpm=100, vocal_spans=((2.0, 4.0), (6.0, 8.0))):
    t = np.arange(int(seconds * SR)) / SR
    y = np.zeros_like(t)
    beat = 60 / bpm
    for k in range(int(seconds / beat)):
        i = int(k * beat * SR)
        L = int(0.2 * SR)
        tt = np.arange(L) / SR
        y[i:i + L] += (np.sin(2 * np.pi * 60 * tt) * np.exp(-tt * 12))[: len(y) - i]
    v = np.zeros_like(t)
    for a, b in vocal_spans:
        m = (t >= a) & (t < b)
        syl = 0.5 + 0.5 * np.sin(2 * np.pi * 4 * t[m]) ** 2  # 4 слога в секунду
        v[m] = (np.sin(2 * np.pi * 220 * t[m]) + 0.5 * np.sin(2 * np.pi * 880 * t[m])) * syl
    return (0.5 * y + 0.4 * v).astype(np.float32), v.astype(np.float32)


def test_structure_tempo_and_sections():
    y, _ = synth(30.0)
    st = audio.analyze_structure(y, SR)
    assert 90 <= st["tempo"] <= 110
    assert st["sections"][0]["start"] == 0.0 and st["sections"][-1]["end"] == pytest.approx(30.0, abs=0.1)


def test_visemes_closed_in_silence_open_in_vocal():
    _, v = synth()
    words = [{"word": "ла", "start": 2.0, "end": 4.0, "performer": "hero"},
             {"word": "ла", "start": 6.0, "end": 8.0, "performer": "hero"}]
    cues = audio.close_mouth_outside_words(audio.visemes_heuristic(v, SR, words, 24), words)
    at = lambda t: next(c["value"] for c in cues if c["start"] <= t < c["end"])
    assert at(1.0) == "X" and at(5.0) == "X" and at(10.0) == "X"
    opened = [c for c in cues if c["value"] not in "XA" and 2.0 <= c["start"] < 4.0]
    assert opened, "в вокале рот должен открываться"


def test_align_to_lyrics_takes_asr_timing():
    lyr = audio.parse_lyrics("[куплет]\nСнег идёт\n(хор) Мурино")
    asr = [{"word": "снег", "start": 1.0, "end": 1.4}, {"word": "идет", "start": 1.5, "end": 2.0},
           {"word": "мурина", "start": 3.0, "end": 3.6}]
    w = audio.align_to_lyrics(asr, lyr)
    assert [x["word"] for x in w] == ["Снег", "идёт", "Мурино"]
    assert w[1]["start"] == 1.5 and w[2]["performer"] == "chorus"


def test_board_draft_covers_range_without_gaps():
    st = {"duration": 30, "beats": list(np.arange(0, 30, 0.6)),
          "sections": [{"start": 0, "end": 12, "label": "verse"}, {"start": 12, "end": 30, "label": "chorus"}]}
    words = [{"word": "а", "start": 3, "end": 3.5, "performer": "hero", "line": 0}]
    shots = board.draft_shots(st, words, (5.0, 25.0))
    assert shots[0]["start"] == 5.0 and shots[-1]["end"] == 25.0
    assert board.validate(shots, words, (5.0, 25.0)) == []


def test_board_validate_finds_gap_and_static_and_missing_hero():
    words = [{"word": "а", "start": 1, "end": 1.5, "performer": "hero"}]
    shots = [{"id": "a", "start": 0, "end": 2, "cast": [], "camera": {"type": "static"}, "action": "", "mode": "puppet"},
             {"id": "b", "start": 3, "end": 5, "cast": ["gleof"], "camera": {"type": "push"}, "action": "sing", "mode": "puppet"}]
    msgs = " ".join(i["msg"] for i in board.validate(shots, words, (0, 5)))
    assert "дыра" in msgs and "статичный" in msgs and "нет в кадре" in msgs


def test_qc_lag_detection():
    rng = np.random.default_rng(0)
    a = rng.random(200)
    b = np.roll(a, 3)
    assert qc.best_lag(b, a, 8)[0] == 3


@pytest.mark.parametrize("seconds", [0.05, 1.0, 7.89, 15.0, 52.9])
def test_repet_sim_any_length(seconds):
    # 7.89 с ≈ 340 кадров STFT: раньше width упирался в предел librosa и отделение падало
    y = np.random.default_rng(0).standard_normal(int(seconds * SR)).astype(np.float32) * 0.1
    v = audio.repet_sim(y, SR)
    assert v.shape == y.shape and np.isfinite(v).all()


def test_short_sections_are_merged():
    times = [0.0, 20.0, 22.0, 40.0, 41.5, 60.0]  # части 2 с и 1.5 с
    # признаки части берутся по её началу: 20–22 звучит как 22–40, а не как 0–20
    feats = {20.0: np.array([0.0, 1.0]), 22.0: np.array([0.0, 1.0]), 40.0: np.array([0.0, 1.0])}

    def seg_feat(a, b):
        return feats.get(a, np.array([1.0, 0.0]))

    out = audio._merge_short(times, seg_feat, 4.0)
    lens = [b - a for a, b in zip(out[:-1], out[1:])]
    assert min(lens) >= 4.0 and out[0] == 0.0 and out[-1] == 60.0
    assert 20.0 in out and 22.0 not in out  # 20–22 слита с похожей правой частью

def test_chorus_from_repeated_words():
    def words_at(t0, text):
        return [{"word": w, "start": t0 + k * 0.5, "end": t0 + k * 0.5 + 0.4} for k, w in enumerate(text.split())]

    chorus = "что же ты наделал милый снег идёт опять"
    w = (words_at(10, "по дороге к дому шёл один под фонарём") + words_at(30, chorus)
         + words_at(50, "утром снова двор и лёд и тишина вокруг") + words_at(70, chorus))
    st = {"sections": [{"start": s, "end": e, "label": "verse"}
                       for s, e in [(0, 8), (8, 28), (28, 48), (48, 68), (68, 90), (90, 100)]]}
    audio.relabel_by_words(st, w)
    assert [s["label"] for s in st["sections"]] == ["intro", "verse", "chorus", "verse", "chorus", "outro"]


@pytest.mark.parametrize("dur", [5.0, 15.0, 30.0, 271.6])
def test_contact_grid_has_no_empty_rows(dur):
    every, cols, rows = qc.contact_grid(dur)
    n = int(dur // every)
    assert cols * rows >= n and cols * (rows - 1) < n and n <= 30
    assert cols * rows - n <= 2  # почти без пустых клеток
