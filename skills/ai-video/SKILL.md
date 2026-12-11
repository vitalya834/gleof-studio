---
name: gleof-ai-video
description: "M5 GleoF Studio: «геройские» кадры видеомоделью через ComfyUI API (Wan 2.2, LTX-Video) или облака (Kling, fal, Higgsfield, Flow) с ценой и подтверждением. Использовать для кадров mode ai_video."
---

# M5. ИИ-видео (этап 4–5)

Запуск CLI: `"${CLAUDE_PLUGIN_ROOT}/.venv/Scripts/python.exe" -m gleof --project <имя> <команда>` (на Windows из корня репозитория можно `.venv\Scripts\gleof`).

- Сейчас: `gleof ai --check` — доступность ComfyUI (config.yaml comfyui.url) и свободная VRAM.
- Установленный ComfyUI использовать только через API. Новые модели/узлы — только после «да» пользователя и с записью в INSTALLED.md.
- Облако: перед КАЖДЫМ запуском показать цену и спросить; общий лимит cloud.budget_eur_per_clip; ключи только из переменных окружения.
