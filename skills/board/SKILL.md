---
name: gleof-board
description: "M2 GleoF Studio: раскадровка shots.json по строкам песни и канону, проверка без дыр и статичных кадров, аниматик. Использовать, когда пишем или правим режиссёрский сценарий клипа."
---

# M2. Раскадровка

Запуск CLI: `"${CLAUDE_PLUGIN_ROOT}/.venv/Scripts/python.exe" -m gleof --project <имя> <команда>` (на Windows из корня репозитория можно `.venv\Scripts\gleof`).

1. `gleof board` — если shots.json нет, создаёт черновик по частям песни и словам, проверяет и собирает out/animatic.mp4.
2. Claude дописывает каждый кадр как режиссёрский сценарий, читая canon.md, characters/*/card.md и audio/words.json:
   - поля: id, start, end, lyric, location, cast[], action, emotion, camera, mode (puppet|ai_video|mixed), transition, notes;
   - action: idle | sing | sing-bounce | dance (этап 2: walk, run, jump, fall);
   - emotion: neutral | calm | joy | sad | angry | surprise;
   - camera: {type: push|pan|drift|static, zoom:[from,to], x:[from,to], target:"face", shake};
   - в notes — объектив, игра, свет, звук, закреплённый образ из референсов.
3. Склейки встык (end == start следующего), ни одного кадра без движения, на вокале герой в кадре или в notes «за кадром».
4. После правки — снова `gleof board` (проверка + аниматик). `--redraft` пересоздаёт черновик, старый сохраняется как .prev.
