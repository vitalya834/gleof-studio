---
name: gleof-audio
description: "M1 GleoF Studio: разбор песни — темп, доли, части, отделение вокала, слова с таймкодами, визем-трек для губ. Использовать, когда нужно проанализировать song.mp3 проекта клипа или перестроить audio/*.json."
---

# M1. Аудио

Запуск CLI: `"${CLAUDE_PLUGIN_ROOT}/.venv/Scripts/python.exe" -m gleof --project <имя> <команда>` (на Windows из корня репозитория можно `.venv\Scripts\gleof`).

1. `gleof audio` — всё: structure.json, vocals.wav, envelope.json, words.json, visemes.json.
2. По частям: `gleof audio --only words visemes`.
3. Песню НЕ изменять: анализ идёт по копии, в монтаж идёт оригинал.

Качество по убыванию:
- вокал: Demucs htdemucs (`pip install -e .[demucs]`, GPU) → REPET-SIM (CPU, по умолчанию);
- слова: faster-whisper + выравнивание по lyrics.txt (`pip install -e .[whisper]`) → раскладка по фразам вокала (approx: true);
- губы: Rhubarb `-r phonetic` (tools/get_rhubarb.ps1) → эвристика по громкости/спектру.

В lyrics.txt строки хора помечать `[хор]` в начале строки; заголовки `[куплет]` пропускаются.
После запуска проверь в выводе источник слов и визем и предложи пользователю поставить недостающее.
