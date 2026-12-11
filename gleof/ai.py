"""M5 (задел этапа 4): клиент ComfyUI API и проверка VRAM. Облака — только с ценой и подтверждением."""
from __future__ import annotations

import json
import shutil
import subprocess
import urllib.request

from .core import Project


def free_vram_mb() -> int | None:
    smi = shutil.which("nvidia-smi")
    if not smi:
        return None
    out = subprocess.run([smi, "--query-gpu=memory.free", "--format=csv,noheader,nounits"], capture_output=True, text=True)
    try:
        return int(out.stdout.strip().splitlines()[0])
    except Exception:
        return None


def comfy_get(url: str, path: str, timeout: float = 3.0):
    with urllib.request.urlopen(url.rstrip("/") + path, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def cmd_ai(project: Project, cfg: dict, shots, cloud, check_only: bool) -> None:
    url = cfg.get("comfyui", {}).get("url", "http://127.0.0.1:8188")
    vram = free_vram_mb()
    need = cfg.get("comfyui", {}).get("min_free_vram_mb", 3500)
    print(f"[M5] свободно VRAM: {vram} МБ (нужно ≥ {need})")
    try:
        stats = comfy_get(url, "/system_stats")
        print(f"  ComfyUI доступен: {url} (версия {stats.get('system', {}).get('comfyui_version', '?')})")
    except Exception as e:
        print(f"  ComfyUI недоступен по {url}: {e.__class__.__name__}. Запустите его сами — GleoF его не трогает.")
    if cloud:
        print(f"  Облако «{cloud}»: этап 5. Запуск будет только после показа цены и вашего «да»; "
              f"лимит {cfg.get('cloud', {}).get('budget_eur_per_clip')} € на клип.")
    if not check_only:
        print("  Очередь Wan 2.2 / LTX-Video, апскейл и RIFE — этап 4, ещё не реализованы.")
