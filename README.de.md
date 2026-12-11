# GleoF Studio

[Русский](README.ru.md) · [English](README.md) · **Deutsch**

Eine hybride Pipeline für animierte Musikvideos im Universum „Murinsky Serun / GleoF“: Song → Storyboard → Gliederpuppe mit Federphysik → Schnitt auf den Originalsong → Qualitätsprüfung.
Das Prinzip: **Die KI zeichnet, der Code animiert, Videomodelle nur für die spektakulären Einstellungen.**

Es ist zugleich ein Claude-Code-Plugin (Skills in `skills/*`, Befehle `/gleof-*`) und eine `gleof`-CLI; beide rufen dieselben Module auf. Läuft lokal unter Windows mit einer 6-GB-Grafikkarte (RTX 2060) — der Puppen-Pfad braucht gar keine GPU.

## Stand (Stufe 1 — MVP „Die Puppe singt“)

| Modul | Stand |
|---|---|
| M1 Audio (`gleof audio`) | ✅ Struktur (Tempo, Beats, Teile), Gesang (Demucs → REPET-SIM als Rückfall), Wörter (faster-whisper + Liedtext → Ausrichtung an Phrasen), Visem-Spur (Rhubarb phonetic → Heuristik als Rückfall), Lautstärkehüllkurve |
| M2 Storyboard (`gleof board`) | ✅ Entwurf nach Liedteilen, Prüfung (Lücken, Überlappungen, statische Einstellungen, Sänger im Bild), Animatic. Den Regietext schreibt Claude über den Skill |
| M3 Assets (`gleof kit`) | 🟡 Prompts und Prüfung des Sets; GleoF-Volksdruck-Stil in prozedurale Puppe und Szene übertragen (Stufe 3, Teil 1); Puppe aus PNGs und Gelenk-Editor — als Nächstes |
| M4 Puppe (`gleof animate`) | ✅ Knochen, 2-Knochen-IK (Füße am Boden, Arme), Verlet-Federn (Locken, Schal, Pfeife), Mund nach Visemen, Blinzeln alle 3–6 s, Brauen nach Emotion, Hüpfen mit Squash/Stretch und Antizipation, Multiplane-Kamera, Schnee, „on twos“. Volksdruck-Look (Linolschnitt): zitternde Kontur, die alle 3 Frames „kocht“, ausgeschnittene helle Striche (wandern mit dem Teil), Schraffur in Schatten, flache Farben, Papierstruktur und Sprenkel, Druckversatz |
| M5 KI-Video (`gleof ai`) | 🟡 Prüfung von ComfyUI und VRAM; Wan/LTX-Warteschlange — Stufe 4 |
| M6 Lippensync auf KI-Einstellungen | ⏳ Stufe 4 |
| M7 Schnitt (`gleof edit`) | ✅ Segmente pro Einstellung + concat ohne Neukodierung, Ton = Originalsong Bit für Bit, teilweises Neu-Rendern |
| M8 QC (`gleof qc`) | ✅ Zeitleiste, Freeze/Schwarzbild, Mund ↔ Visem-Spur, Mund ↔ Gesang (Versatz in Frames), Mund in Pausen geschlossen, Kontaktabzug, `qc/report.html` |

Gemessen am mitgelieferten synthetischen Demo-Song (30 s, 1080p, 24 fps): Versatz Mund ↔ Gesang 0 Frames mit Rhubarb + faster-whisper + Demucs (1 Frame mit den eingebauten Rückfällen; erlaubt ≤ 2), der gerenderte Mund stimmt in allen 720 Frames mit der Visem-Spur überein, ca. 10 fps beim Rendern.

## Installation (Windows 10/11)

