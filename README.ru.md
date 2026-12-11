# GleoF Studio

**Русский** · [English](README.md) · [Deutsch](README.de.md)

Гибридный конвейер музыкальных мультклипов вселенной «Муринский Серун / GleoF»: песня → раскадровка → кукла с суставами и пружинной физикой → монтаж под исходную песню → проверка.
Принцип: **нейросеть рисует, код анимирует, видеомодели — только для зрелищных кадров.**

Это одновременно плагин Claude Code (навыки `skills/*` и команды `/gleof-*`) и CLI `gleof`: оба вызывают одни и те же модули.

## Состояние (этап 1 — MVP «кукла поёт»)

| Модуль | Статус |
|---|---|
| M1 аудио (`gleof audio`) | ✅ структура (темп, доли, части), вокал (Demucs → REPET-SIM), слова (faster-whisper + текст → раскладка по фразам), визем-трек (Rhubarb phonetic → эвристика), огибающая |
| M2 раскадровка (`gleof board`) | ✅ черновик по частям песни, проверка (дыры, наложения, статичные кадры, герой в кадре), аниматик. Режиссёрский текст пишет Claude через навык |
| M3 ассеты (`gleof kit`) | 🟡 промпты и проверка набора; стиль народной печати GleoF перенесён в процедурную куклу и фон (этап 3, часть 1); сборка куклы из PNG и редактор суставов — дальше |
| M4 кукла (`gleof animate`) | ✅ кости, 2-костный IK (ноги стоят на земле, руки), пружины Verlet (кудри, шарф, свисток), рот по визем-треку, моргание 3–6 с, брови по эмоции, подскок со squash/stretch и упреждением, мультиплан-камера, снег, «на двойках». Стиль народной печати (линогравюра): дрожащий контур, который «кипит» раз в 3 кадра, вырезанные светлые штрихи (едут вместе с деталью), штриховка в тенях, плоские цвета, фактура бумаги и крапины, сдвиг заливок |
| M5 ИИ-видео (`gleof ai`) | 🟡 проверка ComfyUI и VRAM; очередь Wan/LTX — этап 4 |
| M6 губы на ИИ-кадрах | ⏳ этап 4 |
| M7 монтаж (`gleof edit`) | ✅ сегменты + concat без перекодирования, звук = исходная песня бит-в-бит, частичный перерендер |
| M8 QC (`gleof qc`) | ✅ таймлайн, freeze/black, рот ↔ визем-трек, рот ↔ вокал (сдвиг в кадрах), рот закрыт в паузах, контактный лист, `qc/report.html` |

На тестовой синтетической песне (30 с, 1080p, 24 к/с): сдвиг рта относительно вокала 0 кадров с Rhubarb + faster-whisper + Demucs (1 кадр на встроенных запасных методах; по ТЗ допустимо ≤ 2), рот в рендере совпадает с визем-треком на всех 720 кадрах, рендер ~10 к/с.

## Установка (Windows 10/11)

