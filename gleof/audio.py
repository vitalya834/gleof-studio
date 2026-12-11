"""M1. Аудио: структура, вокал, слова с таймкодами, формы рта (визем-трек), огибающая.

Песня никогда не изменяется: читаем копию в память, пишем только производные файлы в audio/.
"""
from __future__ import annotations

import difflib
import sys
import re
import os
import shutil
import subprocess
from pathlib import Path

import numpy as np

from .core import Project, ffmpeg_bin, log_render, read_json, run, write_json

SR = 22050
VOWELS = set("аеёиоуыэюяaeiouy")


# ---------------------------------------------------------------- загрузка

def load_audio(path: Path, sr: int = SR, mono: bool = True) -> tuple[np.ndarray, int]:
    import librosa

    y, sr = librosa.load(str(path), sr=sr, mono=mono)
    return y.astype(np.float32), sr


def _write_wav(path: Path, y: np.ndarray, sr: int) -> None:
    import soundfile as sf

    path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(path), y.T if y.ndim == 2 else y, sr, subtype="PCM_16")


# ---------------------------------------------------------------- структура

def analyze_structure(y: np.ndarray, sr: int) -> dict:
    """Темп, доли, границы частей. Метки частей — догадка (повторяющийся громкий блок = припев)."""
    import librosa

    duration = len(y) / sr
    tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
    tempo = float(np.atleast_1d(tempo)[0])
    if tempo > 165 and len(beat_frames) > 8:  # частая ошибка «удвоенного темпа»
        tempo /= 2
        beat_frames = beat_frames[::2]
    beats = librosa.frames_to_time(beat_frames, sr=sr).round(3).tolist()

    hop = 512
    chroma = librosa.feature.chroma_cqt(y=y, sr=sr, hop_length=hop)
    mfcc = librosa.feature.mfcc(y=y, sr=sr, hop_length=hop, n_mfcc=13)
    feats = np.vstack([librosa.util.normalize(chroma, axis=1), librosa.util.normalize(mfcc, axis=1)])
    # синхронизация по долям сглаживает признаки и делает границы «музыкальными»
    if len(beat_frames) > 8:
        feats = librosa.util.sync(feats, beat_frames, aggregate=np.median)
        frame_times = librosa.frames_to_time(np.concatenate([[0], beat_frames]), sr=sr, hop_length=hop)
    else:
        frame_times = librosa.frames_to_time(np.arange(feats.shape[1]), sr=sr, hop_length=hop)

    k = int(np.clip(round(duration / 22), 2, 14))
    k = min(k, max(2, feats.shape[1] - 1))
    bounds = librosa.segment.agglomerative(feats, k)
    times = sorted({0.0, *[float(frame_times[min(b, len(frame_times) - 1)]) for b in bounds], duration})
    times = [t for i, t in enumerate(times) if i == 0 or t - times[i - 1] > 2.0]
    if times[-1] < duration:
        times[-1] = duration

    ft = frame_times[: feats.shape[1]]

    def seg_feat(a: float, b: float) -> np.ndarray:
        fm = (ft >= a) & (ft < b)
        return feats[:, fm].mean(axis=1) if fm.any() else np.zeros(feats.shape[0])

    # агломеративная кластеризация на всей песне бывает слишком крупной: длинные части дробим вторым проходом
    fine = [times[0]]
    for a, b in zip(times[:-1], times[1:]):
        idx = np.where((ft >= a) & (ft < b))[0]
        if b - a > MAX_SECTION_S and len(idx) > 8:
            kk = int(np.ceil((b - a) / 24))
            sub = librosa.segment.agglomerative(feats[:, idx], kk)
            fine += [float(ft[idx[j]]) for j in sub if j > 0]
        fine.append(b)
    times = sorted(set(fine))
    times = _merge_short(times, seg_feat, MIN_SECTION_S)

    rms = librosa.feature.rms(y=y, hop_length=hop)[0]
    rms_t = librosa.frames_to_time(np.arange(len(rms)), sr=sr, hop_length=hop)
    segs = []
    seg_feats = []
    for a, b in zip(times[:-1], times[1:]):
        m = (rms_t >= a) & (rms_t < b)
        energy = float(rms[m].mean()) if m.any() else 0.0
        seg_feats.append(seg_feat(a, b))
        segs.append({"start": round(a, 3), "end": round(b, 3), "energy": round(energy, 5)})

    # кластеризация частей по похожести → метки
    labels = _label_sections(segs, np.array(seg_feats))
    for s, lab in zip(segs, labels):
        s["label"] = lab
    return {"duration": round(duration, 3), "tempo": round(tempo, 2), "beats": beats, "sections": segs}


