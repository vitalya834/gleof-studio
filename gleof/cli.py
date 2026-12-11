"""gleof — CLI GleoF Studio. Те же модули вызывают навыки плагина Claude Code."""
from __future__ import annotations

import argparse
import re
import shutil
import sys

from .core import ROOT, Project, load_config, read_json, resolve_project, write_json


def _range(s: str | None):
    if not s:
        return None
    m = re.match(r"^\s*([\d.]+)\s*[-:]\s*([\d.]+)\s*$", s)
    if not m:
        raise SystemExit("--range ожидает «начало-конец» в секундах, например 30-60")
    return [float(m.group(1)), float(m.group(2))]


def cmd_new(a, cfg):
    from pathlib import Path

    song = Path(a.song)
    if not song.exists():
        raise SystemExit(f"Нет файла: {song}")
    name = a.name or re.sub(r"[^\w-]+", "-", song.stem.lower()).strip("-")
    d = ROOT / "projects" / name
    if d.exists() and any(d.iterdir()) and not a.force:
        raise SystemExit(f"Проект уже есть: {d} (повторный запуск ничего не перетирает; --force чтобы обновить файлы)")
    d.mkdir(parents=True, exist_ok=True)
    shutil.copy2(song, d / f"song{song.suffix.lower()}")  # копия; оригинал не трогаем
    for src, dst in ((a.lyrics, "lyrics.txt"), (a.canon, "canon.md")):
        if src:
            shutil.copy2(src, d / dst)
    if not (d / "canon.md").exists():
        (d / "canon.md").write_text("# Канон вселенной «Муринский Серун / GleoF»\n\n(заполните)\n", encoding="utf-8")
    meta = read_json(d / "project.json", {}) or {}
    meta.update({"name": name, "song": f"song{song.suffix.lower()}"})
    if a.range:
        meta["range"] = _range(a.range)
    write_json(d / "project.json", meta)
    print(f"Проект создан: projects/{name}  (дальше: gleof --project {name} audio)")


def cmd_range(a, cfg):
    p = resolve_project(a.project, cfg)
    meta = read_json(p.p("project.json"), {}) or {}
    meta["range"] = _range(a.value) if a.value != "all" else None
    write_json(p.p("project.json"), meta)
    print(f"Диапазон проекта: {meta['range'] or 'вся песня'}")


def _confirm(msg: str, yes: bool) -> bool:
    if yes:
        return True
    ans = input(f"{msg} [Y/n] ").strip().lower()
    return ans in ("", "y", "yes", "д", "да")


def cmd_clip(a, cfg):
    from .audio import cmd_audio
    from .board import cmd_board
    from .edit import cmd_animate, cmd_edit
    from .qc import cmd_qc

    p = resolve_project(a.project, cfg)
    if not p.p("audio", "visemes.json").exists() or a.redo_audio:
        cmd_audio(p, cfg)
    issues = cmd_board(p, cfg)
    if any(i["level"] == "critical" for i in issues) and not _confirm("В раскадровке есть критичные ошибки. Продолжить?", a.yes):
        return
    if not _confirm("Раскадровка и аниматик готовы (out/animatic.mp4). Рендерить кадры?", a.yes):
        return
    cmd_animate(p, cfg, scale=a.scale)
    ai_shots = [s["id"] for s in read_json(p.p("shots.json"), []) if s.get("mode") in ("ai_video", "mixed")]
    if ai_shots:
        print(f"  ИИ-кадры {ai_shots}: этап 4 (gleof ai). Пока в монтаж идут кукольные версии.")
    cmd_edit(p, cfg)
    cmd_qc(p, cfg)


def main(argv=None):
    cfg = load_config()
    ap = argparse.ArgumentParser(prog="gleof", description="GleoF Studio — конвейер музыкальных мультклипов")
    ap.add_argument("--project", "-p", help="имя проекта в projects/")
    sub = ap.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("new", help="создать проект: копирует mp3 и текст")
    s.add_argument("song")
    s.add_argument("--name")
    s.add_argument("--lyrics")
    s.add_argument("--canon")
    s.add_argument("--range", help="рабочий фрагмент, напр. 30-60 (с)")
    s.add_argument("--force", action="store_true")

    s = sub.add_parser("range", help="рабочий фрагмент песни: 30-60 или all")
    s.add_argument("value")

    s = sub.add_parser("audio", help="M1: структура, вокал, слова, виземы")
    s.add_argument("--only", nargs="+", choices=["structure", "vocals", "words", "visemes"])

    s = sub.add_parser("board", help="M2: раскадровка (черновик/проверка) + аниматик")
    s.add_argument("--redraft", action="store_true", help="пересоздать черновик (старый сохранится как .prev)")
    s.add_argument("--no-animatic", action="store_true")

    s = sub.add_parser("kit", help="M3: промпты для набора / проверка присланных PNG")
    s.add_argument("action", choices=["prompts", "check"])
    s.add_argument("--character", default="gleof")

    s = sub.add_parser("animate", help="M4: рендер кукольных кадров")
    s.add_argument("--shot", action="append")
    s.add_argument("--scale", type=float, default=1.0, help="0.5 = быстрый предпросмотр 960×540")
    s.add_argument("--still", type=float, help="один кадр в момент T (с) → renders/shots/<id>.still.jpg")

    s = sub.add_parser("ai", help="M5: ИИ-видео (ComfyUI/облако) — этап 4")
    s.add_argument("--shot", action="append")
    s.add_argument("--cloud", choices=["kling", "fal", "higgsfield", "flow"])
    s.add_argument("--check", action="store_true", help="только проверить ComfyUI и свободную VRAM")

    s = sub.add_parser("lipsync", help="M6: рот на ИИ-кадр — этап 4")
    s.add_argument("--shot", required=True)

    sub.add_parser("edit", help="M7: сборка клипа с исходной песней")
    sub.add_parser("qc", help="M8: проверка и отчёт qc/report.html")

    s = sub.add_parser("clip", help="всё подряд с остановками на подтверждение")
    s.add_argument("--yes", "-y", action="store_true")
    s.add_argument("--redo-audio", action="store_true")
    s.add_argument("--scale", type=float, default=1.0)

    a = ap.parse_args(argv)
    if a.cmd == "new":
        return cmd_new(a, cfg)
    if a.cmd == "range":
        return cmd_range(a, cfg)
    if a.cmd == "clip":
        return cmd_clip(a, cfg)
    if a.cmd == "kit":
        from .kit import cmd_kit

        return cmd_kit(a.action, a.character)
    p = resolve_project(a.project, cfg)
    if a.cmd == "audio":
        from .audio import cmd_audio

        cmd_audio(p, cfg, a.only)
    elif a.cmd == "board":
        from .board import cmd_board

        cmd_board(p, cfg, redraft=a.redraft, animatic=not a.no_animatic)
    elif a.cmd == "animate":
        from .edit import cmd_animate

        cmd_animate(p, cfg, a.shot, a.scale, a.still)
    elif a.cmd == "edit":
        from .edit import cmd_edit

        cmd_edit(p, cfg)
    elif a.cmd == "qc":
        from .qc import cmd_qc

        rep = cmd_qc(p, cfg)
        sys.exit(1 if rep["critical"] else 0)
    elif a.cmd == "ai":
        from .ai import cmd_ai

        cmd_ai(p, cfg, a.shot, a.cloud, a.check)
    elif a.cmd == "lipsync":
        print("M6 (open-lip-sync / MediaPipe + рты из набора) — этап 4, ещё не реализован.")


if __name__ == "__main__":
    main()