Нужно: Python 3.11 (или [uv](https://docs.astral.sh/uv/)), Node.js 18+, Microsoft Edge или Chrome (Chromium не скачивается).
Положите папку по короткому пути (например `C:\gleof-studio`) — у Windows ограничение длины путей.

```powershell
powershell -ExecutionPolicy Bypass -File tools\setup.ps1
```

По желанию (лучше качество):

```powershell
powershell -ExecutionPolicy Bypass -File tools\get_rhubarb.ps1
```

Если проект лежит по длинному пути или на диске C мало места, скачайте Rhubarb в другую папку и укажите её переменной окружения:

```powershell
powershell -ExecutionPolicy Bypass -File tools\get_rhubarb.ps1 -Dest D:\tools\rhubarb
```

```powershell
$env:GLEOF_RHUBARB = "D:\tools\rhubarb\Rhubarb-Lip-Sync-1.14.0-Windows\rhubarb.exe"
```

```powershell
.venv\Scripts\python -m pip install -e ".[whisper]"
```

```powershell
.venv\Scripts\python -m pip install torch==2.5.1 torchaudio==2.5.1 --index-url https://download.pytorch.org/whl/cu124
```

```powershell
.venv\Scripts\python -m pip install -e ".[demucs]"
```

Torch с CUDA занимает около 3 ГБ; без первой команды Demucs поставит версию только для процессора. Модели faster-whisper и Demucs скачиваются при первом запуске (~0,5 ГБ и ~80 МБ). Положить кэш моделей на другой диск: переменные `HF_HOME` и `TORCH_HOME`.

ffmpeg берётся из PATH, иначе из пакета imageio-ffmpeg в venv. Всё, что ставится, описано в [INSTALLED.md](INSTALLED.md).

## Быстрый старт

```powershell
.venv\Scripts\gleof new D:\music\murinsky.mp3 --name murinsky --lyrics D:\music\murinsky.txt --range 30-60
```

```powershell
.venv\Scripts\gleof -p murinsky clip
```

`clip` делает по очереди `audio → board (+ аниматик) → animate → edit → qc` и останавливается для подтверждения. По отдельности:

```
gleof -p murinsky audio            # audio/structure.json, vocals.wav, words.json, visemes.json, envelope.json
gleof -p murinsky board            # shots.json (черновик/проверка) + out/animatic.mp4
gleof -p murinsky animate --still 42.5 --shot s03   # стоп-кадр для проверки
gleof -p murinsky animate          # renders/shots/<id>.mp4
gleof -p murinsky edit             # out/clip.mp4
gleof -p murinsky qc               # qc/report.html
gleof -p murinsky range all        # снять ограничение фрагмента — вся песня
```

Тестовая «песня» без настоящего трека: `.venv\Scripts\python tools\make_demo_song.py projects\_demo` (бит + русская речь Windows TTS — только для тестов). Песни (`projects/*/song.*`) в git не попадают.

## Как подключить плагин к Claude Code

В Claude Code: `/plugin marketplace add C:\gleof-studio`, затем `/plugin install gleof-studio@gleof-local`. Команды: `/gleof-new`, `/gleof-clip`, `/gleof-shot`, `/gleof-qc`.

## Правила

- **Песня неприкосновенна**: анализ — по копии, в клипе — исходная дорожка (`export.audio_codec: copy`).
- **Деньги**: облако только по команде, с ценой и подтверждением; лимит `cloud.budget_eur_per_clip`; ключи — только переменные окружения.
- **Ничего не ломать**: всё ставится внутрь этой папки; ComfyUI — только через API.
- **Повторяемость**: shots.json + `seed` → тот же рендер (проверено тестом); запуски пишутся в `renders/log.jsonl`; старые выходы не перетираются (`*.prev-<время>`).
- **Без статичных кадров**: проверяется в board и QC (freezedetect).

## Тесты

```powershell
.venv\Scripts\python -m pytest tests
```

```powershell
cd engine; npm test
```

## Структура

```
.claude-plugin/   манифест плагина и локальный marketplace
skills/           навык на модуль: audio board kit animate ai-video lipsync edit qc
commands/         /gleof-new /gleof-clip /gleof-shot /gleof-qc
engine/           M4: движок куклы (Canvas 2D в headless Edge/Chrome через playwright-core)
gleof/            Python-пакет CLI
characters/gleof/ rig.json (кости, пружины, палитра), card.md (приметы героя)
styles/gleof-folk/ стиль: зерно, сдвиг печати, палитра, правила
workflows/comfyui/ графы под 6 ГБ (этап 4)
projects/<песня>/ song.mp3 lyrics.txt canon.md audio/ shots.json renders/ edit.json qc/ out/
```

## Лицензия

MIT — см. [LICENSE](LICENSE). Персонаж Глеоф и вселенная «Муринский Серун» принадлежат автору.

## Отличия от ТЗ (осознанные)

- Движок написан на чистом JavaScript без сборки (а не TypeScript), чтобы работать «из чистой папки» без шага компиляции.
- Пока нет PNG-набора, Глеоф рисуется процедурно по `rig.json` в стиле народной печати (те же кости и пружины); позже у деталей появится поле `image`.