MIN_SECTION_S = 4.0
MAX_SECTION_S = 40.0


def _merge_short(times: list[float], seg_feat, min_len: float) -> list[float]:
    """Части короче min_len сливаются с более похожим соседом (по признакам), пока такие есть."""
    times = list(times)
    while len(times) > 2:
        lens = [b - a for a, b in zip(times[:-1], times[1:])]
        i = int(np.argmin(lens))
        if lens[i] >= min_len:
            break
        if i == 0:
            drop = 1  # убрать правую границу первой части
        elif i == len(lens) - 1:
            drop = i  # убрать левую границу последней части
        else:
            f = seg_feat(times[i], times[i + 1])

            def cos(g: np.ndarray) -> float:
                return float(f @ g / (np.linalg.norm(f) * np.linalg.norm(g) + 1e-9))

            left = cos(seg_feat(times[i - 1], times[i]))
            right = cos(seg_feat(times[i + 1], times[i + 2]))
            drop = i if left >= right else i + 1
        times.pop(drop)
    return times


def repeated_word_mask(words: list[dict], n: int = 3, min_gap_s: float = 15.0) -> list[bool]:
    """Слово «повторное», если входит в n-грамму, которая звучит ещё раз не ближе чем через min_gap_s."""
    toks = [_norm(w["word"]) for w in words]
    pos: dict[tuple, list[int]] = {}
    for k in range(len(toks) - n + 1):
        pos.setdefault(tuple(toks[k:k + n]), []).append(k)
    rep = [False] * len(toks)
    for ks in pos.values():
        for k in ks:
            if any(abs(words[k]["start"] - words[j]["start"]) >= min_gap_s for j in ks):
                for m in range(k, k + n):
                    rep[m] = True
    return rep


def relabel_by_words(st: dict, words: list[dict], chorus_share: float = 0.2) -> int:
    """Припев = часть, где большая доля слов повторяется в другом месте песни (по звуку похоже почти всё,
    по тексту — нет). Без слов: intro/outro по краям, бридж в середине. Возвращает число изменённых меток."""
    secs = st.get("sections") or []
    if len(secs) < 3 or not words:
        return 0
    rep = repeated_word_mask(words)
    changed = 0
    for i, s in enumerate(secs):
        idx = [k for k, w in enumerate(words) if s["start"] <= (w["start"] + w["end"]) / 2 < s["end"]]
        share = sum(rep[k] for k in idx) / len(idx) if idx else 0.0
        s["repeat_share"] = round(share, 2)
        if len(idx) < 3:
            lab = "intro" if i == 0 else "outro" if i == len(secs) - 1 else "bridge"
        else:
            lab = "chorus" if share >= chorus_share else "verse"
        if s.get("label") != lab:
            s["label"] = lab
            changed += 1
    st["labels_from"] = "words"
    return changed


