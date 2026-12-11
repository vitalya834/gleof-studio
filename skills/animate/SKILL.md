---
name: gleof-animate
description: "M4 GleoF Studio: рендер кукольных кадров — кости, IK, пружины (волосы, шарф, свисток), рот по визем-треку, моргание, мультиплан-камера, снег, стиль GleoF-folk. Использовать для рендера или перерендера кадров shots.json."
---

# M4. Кукла и анимация

Запуск CLI: `"${CLAUDE_PLUGIN_ROOT}/.venv/Scripts/python.exe" -m gleof --project <имя> <команда>` (на Windows из корня репозитория можно `.venv\Scripts\gleof`).

- `gleof animate` — все кадры с mode puppet → renders/shots/<id>.mp4 + <id>.mouth.json.
- Один кадр: `gleof animate --shot s03`; быстрый предпросмотр `--scale 0.5`; стоп-кадр `--still 12.5` → renders/shots/<id>.still.jpg (посмотри его Read-ом).
- Детерминизм: тот же shots.json + seed из config.yaml = тот же рендер; запуск пишется в renders/log.jsonl.
- Движок: engine/src/browser/*.js (Canvas 2D в headless Edge/Chrome), тесты: `cd engine && npm test`.
