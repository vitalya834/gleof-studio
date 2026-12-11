"""M8. Контроль качества: таймлайн, синхрон губ, рот закрыт в паузах, замёрзшие/чёрные кадры, контактный лист, отчёт."""
from __future__ import annotations

import html
import re
from pathlib import Path

import numpy as np

from .audio import sing_spans
from .board import project_range, validate
from .core import Project, ffmpeg_bin, read_json, run, write_json

OPEN = {"X": 0.0, "A": 0.0, "B": 0.25, "C": 0.6, "D": 1.0, "E": 0.65, "F": 0.35, "G": 0.2, "H": 0.5}


def cues_to_frames(cues: list[dict], f0: int, n: int, fps: int) -> list[str]:
    out = []
    j = 0
    cues = sorted(cues, key=lambda c: c["start"])
    for k in range(n):
        t = (f0 + k) / fps
        while j < len(cues) and cues[j]["end"] <= t:
            j += 1
        out.append(cues[j]["value"] if j < len(cues) and cues[j]["start"] <= t < cues[j]["end"] else "X")
    return out


def best_lag(a: np.ndarray, b: np.ndarray, max_lag: int = 8) -> tuple[int, float]:
    """Сдвиг (в кадрах), при котором ряд a лучше всего совпадает с b. >0 — a опаздывает."""
    a = (a - a.mean()) / (a.std() + 1e-9)
    b = (b - b.mean()) / (b.std() + 1e-9)
    best = (0, -2.0)
    for lag in range(-max_lag, max_lag + 1):
        if lag >= 0:
            x, y = a[lag:], b[: len(b) - lag]
        else:
            x, y = a[: len(a) + lag], b[-lag:]
        if len(x) < 10:
            continue
        r = float(np.mean(x * y))
        if r > best[1]:
            best = (lag, r)
    return best


def check_lipsync(project: Project, shots: list[dict], fps: int) -> tuple[list[dict], dict]:
    issues, stats = [], {}
    vis = read_json(project.p("audio", "visemes.json"), []) or []
    env = read_json(project.p("audio", "envelope.json"), {}) or {}
    words = read_json(project.p("audio", "words.json"), []) or []
    ev = np.array(env.get("values", []), dtype=float)
    rendered_all, expected_all, env_all, sing_all = [], [], [], []
    for s in shots:
        log = read_json(project.p("renders", "shots", f"{s['id']}.mouth.json"))
        if not log:
            continue
        f0, rv = log["start_frame"], log["visemes"]
        exp = cues_to_frames(vis, f0, len(rv), fps)
        # 1) движок нарисовал тот рот, что в визем-треке (сдвиг рендера)
        ra, ea_ = np.array([OPEN[v] for v in rv]), np.array([OPEN[v] for v in exp])
        mism = sum(1 for a, b in zip(rv, exp) if a != b)
        # при полном совпадении или «немом» кадре сдвиг = 0 (корреляция по константе бессмысленна)
        lag = 0 if mism == 0 or ra.std() < 1e-6 or ea_.std() < 1e-6 else best_lag(ra, ea_, 6)[0]
        if abs(lag) > 2 or mism > 0.05 * len(rv):
            issues.append({"level": "critical", "t": f0 / fps, "shot": s["id"],
                           "msg": f"рот в рендере расходится с визем-треком: сдвиг {lag} кадр., несовпадений {mism}"})
        rendered_all += rv
        expected_all += exp
        e = ev[f0: f0 + len(rv)] if len(ev) else np.zeros(len(rv))
        e = np.pad(e, (0, len(rv) - len(e)))
        env_all += e.tolist()
        sing = np.zeros(len(rv), dtype=bool)
        for ws, we in sing_spans(words, "hero"):
            a, b = int(ws * fps) - f0, int(np.ceil(we * fps)) - f0
            sing[max(0, a): max(0, min(len(rv), b + 1))] = True
        sing_all += sing.tolist()
        # 2) рот закрыт, когда герой молчит
        open_silent = [k for k, v in enumerate(rv) if OPEN[v] > 0.2 and e[k] < 0.04 and not sing[k]]
        if len(open_silent) > max(3, 0.02 * len(rv)):
            k = open_silent[0]
            issues.append({"level": "critical", "t": (f0 + k) / fps, "shot": s["id"],
                           "msg": f"рот открыт в паузе вокала: {len(open_silent)} кадр."})
    if rendered_all:
        r = np.array([OPEN[v] for v in rendered_all])
        lag, corr = best_lag(r, np.array(env_all), 8)
        stats = {"frames": len(r), "lag_vs_vocal_frames": lag, "corr": round(corr, 3),
                 "render_vs_track_mismatch": sum(1 for a, b in zip(rendered_all, expected_all) if a != b)}
        if abs(lag) > 2:
            issues.append({"level": "critical", "t": 0, "msg": f"рот смещён относительно вокала на {lag} кадр. (> 2)"})
    return issues, stats