Voraussetzungen: Python 3.11 (oder [uv](https://docs.astral.sh/uv/)), Node.js 18+, Microsoft Edge oder Chrome (Chromium wird nicht heruntergeladen).
Legen Sie den Ordner unter einem kurzen Pfad ab (z. B. `C:\gleof-studio`) — Windows begrenzt die Pfadlänge.

```powershell
powershell -ExecutionPolicy Bypass -File tools\setup.ps1
```

Optional, für bessere Qualität — Rhubarb Lip Sync (MIT):

```powershell
powershell -ExecutionPolicy Bypass -File tools\get_rhubarb.ps1
```

Anderer Speicherort (anderes Laufwerk, kürzerer Pfad): `-Dest` angeben und `GLEOF_RHUBARB` auf die exe setzen:

```powershell
powershell -ExecutionPolicy Bypass -File tools\get_rhubarb.ps1 -Dest D:\tools\rhubarb
```

```powershell
$env:GLEOF_RHUBARB = "D:\tools\rhubarb\Rhubarb-Lip-Sync-1.14.0-Windows\rhubarb.exe"
```

Zeitstempel für Wörter (faster-whisper):

```powershell
.venv\Scripts\python -m pip install -e ".[whisper]"
```

Gesangstrennung auf der GPU (Demucs). Zuerst torch mit CUDA installieren, sonst gibt es nur eine CPU-Version:

```powershell
.venv\Scripts\python -m pip install torch==2.5.1 torchaudio==2.5.1 --index-url https://download.pytorch.org/whl/cu124
```

```powershell
.venv\Scripts\python -m pip install -e ".[demucs]"
```

torch mit CUDA belegt etwa 3 GB. Die Modelle von Whisper und Demucs werden beim ersten Start geladen (~0,5 GB und ~80 MB); mit `HF_HOME` und `TORCH_HOME` liegen sie auf einem anderen Laufwerk. ffmpeg kommt aus dem PATH, sonst aus dem Paket imageio-ffmpeg. Alles Installierte steht in [INSTALLED.md](INSTALLED.md).

## Schnellstart

```powershell
.venv\Scripts\gleof new D:\music\song.mp3 --name mysong --lyrics D:\music\song.txt --range 30-60
```

```powershell
.venv\Scripts\gleof -p mysong clip
```

`clip` führt `audio → board (+ Animatic) → animate → edit → qc` aus und hält zur Bestätigung an. Einzeln:

```
gleof -p mysong audio            # audio/structure.json, vocals.wav, words.json, visemes.json, envelope.json
gleof -p mysong board            # shots.json (Entwurf/Prüfung) + out/animatic.mp4
gleof -p mysong animate --still 42.5 --shot s03   # ein Standbild zur Kontrolle
gleof -p mysong animate          # renders/shots/<id>.mp4
gleof -p mysong edit             # out/clip.mp4
gleof -p mysong qc               # qc/report.html
gleof -p mysong range all        # Ausschnitt aufheben — ganzer Song
```

Test-Song ohne echten Track: `.venv\Scripts\python tools\make_demo_song.py projects\_demo` (Beat + russische Sprache von Windows TTS, nur für Tests). Songs (`projects/*/song.*`) werden nie eingecheckt.

## Als Claude-Code-Plugin nutzen

In Claude Code: `/plugin marketplace add C:\gleof-studio`, dann `/plugin install gleof-studio@gleof-local`. Befehle: `/gleof-new`, `/gleof-clip`, `/gleof-shot`, `/gleof-qc`.

## Regeln

- **Der Song ist unantastbar**: Analyse an einer Kopie, im Clip die Originalspur (`export.audio_codec: copy`).
- **Geld**: Cloud-Generierung nur auf Befehl, mit Preis und Bestätigung; Limit `cloud.budget_eur_per_clip`; API-Schlüssel nur in Umgebungsvariablen.
- **Nichts kaputt machen**: Alles wird in diesen Ordner installiert; ComfyUI nur über seine API.
- **Reproduzierbar**: shots.json + `seed` → dasselbe Rendering (per Test geprüft); Läufe werden in `renders/log.jsonl` protokolliert; alte Ergebnisse bleiben als `*.prev-<Zeit>` erhalten.
- **Keine statischen Einstellungen**: geprüft in board und QC (freezedetect).

## Tests

```powershell
.venv\Scripts\python -m pytest tests
```

```powershell
cd engine; npm test
```

## Aufbau

```
.claude-plugin/    Plugin-Manifest und lokaler Marketplace
skills/            ein Skill pro Modul: audio board kit animate ai-video lipsync edit qc
commands/          /gleof-new /gleof-clip /gleof-shot /gleof-qc
engine/            M4: Puppen-Engine (Canvas 2D in headless Edge/Chrome über playwright-core)
gleof/             Python-Paket der CLI
characters/gleof/  rig.json (Knochen, Federn, Palette), card.md (Merkmale der Figur)
styles/gleof-folk/ Stil: Körnung, Druckversatz, Palette, Regeln
workflows/comfyui/ Graphen für 6 GB (Stufe 4)
projects/<song>/   song.mp3 lyrics.txt canon.md audio/ shots.json renders/ edit.json qc/ out/
```

## Bewusste Abweichungen von der Spezifikation

- Die Engine ist reines JavaScript ohne Build-Schritt (kein TypeScript), damit sie aus einem sauberen Ordner läuft.
- Solange es kein PNG-Set gibt, wird GleoF prozedural aus `rig.json` im Volksdruck-Stil gezeichnet (dieselben Knochen und Federn); später kommt ein Feld `image` pro Teil hinzu.

## Lizenz

MIT — siehe [LICENSE](LICENSE). Die Figur GleoF und das Universum „Murinsky Serun“ gehören ihrem Autor.
