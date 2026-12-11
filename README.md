# GleoF Studio

[Русский](README.ru.md) · **English** · [Deutsch](README.de.md)

A hybrid pipeline for animated music videos in the "Murinsky Serun / GleoF" universe: song → storyboard → jointed puppet with spring physics → edit to the original song → quality check.
The principle: **AI draws, code animates, video models only for the spectacular shots.**

It is both a Claude Code plugin (skills in `skills/*`, commands `/gleof-*`) and a `gleof` CLI; both call the same modules. Runs locally on Windows with a 6 GB GPU (RTX 2060) — the puppet path needs no GPU at all.

## Status (stage 1 — MVP "the puppet sings")

| Module | Status |
|---|---|
| M1 audio (`gleof audio`) | ✅ structure (tempo, beats, sections), vocals (Demucs → REPET-SIM fallback), words (faster-whisper + lyrics → phrase alignment), viseme track (Rhubarb phonetic → heuristic fallback), loudness envelope |
| M2 storyboard (`gleof board`) | ✅ draft by song sections, validation (gaps, overlaps, static shots, singer in frame), animatic. Directing text is written by Claude through the skill |
| M3 assets (`gleof kit`) | 🟡 prompts and kit validation; GleoF folk-print style ported into the procedural puppet and scene (stage 3, part 1); PNG puppet assembly and joint editor — next |
| M4 puppet (`gleof animate`) | ✅ bones, 2-bone IK (feet planted, arms), Verlet springs (curls, scarf, whistle), mouth from visemes, blinking every 3–6 s, brows by emotion, squash/stretch bounce with anticipation, multiplane camera, snow, "on twos". Folk-print look (linocut): wobbly hand-cut outline that "boils" every 3 frames, carved light strokes that travel with each part, hatching in shadows, flat colours, paper texture and specks, print misregistration |
| M5 AI video (`gleof ai`) | 🟡 ComfyUI and VRAM checks; Wan/LTX queue — stage 4 |
| M6 lip sync on AI shots | ⏳ stage 4 |
| M7 edit (`gleof edit`) | ✅ per-shot segments + concat without re-encoding, audio = the original song bit for bit, partial re-render |
| M8 QC (`gleof qc`) | ✅ timeline, freeze/black detection, mouth ↔ viseme track, mouth ↔ vocals (lag in frames), mouth closed in pauses, contact sheet, `qc/report.html` |

Measured on the bundled synthetic demo song (30 s, 1080p, 24 fps): mouth-to-vocal lag 0 frames with Rhubarb + faster-whisper + Demucs (1 frame with the built-in fallbacks; spec allows ≤ 2), rendered mouth matches the viseme track on all 720 frames, ~10 fps rendering.

## Installation (Windows 10/11)

Requirements: Python 3.11 (or [uv](https://docs.astral.sh/uv/)), Node.js 18+, Microsoft Edge or Chrome (Chromium is not downloaded).
Keep the folder at a short path (for example `C:\gleof-studio`) — Windows limits path length.

```powershell
powershell -ExecutionPolicy Bypass -File tools\setup.ps1
```

Optional, for better quality — Rhubarb Lip Sync (MIT):

```powershell
powershell -ExecutionPolicy Bypass -File tools\get_rhubarb.ps1
```

To put it elsewhere (another drive, a shorter path), pass `-Dest` and point `GLEOF_RHUBARB` at the exe:

```powershell
powershell -ExecutionPolicy Bypass -File tools\get_rhubarb.ps1 -Dest D:\tools\rhubarb
```

```powershell
$env:GLEOF_RHUBARB = "D:\tools\rhubarb\Rhubarb-Lip-Sync-1.14.0-Windows\rhubarb.exe"
```

Word timestamps (faster-whisper):

```powershell
.venv\Scripts\python -m pip install -e ".[whisper]"
```

GPU vocal separation (Demucs). Install CUDA torch first, otherwise you get a CPU-only build:

```powershell
.venv\Scripts\python -m pip install torch==2.5.1 torchaudio==2.5.1 --index-url https://download.pytorch.org/whl/cu124
```

```powershell
.venv\Scripts\python -m pip install -e ".[demucs]"
```

CUDA torch takes about 3 GB. Whisper and Demucs models download on first run (~0.5 GB and ~80 MB); set `HF_HOME` and `TORCH_HOME` to keep them on another drive. ffmpeg comes from PATH, otherwise from the imageio-ffmpeg package. Everything installed is listed in [INSTALLED.md](INSTALLED.md).

## Quick start

```powershell
.venv\Scripts\gleof new D:\music\song.mp3 --name mysong --lyrics D:\music\song.txt --range 30-60
```

```powershell
.venv\Scripts\gleof -p mysong clip
```

`clip` runs `audio → board (+ animatic) → animate → edit → qc` and stops for confirmation. Step by step:

```
gleof -p mysong audio            # audio/structure.json, vocals.wav, words.json, visemes.json, envelope.json
gleof -p mysong board            # shots.json (draft/validate) + out/animatic.mp4
gleof -p mysong animate --still 42.5 --shot s03   # a single still for review
gleof -p mysong animate          # renders/shots/<id>.mp4
gleof -p mysong edit             # out/clip.mp4
gleof -p mysong qc               # qc/report.html
gleof -p mysong range all        # drop the fragment limit — whole song
```

Test song without a real track: `.venv\Scripts\python tools\make_demo_song.py projects\_demo` (beat + Russian Windows TTS speech, for testing only). Songs (`projects/*/song.*`) are never committed.

## Using it as a Claude Code plugin

In Claude Code: `/plugin marketplace add C:\gleof-studio`, then `/plugin install gleof-studio@gleof-local`. Commands: `/gleof-new`, `/gleof-clip`, `/gleof-shot`, `/gleof-qc`.

## Rules

- **The song is untouchable**: analysis uses a copy; the clip carries the original track (`export.audio_codec: copy`).
- **Money**: cloud generation only on command, with a price and confirmation; limit `cloud.budget_eur_per_clip`; API keys only in environment variables.
- **Break nothing**: everything installs inside this folder; ComfyUI is used only through its API.
- **Reproducible**: shots.json + `seed` → the same render (covered by a test); runs are logged to `renders/log.jsonl`; old outputs are kept as `*.prev-<time>`.
- **No static shots**: checked in board and QC (freezedetect).

## Tests

```powershell
.venv\Scripts\python -m pytest tests
```

```powershell
cd engine; npm test
```

## Layout

```
.claude-plugin/    plugin manifest and local marketplace
skills/            one skill per module: audio board kit animate ai-video lipsync edit qc
commands/          /gleof-new /gleof-clip /gleof-shot /gleof-qc
engine/            M4: puppet engine (Canvas 2D in headless Edge/Chrome via playwright-core)
gleof/             Python CLI package
characters/gleof/  rig.json (bones, springs, palette), card.md (character traits)
styles/gleof-folk/ style: grain, print offset, palette, rules
workflows/comfyui/ graphs for 6 GB (stage 4)
projects/<song>/   song.mp3 lyrics.txt canon.md audio/ shots.json renders/ edit.json qc/ out/
```

## Deliberate differences from the spec

- The engine is plain JavaScript without a build step (not TypeScript), so it runs from a clean folder.
- Until a PNG kit exists, GleoF is drawn procedurally from `rig.json` in the folk-print style (same bones and springs); a later step adds an `image` field per part.

## License

MIT — see [LICENSE](LICENSE). The GleoF character and the "Murinsky Serun" universe belong to their author.