def _label_sections(segs: list[dict], F: np.ndarray) -> list[str]:
    n = len(segs)
    if n == 0:
        return []
    if n <= 2:
        return ["verse"] * n
    Fn = F / (np.linalg.norm(F, axis=1, keepdims=True) + 1e-9)
    sim = Fn @ Fn.T
    group = list(range(n))
    for i in range(n):
        for j in range(i):
            if sim[i, j] > 0.97 and group[i] == i:
                group[i] = group[j]
    energies = np.array([s["energy"] for s in segs])
    # группа с повторами и высокой энергией = припев
    best, best_score = None, -1.0
    for g in set(group):
        members = [i for i in range(n) if group[i] == g]
        score = len(members) * float(energies[members].mean())
        if len(members) > 1 and score > best_score:
            best, best_score = g, score
    labels = []
    for i in range(n):
        if best is not None and group[i] == best:
            labels.append("chorus")
        else:
            labels.append("verse")
    if energies[0] < np.median(energies) * 0.8:
        labels[0] = "intro"
    if energies[-1] < np.median(energies) * 0.8:
        labels[-1] = "outro"
    # одиночная непохожая часть во второй половине = бридж
    for i in range(n // 2, n - 1):
        if labels[i] == "verse" and group.count(group[i]) == 1 and labels.count("bridge") == 0 and "chorus" in labels:
            labels[i] = "bridge"
            break
    return labels


# ---------------------------------------------------------------- вокал

def separate_vocals(song: Path, out_dir: Path, method: str, ff: str) -> tuple[Path, str]:
    """Demucs (htdemucs, GPU) если доступен, иначе REPET-SIM (librosa, CPU)."""
    out = out_dir / "vocals.wav"
    if method in ("auto", "demucs") and _has_demucs():
        try:
            tmp = out_dir / "_demucs"
            dev = _device(2500)  # htdemucs на GPU: ~2–2.5 ГБ; меньше — на процессоре, медленнее, но без падения
            print(f"  demucs на {dev}")
            run([sys.executable, "-m", "demucs", "--two-stems=vocals", "-n", "htdemucs", "-d", dev,
                 "-o", str(tmp), str(song)])
            found = next(tmp.rglob("vocals.wav"))
            shutil.move(str(found), out)
            shutil.rmtree(tmp, ignore_errors=True)
            return out, "demucs-htdemucs"
        except Exception as e:
            if method == "demucs":
                raise
            print(f"  demucs не сработал ({e.__class__.__name__}), перехожу на REPET-SIM")
    y, sr = load_audio(song, sr=SR, mono=True)
    v = repet_sim(y, sr)
    _write_wav(out, v, sr)
    return out, "repet-sim"


def _device(need_mb: int) -> str:
    """cuda, если torch видит GPU и свободно не меньше need_mb (правило ТЗ: проверять VRAM до запуска)."""
    from .ai import free_vram_mb

    free = free_vram_mb()
    if free is None or free < need_mb:
        return "cpu"
    try:
        import torch

        return "cuda" if torch.cuda.is_available() else "cpu"
    except Exception:
        return "cuda"


def _has_demucs() -> bool:
    try:
        import demucs  # noqa: F401

        return True
    except Exception:
        return False


def repet_sim(y: np.ndarray, sr: int, chunk_s: float = 45.0) -> np.ndarray:
    """REPET-SIM (Rafii & Pardo 2012) по кускам, чтобы не раздувать память на длинных песнях."""
    import librosa

    n_fft, hop = 2048, 512
    out = np.zeros_like(y)
    chunk = int(chunk_s * sr)
    pad = int(2 * sr)
    # границы кусков; хвост короче 10 с приклеиваем к последнему куску, чтобы не обрабатывать огрызки
    edges = list(range(0, len(y), chunk)) + [len(y)]
    if len(edges) > 2 and edges[-1] - edges[-2] < 10 * sr:
        edges.pop(-2)
    for start, stop in zip(edges[:-1], edges[1:]):
        a, b = max(0, start - pad), min(len(y), stop + pad)
        seg = y[a:b]
        S_full, phase = librosa.magphase(librosa.stft(seg, n_fft=n_fft, hop_length=hop))
        # librosa требует width < (кадров - 1) // 2
        width = int(librosa.time_to_frames(2, sr=sr, hop_length=hop))
        width = min(width, (S_full.shape[1] - 1) // 2 - 1)
        if width < 1:  # меньше ~0.1 с звука: отделять нечего
            out[start:stop] = seg[start - a: start - a + (stop - start)]
            continue
        S_filter = librosa.decompose.nn_filter(S_full, aggregate=np.median, metric="cosine", width=width)
        S_filter = np.minimum(S_full, S_filter)
        mask_v = librosa.util.softmask(S_full - S_filter, 10 * S_filter, power=2)
        S_v = mask_v * S_full
        # ударные просачиваются сквозь REPET: оставляем гармоническую часть (гласные) + немного перкуссии (согласные)
        H, Pc = librosa.decompose.hpss(S_v, margin=2.0)
        v = librosa.istft((H + 0.3 * Pc) * phase, hop_length=hop, length=len(seg))
        # вокал в основном 80 Гц–8 кГц: срезаем низ (бас/бочку)
        v = _highpass(v, sr, 120)
        out[start:stop] = v[start - a: start - a + (stop - start)]
    peak = np.abs(out).max() + 1e-9
    return (out / peak * 0.9).astype(np.float32)


def _highpass(x: np.ndarray, sr: int, hz: float) -> np.ndarray:
    from scipy.signal import butter, sosfiltfilt

    sos = butter(4, hz, btype="highpass", fs=sr, output="sos")
    return sosfiltfilt(sos, x).astype(np.float32)


# ---------------------------------------------------------------- огибающая

def activity_threshold(e: np.ndarray) -> float:
    """Порог «поёт/молчит» от уровня шума: пол (30-й перцентиль) + четверть размаха."""
    floor, top = np.percentile(e, 30), np.percentile(e, 95)
    return float(max(0.08, floor + 0.28 * (top - floor)))


def vocal_envelope(v: np.ndarray, sr: int, fps: int = 24) -> dict:
    hop = int(round(sr / fps))
    n = int(np.ceil(len(v) / hop))
    frames = np.pad(v, (0, n * hop - len(v))).reshape(n, hop)
    rms = np.sqrt((frames ** 2).mean(axis=1))
    ref = np.percentile(rms, 98) + 1e-9
    env = np.clip(rms / ref, 0, 1)
    return {"fps": fps, "values": env.round(4).tolist()}


# ---------------------------------------------------------------- текст песни

def parse_lyrics(text: str) -> list[dict]:
    """Строки песни. «[хор]» / «(хор)» в начале строки = партия хора; [куплет]/[припев] — заголовки, пропускаются."""
    lines = []
    for raw in text.splitlines():
        s = raw.strip()
        if not s:
            continue
        performer = "hero"
        m = re.match(r"^[\[(](хор|choir|chorus|бэк)[\])]\s*(.*)$", s, re.I)
        if m:
            performer, s = "chorus", m.group(2)
        elif re.match(r"^\[.*\]$", s):
            continue
        if s:
            lines.append({"text": s, "performer": performer})
    return lines


def _norm(w: str) -> str:
    return re.sub(r"[^\wё]", "", w.lower().replace("ё", "е"))


def _syllables(w: str) -> int:
    return max(1, sum(ch in VOWELS for ch in w.lower()))


def _cuda_dlls() -> None:
    """ctranslate2 ищет cuBLAS/cuDNN в PATH; на Windows берём их из колеса torch, если он стоит."""
    if os.name != "nt":
        return
    try:
        import importlib.util

        spec = importlib.util.find_spec("torch")
        lib = Path(spec.origin).parent / "lib" if spec and spec.origin else None
        if lib and lib.exists():
            os.add_dll_directory(str(lib))
            os.environ["PATH"] = str(lib) + os.pathsep + os.environ.get("PATH", "")
    except Exception:
        pass


def words_from_whisper(vocals: Path, cfg: dict) -> list[dict] | None:
    try:
        from faster_whisper import WhisperModel
    except Exception:
        return None
    acfg = cfg.get("audio", {})
    name = acfg.get("whisper_model", "small")
    from .ai import free_vram_mb

    _cuda_dlls()
    free = free_vram_mb()
    devices = [("cuda", "float16")] if free is not None and free >= 1500 else []  # small fp16 ≈ 1 ГБ
    devices.append(("cpu", "int8"))
    last = None
    for dev, ct in devices:
        try:
            model = WhisperModel(name, device=dev, compute_type=ct)
            segments, _ = model.transcribe(
                str(vocals), language=acfg.get("language", "ru"), word_timestamps=True, vad_filter=False, beam_size=5
            )
            words = []
            for seg in segments:  # распознавание ленивое: ошибки GPU всплывают здесь
                for w in seg.words or []:
                    words.append({"word": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)})
            print(f"  whisper {name} на {dev}")
            return words
        except Exception as e:
            last = e
            print(f"  whisper на {dev} не сработал ({str(e)[:80]})")
    print(f"  whisper недоступен: {last}")
    return None


def align_to_lyrics(asr: list[dict], lyrics: list[dict]) -> list[dict]:
    """Слова из текста песни получают тайминги распознанных слов (difflib), пропуски интерполируются."""
    lyr = [(li, w) for li, line in enumerate(lyrics) for w in line["text"].split()]
    a = [_norm(w["word"]) for w in asr]
    b = [_norm(w) for _, w in lyr]
    sm = difflib.SequenceMatcher(a=a, b=b, autojunk=False)
    times: list[tuple[float, float] | None] = [None] * len(lyr)
    for blk in sm.get_matching_blocks():
        for k in range(blk.size):
            w = asr[blk.a + k]
            times[blk.b + k] = (w["start"], w["end"])
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "replace" and i2 > i1:
            t0, t1 = asr[i1]["start"], asr[i2 - 1]["end"]
            n = j2 - j1
            for k in range(n):
                times[j1 + k] = times[j1 + k] or (t0 + (t1 - t0) * k / n, t0 + (t1 - t0) * (k + 1) / n)
    _interpolate_gaps(times)
    return [
        {"word": w, "start": round(t[0], 3), "end": round(t[1], 3), "line": li,
         "performer": lyrics[li]["performer"], "approx": False}
        for (li, w), t in zip(lyr, times) if t
    ]


def _interpolate_gaps(times: list) -> None:
    n = len(times)
    i = 0
    while i < n:
        if times[i] is None:
            j = i
            while j < n and times[j] is None:
                j += 1
            t0 = times[i - 1][1] if i > 0 else (times[j][0] - 0.3 * (j - i) if j < n else 0.0)
            t1 = times[j][0] if j < n else t0 + 0.3 * (j - i)
            step = max(0.05, (t1 - t0) / (j - i))
            for k in range(i, j):
                times[k] = (t0 + step * (k - i), t0 + step * (k - i + 1))
            i = j
        else:
            i += 1


def words_from_activity(env: dict, lyrics: list[dict], t0: float = 0.0) -> list[dict]:
    """Запасной путь без Whisper: слова раскладываются по участкам активного вокала пропорционально слогам."""
    vals = np.array(env["values"])
    fps = env["fps"]
    active = vals > activity_threshold(vals)
    segs = []
    i = 0
    while i < len(active):
        if active[i]:
            j = i
            while j < len(active) and (active[j] or (j + 6 < len(active) and active[j:j + 6].any())):
                j += 1
            if (j - i) / fps > 0.25:
                segs.append((i / fps, j / fps))
            i = j
        else:
            i += 1
    if not segs or not lyrics:
        return []
    # фразы: участки, разделённые паузами > 0.7 с; если фраз столько же, сколько строк — строка = фраза
    phrases = [list(segs[0])]
    for a, b in segs[1:]:
        if a - phrases[-1][1] < 0.7:
            phrases[-1][1] = b
        else:
            phrases.append([a, b])
    while len(phrases) > len(lyrics):  # лишние фразы — склеиваем по самой короткой паузе
        gaps = [phrases[i + 1][0] - phrases[i][1] for i in range(len(phrases) - 1)]
        i = int(np.argmin(gaps))
        phrases[i][1] = phrases[i + 1][1]
        del phrases[i + 1]
    out = []
    if len(phrases) == len(lyrics):
        for li, ((a, b), line) in enumerate(zip(phrases, lyrics)):
            sub = [(x, y) for x, y in segs if x >= a - 1e-6 and y <= b + 1e-6] or [(a, b)]
            out += _spread(line["text"].split(), sub, li, line["performer"], t0)
        return out
    allw = [(li, w) for li, line in enumerate(lyrics) for w in line["text"].split()]
    spread = _spread([w for _, w in allw], segs, 0, "hero", t0)
    return [{**x, "line": li, "performer": lyrics[li]["performer"]} for x, (li, _) in zip(spread, allw)]


def _spread(words: list[str], segs: list[tuple[float, float]], line: int, performer: str, t0: float) -> list[dict]:
    """Слова по участкам активного вокала пропорционально числу слогов."""
    total = sum(b - a for a, b in segs)
    syl = np.array([_syllables(w) for w in words], dtype=float)
    cum = np.concatenate([[0], np.cumsum(syl)]) / syl.sum() * total

    def at(x: float) -> float:
        acc = 0.0
        for a, b in segs:
            if x <= acc + (b - a) + 1e-9:
                return a + (x - acc)
            acc += b - a
        return segs[-1][1]

    return [{"word": w, "start": round(at(cum[k]) + t0, 3), "end": round(at(cum[k + 1]) + t0, 3), "line": line,
             "performer": performer, "approx": True} for k, w in enumerate(words)]


# ---------------------------------------------------------------- визем-трек

def find_rhubarb(cfg: dict) -> str | None:
    from .core import ROOT

    p = os.environ.get("GLEOF_RHUBARB") or (cfg.get("paths") or {}).get("rhubarb")
    cands = [p] if p else []
    cands += [str(f) for f in (ROOT / "tools" / "bin").rglob("rhubarb.exe")] if (ROOT / "tools" / "bin").exists() else []
    cands.append(shutil.which("rhubarb") or "")
    for c in cands:
        if c and Path(c).exists():
            return c
    return None


def visemes_rhubarb(rhubarb: str, wav: Path, dialog: str | None, workdir: Path) -> list[dict]:
    out = workdir / "_rhubarb.json"
    cmd = [rhubarb, "-r", "phonetic", "-f", "json", "--extendedShapes", "GHX", "-o", str(out)]
    if dialog:
        d = workdir / "_dialog.txt"
        d.write_text(dialog, encoding="utf-8")
        cmd += ["-d", str(d)]
    cmd.append(str(wav))
    subprocess.run(cmd, check=True, capture_output=True)
    data = read_json(out)
    out.unlink(missing_ok=True)
    return [{"start": c["start"], "end": c["end"], "value": c["value"]} for c in data["mouthCues"]]


def visemes_heuristic(v: np.ndarray, sr: int, words: list[dict] | None, fps: int = 24) -> list[dict]:
    """Запасной визем-трек без Rhubarb: громкость + спектр по кадрам 1/24 с.

    Тихо → X (рот закрыт). Громкая гласная → D/C, низкие форманты → E/F (округлые),
    шипящие/свистящие → B, атака после паузы → A (смыкание губ).
    """
    import librosa

    hop = int(round(sr / fps))
    rms = librosa.feature.rms(y=v, frame_length=hop * 2, hop_length=hop, center=True)[0]
    cent = librosa.feature.spectral_centroid(y=v, sr=sr, n_fft=2048, hop_length=hop)[0]
    flat = librosa.feature.spectral_flatness(y=v, n_fft=2048, hop_length=hop)[0]
    n = min(len(rms), len(cent), len(flat))
    rms, cent, flat = rms[:n], cent[:n], flat[:n]
    ref = np.percentile(rms, 98) + 1e-9
    e = np.clip(rms / ref, 0, 1)

    in_word = np.zeros(n, dtype=bool)
    if words:
        for a, b in sing_spans(words, "hero"):
            in_word[max(0, int(a * fps) - 1): int(np.ceil(b * fps)) + 2] = True
    else:
        in_word[:] = True

    thr = activity_threshold(e)
    active = (e >= thr) & in_word
    if active.sum() < 4:
        return _merge_cues(["X"] * n, fps)
    # относительные шкалы по активным кадрам: громкость → раскрытие, центроид → округлость
    ea, ca = e[active], cent[active]
    e_hi, e_mid = np.percentile(ea, 70), np.percentile(ea, 35)
    c_lo, c_hi = np.percentile(ca, 30), np.percentile(ca, 75)
    # слоги: локальные минимумы сглаженной громкости = смычки между гласными
    valley = np.zeros(n, dtype=bool)
    for i in range(1, n - 1):
        if e[i] < e[i - 1] and e[i] <= e[i + 1] and e[i] < 0.9 * max(e[max(0, i - 3): i + 4]):
            valley[i] = True
    shapes = []
    for i in range(n):
        if not active[i]:
            shapes.append("X")
        elif flat[i] > 0.3 and cent[i] > c_hi:
            shapes.append("B")  # шипящие/свистящие — зубы
        elif valley[i]:
            shapes.append("A" if e[i] < e_mid else "B")  # смычка между слогами
        elif e[i] >= e_hi:
            shapes.append("E" if cent[i] < c_lo else "D")
        elif e[i] >= e_mid:
            shapes.append("F" if cent[i] < c_lo else ("C" if cent[i] < c_hi else "H"))
        else:
            shapes.append("B" if cent[i] >= c_lo else "G")
    # смыкание губ на атаках после тишины
    for i in range(3, n):
        if shapes[i] != "X" and shapes[i - 1] == "X" and shapes[i - 2] == "X" and shapes[i - 3] == "X" and i + 1 < n:
            shapes[i] = "A"
    # минимальная длительность формы — 2 кадра (без дрожи); по исходным соседям, без каскада
    src = list(shapes)
    for i in range(1, n - 1):
        if (src[i] != src[i - 1] and src[i] != src[i + 1] and src[i] not in ("A", "X")
                and not valley[i] and src[i - 1] != "X"):
            shapes[i] = src[i - 1]
    return _merge_cues(shapes, fps)


def sing_spans(words: list[dict], performer: str = "hero", gap: float = 0.35) -> list[tuple[float, float]]:
    """Участки, где герой поёт: слова, склеенные через короткие паузы; для примерных слов — строки целиком."""
    ws = sorted((w for w in words if w.get("performer", "hero") == performer), key=lambda w: w["start"])
    spans: list[list[float]] = []
    for w in ws:
        same_line = spans and w.get("approx") and w.get("line") is not None and w.get("line") == spans[-1][2]
        if spans and (w["start"] - spans[-1][1] < gap or same_line):
            spans[-1][1] = max(spans[-1][1], w["end"])
        else:
            spans.append([w["start"], w["end"], w.get("line")])
    return [(a, b) for a, b, _ in spans]


def _merge_cues(shapes: list[str], fps: int) -> list[dict]:
    cues = []
    for i, s in enumerate(shapes):
        if cues and cues[-1]["value"] == s:
            cues[-1]["end"] = round((i + 1) / fps, 3)
        else:
            cues.append({"start": round(i / fps, 3), "end": round((i + 1) / fps, 3), "value": s})
    return cues


def close_mouth_outside_words(cues: list[dict], words: list[dict], performer: str = "hero", pad: float = 0.08) -> list[dict]:
    """Рот закрыт, когда герой не поёт: всё вне его слов → X."""
    spans = [(a - pad, b + pad) for a, b in sing_spans(words, performer)]
    if not spans:
        return cues
    out = []
    for c in cues:
        mid = (c["start"] + c["end"]) / 2
        inside = any(a <= mid <= b for a, b in spans)
        out.append({**c, "value": c["value"] if inside else "X"})
    merged: list[dict] = []
    for c in out:
        if merged and merged[-1]["value"] == c["value"]:
            merged[-1]["end"] = c["end"]
        else:
            merged.append(dict(c))
    return merged


# ---------------------------------------------------------------- команда

def cmd_audio(project: Project, cfg: dict, steps: list[str] | None = None) -> None:
    acfg = cfg.get("audio", {})
    fps = int(cfg.get("fps", 24))
    ff = ffmpeg_bin(cfg)
    adir = project.ensure("audio")
    song = project.song
    steps = steps or ["structure", "vocals", "words", "visemes"]
    print(f"[M1] {project.name}: {song.name}")

    if "structure" in steps:
        y, sr = load_audio(song)
        st = analyze_structure(y, sr)
        write_json(adir / "structure.json", st)
        print(f"  структура: {st['tempo']} BPM, {len(st['beats'])} долей, части: "
              + " ".join(f"{s['label']}@{s['start']:.0f}" for s in st["sections"]))

    vocals = adir / "vocals.wav"
    if "vocals" in steps or not vocals.exists():
        vocals, method = separate_vocals(song, adir, acfg.get("separator", "auto"), ff)
        print(f"  вокал: {vocals.name} ({method})")
        log_render(project, "audio.vocals", method=method)

    v, sr = load_audio(vocals)
    env = vocal_envelope(v, sr, int(acfg.get("envelope_fps", fps)))
    write_json(adir / "envelope.json", env)

    lyrics_path = project.p("lyrics.txt")
    lyrics = parse_lyrics(lyrics_path.read_text(encoding="utf-8")) if lyrics_path.exists() else []
    words = read_json(adir / "words.json")
    if "words" in steps or words is None:
        asr = words_from_whisper(vocals, cfg)
        if asr is not None and lyrics:
            words, src = align_to_lyrics(asr, lyrics), "faster-whisper+lyrics"
        elif asr is not None:
            words = [{**w, "line": None, "performer": "hero", "approx": False} for w in asr]
            src = "faster-whisper"
        else:
            words, src = words_from_activity(env, lyrics), "vocal-activity (примерно; поставьте faster-whisper)"
        write_json(adir / "words.json", words)
        print(f"  слова: {len(words)} ({src})")
        st_path = adir / "structure.json"
        st = read_json(st_path)
        if st:  # текст слов есть и в примерном режиме (из lyrics.txt)
            n = relabel_by_words(st, words)
            write_json(st_path, st)
            parts = " ".join(f"{x['label']}@{x['start']:.0f}" for x in st["sections"])
            print(f"  части по тексту (изменено меток: {n}): {parts}")

    if "visemes" in steps:
        rb = find_rhubarb(cfg)
        dialog = " ".join(l["text"] for l in lyrics) if lyrics else None
        if rb:
            cues, src = visemes_rhubarb(rb, vocals, dialog, adir), "rhubarb-phonetic"
        else:
            cues, src = visemes_heuristic(v, sr, words, fps), "heuristic (поставьте Rhubarb: tools/get_rhubarb.ps1)"
        if words:
            cues = close_mouth_outside_words(cues, words, "hero")
        write_json(adir / "visemes.json", cues)
        if words and any(w.get("performer") == "chorus" for w in words):
            ch = close_mouth_outside_words(visemes_heuristic(v, sr, None, fps), words, "chorus")
            write_json(adir / "visemes.chorus.json", ch)
        print(f"  виземы: {len(cues)} меток ({src})")
        log_render(project, "audio.visemes", source=src)
