"""M2. Раскадровка: черновик shots.json из структуры и слов, проверка, аниматик.

Режиссёрский текст кадров пишет Claude (навык skills/board); здесь — черновик, проверка и аниматик.
"""
from __future__ import annotations

from pathlib import Path

from .core import Project, ffmpeg_bin, read_json, run, stamp, write_json

HERO = "gleof"
CAMERAS = [
    {"type": "push", "zoom": [1.0, 1.12]},
    {"type": "pan", "x": [-0.06, 0.06], "zoom": [1.08, 1.08]},
    {"type": "drift", "zoom": [1.04, 1.0]},
    {"type": "push", "zoom": [1.1, 1.22], "target": "face"},
]
ACTIONS = {"intro": "idle", "verse": "sing", "chorus": "sing-bounce", "bridge": "sing", "outro": "idle"}
EMOTIONS = {"intro": "calm", "verse": "neutral", "chorus": "joy", "bridge": "sad", "outro": "calm"}


def project_range(project: Project, duration: float) -> tuple[float, float]:
    meta = read_json(project.p("project.json"), {}) or {}
    r = meta.get("range")
    if r:
        return float(r[0]), float(min(r[1], duration))
    return 0.0, duration


def draft_shots(structure: dict, words: list[dict], rng: tuple[float, float], max_len: float = 7.0) -> list[dict]:
    t0, t1 = rng
    beats = [b for b in structure.get("beats", []) if t0 <= b <= t1]
    secs = [s for s in structure["sections"] if s["end"] > t0 and s["start"] < t1]
    cuts: list[tuple[float, float, str]] = []
    for s in secs:
        a, b = max(s["start"], t0), min(s["end"], t1)
        n = max(1, round((b - a) / max_len + 0.49))
        edges = [a + (b - a) * k / n for k in range(n + 1)]
        # прилипание склеек к ближайшей доле — монтаж в ритм
        for k in range(1, n):
            if beats:
                edges[k] = min(beats, key=lambda x: abs(x - edges[k]))
        for k in range(n):
            if edges[k + 1] - edges[k] > 0.5:
                cuts.append((edges[k], edges[k + 1], s["label"]))
    # склейки встык — без дыр
    shots = []
    for i, (a, b, label) in enumerate(cuts):
        a = shots[-1]["end"] if shots else t0
        b = t1 if i == len(cuts) - 1 else b
        ws = [w for w in words if a <= (w["start"] + w["end"]) / 2 < b]
        lyric = " ".join(w["word"] for w in ws)
        singing = any(w.get("performer", "hero") == "hero" for w in ws)
        shots.append({
            "id": f"s{i + 1:02d}",
            "start": round(a, 3),
            "end": round(b, 3),
            "section": label,
            "lyric": lyric,
            "location": "winter-yard",
            "cast": [HERO],
            "action": ACTIONS.get(label, "sing") if singing else "idle",
            "emotion": EMOTIONS.get(label, "neutral"),
            "camera": CAMERAS[i % len(CAMERAS)],
            "mode": "puppet",
            "transition": "cut",
            "notes": "",
        })
    return shots


def validate(shots: list[dict], words: list[dict], rng: tuple[float, float], fps: int = 24) -> list[dict]:
    issues = []
    eps = 1.0 / fps
    shots = sorted(shots, key=lambda s: s["start"])
    if not shots:
        return [{"level": "critical", "msg": "shots.json пуст"}]
    if shots[0]["start"] > rng[0] + eps:
        issues.append({"level": "critical", "t": rng[0], "msg": f"дыра в начале до {shots[0]['start']:.2f} с"})
    if shots[-1]["end"] < rng[1] - eps:
        issues.append({"level": "critical", "t": shots[-1]["end"], "msg": f"дыра в конце после {shots[-1]['end']:.2f} с"})
    for a, b in zip(shots, shots[1:]):
        if b["start"] - a["end"] > eps:
            issues.append({"level": "critical", "t": a["end"], "msg": f"дыра {a['id']}→{b['id']}"})
        elif a["end"] - b["start"] > eps:
            issues.append({"level": "critical", "t": b["start"], "msg": f"наложение {a['id']}/{b['id']}"})
    for s in shots:
        if s["end"] - s["start"] < 0.25:
            issues.append({"level": "warn", "t": s["start"], "msg": f"{s['id']}: слишком короткий кадр"})
        cam = s.get("camera") or {}
        static_cam = cam.get("type") in (None, "static") and s.get("action") in (None, "", "static")
        if static_cam:
            issues.append({"level": "critical", "t": s["start"], "msg": f"{s['id']}: статичный кадр (нет движения камеры и действия)"})
        hero_sings = any(w.get("performer", "hero") == "hero" and s["start"] <= w["start"] < s["end"] for w in words)
        offscreen = "за кадром" in (s.get("notes") or "") or "offscreen" in (s.get("notes") or "")
        if hero_sings and HERO not in s.get("cast", []) and not offscreen:
            issues.append({"level": "critical", "t": s["start"], "msg": f"{s['id']}: герой поёт, но его нет в кадре (пометьте «за кадром»)"})
        if s.get("mode") not in ("puppet", "ai_video", "mixed"):
            issues.append({"level": "warn", "t": s["start"], "msg": f"{s['id']}: неизвестный mode={s.get('mode')}"})
    return issues


