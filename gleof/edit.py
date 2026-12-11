"""M4-запуск и M7. Монтаж: рендер кукольных кадров через движок, edit.json, склейка, звук = исходная песня."""
from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

from .board import project_range
from .core import ROOT, Project, ffmpeg_bin, log_render, read_json, run, stamp, write_json


def cmd_animate(project: Project, cfg: dict, shots: list[str] | None = None, scale: float = 1.0,
                still: float | None = None) -> None:
    node = shutil.which("node")
    if not node:
        raise SystemExit("Нужен Node.js 18+ (node в PATH)")
    engine = ROOT / "engine"
    if not (engine / "node_modules" / "playwright-core").exists():
        raise SystemExit("Сначала: cd engine && npm install")
    rcfg = cfg.get("render", {})
    seed = int(cfg.get("seed", 1984))
    cmd = [node, str(engine / "src" / "render.mjs"), "--project", str(project.dir),
           "--ffmpeg", ffmpeg_bin(cfg), "--seed", str(seed), "--fps", str(cfg.get("fps", 24)),
           "--format", rcfg.get("frame_format", "jpeg"), "--crf", str(rcfg.get("crf", 18)), "--scale", str(scale)]
    browser = (cfg.get("paths") or {}).get("browser")
    if browser:
        cmd += ["--browser", browser]
    if rcfg.get("on_twos"):
        cmd.append("--on-twos")
    for s in shots or []:
        cmd += ["--shot", s]
    if still is not None:
        cmd += ["--still", str(still)]
    print(f"[M4] рендер куклы: {', '.join(shots) if shots else 'все кукольные кадры'} (seed {seed}, scale {scale})")
    res = subprocess.run(cmd)
    if res.returncode != 0:
        raise SystemExit("Рендер куклы упал")
    if still is None:
        log_render(project, "animate", shots=shots or "all", seed=seed, scale=scale,
                   shots_json_hash=_hash(project.p("shots.json")))


def _hash(p: Path) -> str:
    import hashlib

    return hashlib.sha1(p.read_bytes()).hexdigest()[:12] if p.exists() else ""


def build_edit(project: Project, cfg: dict) -> dict:
    shots = read_json(project.p("shots.json"))
    st = read_json(project.p("audio", "structure.json"))
    if not shots or not st:
        raise SystemExit("Нужны shots.json и audio/structure.json")
    rng = project_range(project, st["duration"])
    clips = []
    for s in sorted(shots, key=lambda x: x["start"]):
        src = project.p("renders", "shots", f"{s['id']}.mp4")
        if s.get("mode") == "ai_video":
            ai = project.p("renders", "ai", f"{s['id']}.mp4")
            src = ai if ai.exists() else src
        clips.append({"shot": s["id"], "file": str(src.relative_to(project.dir)).replace("\\", "/"),
                      "start": s["start"], "end": s["end"], "transition": s.get("transition", "cut")})
    edit = {
        "fps": int(cfg.get("fps", 24)),
        "range": list(rng),
        "clips": clips,
        "titles": [],
        "audio": {"song": project.song.name, "codec": cfg.get("export", {}).get("audio_codec", "copy"),
                  "ducking": []},
    }
    write_json(project.p("edit.json"), edit)
    return edit


def cmd_edit(project: Project, cfg: dict) -> Path:
    ff = ffmpeg_bin(cfg)
    edit = build_edit(project, cfg)
    fps = edit["fps"]
    missing = [c["file"] for c in edit["clips"] if not project.p(c["file"]).exists()]
    if missing:
        raise SystemExit("Нет отрендеренных кадров: " + ", ".join(missing) + " — запустите gleof animate")
    # частичный перерендер: каждый кадр — отдельный сегмент, склейка concat без перекодирования
    lst = project.ensure("renders") / "concat.txt"
    lst.write_text("".join(f"file '{project.p(c['file']).as_posix()}'\n" for c in edit["clips"]), encoding="utf-8")
    video = project.p("renders", "video_only.mp4")
    run([ff, "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(video)])

    t0, t1 = edit["range"]
    out = project.ensure("out") / "clip.mp4"
    stamp(out)
    acodec = edit["audio"]["codec"]
    # песня неприкосновенна: по умолчанию дорожка копируется бит-в-бит (mp3 внутри mp4)
    a_args = ["-c:a", "copy"] if acodec == "copy" else ["-c:a", "aac", "-b:a", "256k"]
    seek = ["-ss", f"{t0:.3f}", "-to", f"{t1:.3f}"] if (t0 > 0 or t1 < _duration(project)) else []
    run([ff, "-y", "-i", str(video), *seek, "-i", str(project.song), "-map", "0:v:0", "-map", "1:a:0",
         "-c:v", "copy", *a_args, "-shortest", "-movflags", "+faststart", str(out)])
    log_render(project, "edit", clips=len(edit["clips"]), audio=acodec, range=edit["range"])
    print(f"[M7] клип: {out.relative_to(project.dir)} ({len(edit['clips'])} кадров, звук: исходная песня, {acodec})")
    return out


def _duration(project: Project) -> float:
    st = read_json(project.p("audio", "structure.json"), {}) or {}
    return float(st.get("duration", 1e9))
