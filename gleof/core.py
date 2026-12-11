"""Общие утилиты: конфиг, пути проекта, ffmpeg, журнал рендеров."""
from __future__ import annotations

import datetime as _dt
import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parent.parent


def load_config() -> dict[str, Any]:
    cfg_path = ROOT / "config.yaml"
    with open(cfg_path, encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


class Project:
    """Папка одного клипа: projects/<имя>/."""

    def __init__(self, name: str):
        self.name = name
        self.dir = ROOT / "projects" / name
        if not self.dir.is_dir():
            raise SystemExit(f"Проект не найден: {self.dir}. Создайте: gleof new <песня.mp3> --name {name}")

    def p(self, *parts: str) -> Path:
        return self.dir.joinpath(*parts)

    @property
    def song(self) -> Path:
        for ext in ("mp3", "wav", "flac", "ogg", "m4a"):
            f = self.p(f"song.{ext}")
            if f.exists():
                return f
        raise SystemExit(f"В проекте нет song.mp3: {self.dir}")

    def ensure(self, *sub: str) -> Path:
        d = self.p(*sub)
        d.mkdir(parents=True, exist_ok=True)
        return d


def resolve_project(name: str | None, cfg: dict) -> Project:
    name = name or os.environ.get("GLEOF_PROJECT") or cfg.get("project")
    if not name:
        projects = [d.name for d in (ROOT / "projects").iterdir() if d.is_dir() and not d.name.startswith(".")]
        if len(projects) == 1:
            name = projects[0]
        else:
            raise SystemExit("Укажите проект: --project <имя> (или project: в config.yaml). Есть: " + ", ".join(projects))
    return Project(name)


def read_json(path: Path, default: Any = None) -> Any:
    if not path.exists():
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def ffmpeg_bin(cfg: dict) -> str:
    p = (cfg.get("paths") or {}).get("ffmpeg")
    if p:
        return p
    found = shutil.which("ffmpeg")
    if found:
        return found
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception as e:  # pragma: no cover
        raise SystemExit("ffmpeg не найден: установите imageio-ffmpeg в venv или укажите paths.ffmpeg") from e


def run(cmd: list[str], quiet: bool = True) -> subprocess.CompletedProcess:
    res = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if res.returncode != 0:
        tail = (res.stderr or "")[-2000:]
        raise RuntimeError(f"Команда упала ({res.returncode}): {' '.join(map(str, cmd[:6]))} ...\n{tail}")
    if not quiet and res.stdout:
        print(res.stdout)
    return res


def log_render(project: Project, module: str, **params: Any) -> None:
    """Повторяемость: каждый запуск генерации/рендера пишется в renders/log.jsonl."""
    entry = {"time": _dt.datetime.now().isoformat(timespec="seconds"), "module": module, **params}
    d = project.ensure("renders")
    with open(d / "log.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False) + "\n")


def stamp(path: Path) -> Path:
    """Не перетирать предыдущие результаты: если файл есть — переименовать старый в .prev-<время>."""
    if path.exists():
        ts = _dt.datetime.fromtimestamp(path.stat().st_mtime).strftime("%Y%m%d-%H%M%S")
        backup = path.with_name(f"{path.stem}.prev-{ts}{path.suffix}")
        if not backup.exists():
            path.rename(backup)
    return path
