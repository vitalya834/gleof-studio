# Что установлено GleoF Studio

Всё ниже лежит внутри папки gleof-studio. Установленные ComfyUI, локальная LLM и генератор картинок не тронуты.

| Что | Куда | Зачем | Лицензия | Как убрать |
|---|---|---|---|---|
| Python 3.11 venv + numpy, scipy, librosa, soundfile, pyyaml, imageio-ffmpeg | `.venv/` | M1 аудио, M2, M7, M8 | BSD/ISC/MIT; ffmpeg из imageio-ffmpeg — LGPL/GPL-сборка, только как внешняя программа | удалить `.venv/` |
| playwright-core (без скачивания Chromium; рендерит установленный Edge/Chrome) | `engine/node_modules/` | M4 движок куклы | Apache-2.0 | удалить `engine/node_modules/` |
| (по желанию) Rhubarb Lip Sync | `tools/bin/rhubarb/` — `tools/get_rhubarb.ps1` | визем-трек, режим phonetic | MIT | удалить `tools/bin/rhubarb/` |
| (по желанию) faster-whisper | `.venv/` — `pip install -e .[whisper]` | слова с таймкодами | MIT (модели Whisper — MIT) | `pip uninstall faster-whisper ctranslate2` |
| (по желанию) Demucs + torch 2.5.1 CUDA 12.4 | `.venv/` — команды из README | отделение вокала (GPU, если свободно ≥2,5 ГБ VRAM, иначе CPU) | MIT (веса htdemucs — MIT), torch — BSD | `pip uninstall demucs torch torchaudio` |
| Модели: faster-whisper small, htdemucs | кэш `HF_HOME` / `TORCH_HOME` (по умолчанию в профиле пользователя) | скачиваются при первом запуске | MIT | удалить папки кэша |

В ComfyUI пока ничего не ставилось.

Проверено 11.12.2026 на тестовой машине: Rhubarb 1.14.0, faster-whisper 1.2.1 (small, CUDA), Demucs htdemucs (CPU — свободной VRAM было ~2,1 ГБ), torch 2.5.1+cu124. Всё тяжёлое ставилось на диск D (`UV_CACHE_DIR`, `HF_HOME`, `TORCH_HOME`, `TEMP`), потому что на C не было места.