def detect_video(ff: str, video: Path) -> list[dict]:
    res = run([ff, "-hide_banner", "-i", str(video), "-vf",
               "freezedetect=n=0.0005:d=1.5,blackdetect=d=0.5:pix_th=0.08", "-an", "-f", "null", "-"])
    issues = []
    for m in re.finditer(r"freeze_start: ([\d.]+)", res.stderr):
        issues.append({"level": "critical", "t": float(m.group(1)), "msg": "замёрзший кадр (≥1.5 с без движения)"})
    for m in re.finditer(r"black_start:([\d.]+) black_end:([\d.]+)", res.stderr):
        issues.append({"level": "warn", "t": float(m.group(1)), "msg": f"чёрный участок до {float(m.group(2)):.2f} с"})
    return issues


def contact_grid(duration: float, max_frames: int = 30, min_every: float = 2.0) -> tuple[float, int, int]:
    """Шаг и сетка так, чтобы кадры заполняли лист без пустых рядов: (каждые N с, колонок, рядов)."""
    every = max(min_every, duration / max_frames)
    n = max(1, int(duration // every))
    # колонок 3–6: меньше всего пустых клеток в последнем ряду, при равенстве — шире
    cols = min(range(min(3, n), min(6, n) + 1), key=lambda c: ((-(-n // c)) * c - n, -c))
    rows = -(-n // cols)
    return every, cols, rows


def contact_sheet(ff: str, video: Path, out: Path, duration: float) -> None:
    every, cols, rows = contact_grid(duration)
    # первый кадр — в середине первого шага, а не на склейке
    run([ff, "-y", "-ss", f"{every / 2:.2f}", "-i", str(video), "-vf",
         f"fps=1/{every:.4f},scale=384:-1,tile={cols}x{rows}:padding=6:color=0x222222",
         "-frames:v", "1", "-update", "1", str(out)])


def thumb(ff: str, video: Path, t: float, out: Path) -> None:
    run([ff, "-y", "-ss", f"{max(0, t):.2f}", "-i", str(video), "-frames:v", "1", "-vf", "scale=480:-1", str(out)])


def cmd_qc(project: Project, cfg: dict) -> dict:
    ff = ffmpeg_bin(cfg)
    fps = int(cfg.get("fps", 24))
    qdir = project.ensure("qc")
    st = read_json(project.p("audio", "structure.json"), {}) or {}
    shots = read_json(project.p("shots.json"), []) or []
    words = read_json(project.p("audio", "words.json"), []) or []
    rng = project_range(project, st.get("duration", 0))
    issues = validate(shots, words, rng, fps)
    lip_issues, lip_stats = check_lipsync(project, shots, fps)
    issues += lip_issues
    clip = project.p("out", "clip.mp4")
    if clip.exists():
        vid_issues = detect_video(ff, clip)
        for i in vid_issues:
            i["t"] += rng[0]  # время клипа → время песни
        issues += vid_issues
        contact_sheet(ff, clip, qdir / "contact.jpg", rng[1] - rng[0])
        for n, i in enumerate(issues[:20]):
            if i.get("t") is not None and i["level"] == "critical":
                p = qdir / f"issue_{n:02d}.jpg"
                try:
                    thumb(ff, clip, i["t"] - rng[0], p)
                    i["thumb"] = p.name
                except Exception:
                    pass
    else:
        issues.append({"level": "warn", "msg": "нет out/clip.mp4 — проверены только раскадровка и синхрон"})
    report = {"project": project.name, "range": rng, "lipsync": lip_stats, "issues": issues,
              "critical": sum(1 for i in issues if i["level"] == "critical")}
    write_json(qdir / "report.json", report)
    (qdir / "report.html").write_text(_html(report), encoding="utf-8")
    print(f"[M8] QC: критичных {report['critical']}, всего замечаний {len(issues)}; синхрон: {lip_stats}")
    for i in issues:
        print(f"  [{i['level']}] {i.get('t', 0):.2f}s {i['msg']}")
    print(f"  отчёт: {(qdir / 'report.html').relative_to(project.dir)}")
    return report


def _html(r: dict) -> str:
    def row(i: dict) -> str:
        img = '<img src="%s" width=240>' % i["thumb"] if i.get("thumb") else ""
        return (f"<tr class='{i['level']}'><td>{i['level']}</td><td>{i.get('t', 0):.2f}</td>"
                f"<td>{html.escape(i.get('shot', ''))}</td><td>{html.escape(i['msg'])}</td><td>{img}</td></tr>")

    rows = "".join(row(i) for i in r["issues"])
    ok = "<p class='ok'>Критичных ошибок нет ✔</p>" if r["critical"] == 0 else ""
    return f"""<!doctype html><meta charset="utf-8"><title>QC — {html.escape(r['project'])}</title>
<style>body{{font:15px system-ui;margin:24px;background:#14162a;color:#eee}}table{{border-collapse:collapse}}
td{{border:1px solid #333;padding:6px 10px}}.critical td:first-child{{color:#ff6b6b}}.warn td:first-child{{color:#ffcf6b}}
.ok{{color:#7ee787;font-size:18px}}img{{border-radius:6px}}</style>
<h1>QC: {html.escape(r['project'])}</h1><p>Диапазон: {r['range'][0]:.1f}–{r['range'][1]:.1f} с ·
Синхрон губ: {html.escape(str(r['lipsync']))}</p>{ok}
<h2>Замечания ({len(r['issues'])})</h2><table><tr><th>уровень</th><th>t, с</th><th>кадр</th><th>что</th><th>превью</th></tr>{rows}</table>
<h2>Контактный лист</h2><img src="contact.jpg" style="max-width:100%">"""
