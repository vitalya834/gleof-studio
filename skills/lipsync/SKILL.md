---
name: gleof-lipsync
description: "M6 GleoF Studio: наложение поющего мультяшного рта на ИИ-кадр по vocals.wav отрезка (open-lip-sync или MediaPipe + рты набора). Использовать для кадров ai_video с поющим героем."
---

# M6. Синхрон губ на ИИ-кадрах (этап 4)

Запуск CLI: `"${CLAUDE_PLUGIN_ROOT}/.venv/Scripts/python.exe" -m gleof --project <имя> <команда>` (на Windows из корня репозитория можно `.venv\Scripts\gleof`).

`gleof lipsync --shot ID` — пока заглушка. План: open-lip-sync; запасной путь — MediaPipe face mesh + рты из набора M3 по audio/visemes.json.