def cmd_board(project: Project, cfg: dict, redraft: bool = False, animatic: bool = True) -> list[dict]:
    st = read_json(project.p("audio", "structure.json"))
    words = read_json(project.p("audio", "words.json"), []) or []
    if st is None:
        raise SystemExit("Сначала: gleof audio")
    rng = project_range(project, st["duration"])
    path = project.p("shots.json")
    shots = read_json(path)
    if shots is None or redraft:
        shots = draft_shots(st, words, rng)
        if path.exists():
            stamp(path)
        write_json(path, shots)
        print(f"[M2] черновик раскадровки: {len(shots)} кадров ({rng[0]:.1f}–{rng[1]:.1f} с) → shots.json")
    issues = validate(shots, words, rng, int(cfg.get("fps", 24)))
    for i in issues:
        print(f"  [{i['level']}] {i['msg']}")
    if not issues:
        print("  проверка раскадровки: ок (без дыр, без статичных кадров, герой в кадре на вокале)")
    if animatic:
        out = make_animatic(project, cfg, shots, rng)
        print(f"  аниматик: {out.relative_to(project.dir)}")
    return issues


SECTION_COLORS = {"intro": "0x2b3a55", "verse": "0x3d5a80", "chorus": "0xb23a48", "bridge": "0x6b4e71", "outro": "0x2b3a55"}


def make_animatic(project: Project, cfg: dict, shots: list[dict], rng: tuple[float, float]) -> Path:
    """Кадры-заглушки с подписями + песня — проверить ритм до рендера."""
    ff = ffmpeg_bin(cfg)
    fps = int(cfg.get("fps", 24))
    tmp = project.ensure("renders", "animatic")
    font = "C\\:/Windows/Fonts/arial.ttf"
    parts = []
    for s in shots:
        dur = round(s["end"] * fps) - round(s["start"] * fps)
        if dur <= 0:
            continue
        txt = tmp / f"{s['id']}.txt"
        cam = s.get("camera", {}).get("type", "")
        txt.write_text(f"{s['id']}  [{s.get('section', '')}]  {s['start']:.2f}-{s['end']:.2f}s\n"
                       f"{s.get('action', '')} / {s.get('emotion', '')} / camera: {cam} / {s.get('mode', '')}\n\n"
                       f"{_wrap(s.get('lyric', ''), 48)}", encoding="utf-8")
        color = SECTION_COLORS.get(s.get("section", ""), "0x333344")
        out = tmp / f"{s['id']}.mp4"
        tf = str(txt).replace("\\", "/").replace(":", "\\:")
        vf = (f"drawtext=fontfile='{font}':textfile='{tf}':fontcolor=white:fontsize=40:line_spacing=12:x=80:y=120,"
              f"drawbox=x=0:y=ih-24:w=iw*t/{dur / fps:.3f}:h=24:color=white@0.8:t=fill")
        run([ff, "-y", "-f", "lavfi", "-i", f"color=c={color}:s=1280x720:r={fps}", "-frames:v", str(dur),
             "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", str(out)])
        parts.append(out)
    lst = tmp / "list.txt"
    lst.write_text("".join(f"file '{p.as_posix()}'\n" for p in parts), encoding="utf-8")
    out = project.ensure("out") / "animatic.mp4"
    stamp(out)
    run([ff, "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-ss", f"{rng[0]:.3f}", "-to", f"{rng[1]:.3f}",
         "-i", str(project.song), "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
         "-shortest", str(out)])
    return out


def _wrap(text: str, width: int) -> str:
    lines, cur = [], ""
    for w in text.split():
        if len(cur) + len(w) + 1 > width:
            lines.append(cur)
            cur = w
        else:
            cur = f"{cur} {w}".strip()
    if cur:
        lines.append(cur)
    return "\n".join(lines[:8])
