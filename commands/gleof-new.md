---
description: Создать проект клипа GleoF из mp3 и текста песни
argument-hint: <путь к mp3> [--lyrics текст.txt] [--range 30-60]
---
Создай проект GleoF Studio: `"${CLAUDE_PLUGIN_ROOT}/.venv/Scripts/python.exe" -m gleof new $ARGUMENTS`.
Если текста песни нет — попроси его (строки хора помечаются `[хор]`). Затем предложи запустить `/gleof-clip`.
