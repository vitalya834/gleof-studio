---
name: gleof-qc
description: "M8 GleoF Studio: контроль качества клипа — дыры таймлайна, статичные/чёрные кадры, синхрон рта с вокалом (≤2 кадра), рот закрыт в паузах; отчёт qc/report.html. Использовать после монтажа и перед показом результата."
---

# M8. Контроль качества

Запуск CLI: `"${CLAUDE_PLUGIN_ROOT}/.venv/Scripts/python.exe" -m gleof --project <имя> <команда>` (на Windows из корня репозитория можно `.venv\Scripts\gleof`).

- `gleof qc` → qc/report.json, qc/report.html, qc/contact.jpg; код выхода 1 при критичных ошибках.
- Покажи пользователю итог: число критичных, lag_vs_vocal_frames (должно быть |lag| ≤ 2), список проблем с таймкодами.
- Посмотри contact.jpg (Read) — нет ли разрывов в суставах и странных поз.
