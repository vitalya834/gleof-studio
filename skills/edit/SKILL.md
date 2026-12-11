---
name: gleof-edit
description: "M7 GleoF Studio: монтаж клипа — склейка отрендеренных кадров, звук только из исходной песни (бит-в-бит), частичный перерендер, экспорт. Использовать для сборки out/clip.mp4."
---

# M7. Монтаж

Запуск CLI: `"${CLAUDE_PLUGIN_ROOT}/.venv/Scripts/python.exe" -m gleof --project <имя> <команда>` (на Windows из корня репозитория можно `.venv\Scripts\gleof`).

- `gleof edit` — edit.json из shots.json, склейка сегментов concat без перекодирования, звук — исходная песня (`export.audio_codec: copy`).
- Заменить один кадр: `gleof animate --shot s04` → `gleof edit` (остальные кадры не пересобираются).
- Старый out/clip.mp4 не перетирается — сохраняется как clip.prev-<время>.mp4.
- Переходы стиля, титры, ducking под реплики, Shorts 9:16 — этап 5.
