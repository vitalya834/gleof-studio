"""Тестовая «песня» для проверки конвейера без настоящего трека: бит 100 BPM + бас + русская речь (Windows TTS).

python tools/make_demo_song.py projects/_demo   → song.mp3, lyrics.txt
Только для тестов: в клипах голоса — ElevenLabs (носители без акцента).
"""
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from gleof.core import ffmpeg_bin, load_config  # noqa: E402

SR = 44100
BPM = 100
LINES = [
    "Снег идёт по крышам тихо",
    "Свисток звенит в ночи",
    "Шарф летит за мною лихо",
    "Мурино, не молчи",
    "Фонари горят над домом",
    "Я пою тебе опять",
]


def tts(text: str, path: Path) -> bool:
    ps = ("Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; "
          "$v=$s.GetInstalledVoices()|?{$_.VoiceInfo.Culture.Name -eq 'ru-RU'}|select -First 1; "
          "if(-not $v){exit 3}; $s.SelectVoice($v.VoiceInfo.Name); $s.Rate=1; "
          f"$s.SetOutputToWaveFile('{path}'); $s.Speak('{text}'); $s.Dispose()")
    r = subprocess.run(["powershell.exe", "-NoProfile", "-Command", ps], capture_output=True)
    return r.returncode == 0 and path.exists()


def formant_voice(text: str, sr: int) -> np.ndarray:
    """Запасной «голос»: гласные формантным синтезом по слогам."""
    F = {"а": (800, 1200), "о": (500, 900), "у": (350, 800), "э": (550, 1700), "и": (300, 2300), "ы": (350, 1500)}
    out = []
    for ch in text.lower():
        dur = 0.16 if ch in "аоуэиыеёюя" else (0.05 if ch.isalpha() else 0.12)
        n = int(dur * sr)
        t = np.arange(n) / sr
        if ch in "аоуэиыеёюя":
            f1, f2 = F.get(ch, (500, 1500))
            src = np.sign(np.sin(2 * np.pi * 180 * t))
            sig = np.sin(2 * np.pi * f1 * t) * 0.6 + np.sin(2 * np.pi * f2 * t) * 0.3
            out.append(src * 0.1 + sig * np.hanning(n))
        elif ch.isalpha():
            out.append(np.random.default_rng(0).normal(0, 0.05, n))
        else:
            out.append(np.zeros(n))
    return np.concatenate(out).astype(np.float32)


def drums(seconds: float) -> np.ndarray:
    n = int(seconds * SR)
    y = np.zeros(n, dtype=np.float32)
    beat = 60 / BPM
    rng = np.random.default_rng(7)
    k = 0
    t = 0.0
    while t < seconds:
        i = int(t * SR)
        L = int(0.25 * SR)
        tt = np.arange(L) / SR
        if k % 2 == 0:  # бочка
            seg = np.sin(2 * np.pi * (50 + 80 * np.exp(-tt * 30)) * tt) * np.exp(-tt * 9)
        else:  # малый
            seg = rng.normal(0, 1, L) * np.exp(-tt * 20) * 0.5
        y[i:i + L] += seg[: max(0, min(L, n - i))].astype(np.float32) * 0.6
        hh = int((t + beat / 2) * SR)
        Lh = int(0.05 * SR)
        if hh + Lh < n:
            y[hh:hh + Lh] += (rng.normal(0, 1, Lh) * np.exp(-np.arange(Lh) / SR * 80) * 0.15).astype(np.float32)
        k += 1
        t += beat
    # бас: квинты по тактам
    tt = np.arange(n) / SR
    notes = [55, 55, 73.4, 65.4]
    bar = 4 * beat
    f = np.array([notes[int(x / bar) % 4] for x in tt])
    y += (np.sin(2 * np.pi * np.cumsum(f) / SR) * 0.25).astype(np.float32)
    return y


def main():
    out_dir = Path(sys.argv[1] if len(sys.argv) > 1 else "projects/_demo")
    out_dir.mkdir(parents=True, exist_ok=True)
    seconds = 40.0
    mix = drums(seconds)
    beat = 60 / BPM
    tmp = Path(tempfile.mkdtemp())
    for i, line in enumerate(LINES):
        start = 4 * beat * (1 + i * 1.5)  # строка каждые 1.5 такта, первая — после вступления
        wav = tmp / f"l{i}.wav"
        if tts(line, wav):
            v, sr = sf.read(wav, dtype="float32")
            if v.ndim > 1:
                v = v.mean(axis=1)
            if sr != SR:
                import librosa

                v = librosa.resample(v, orig_sr=sr, target_sr=SR)
        else:
            v = formant_voice(line, SR)
        v = v / (np.abs(v).max() + 1e-9) * 0.8
        a = int(start * SR)
        mix[a:a + len(v)] += v[: len(mix) - a]
    mix = mix / np.abs(mix).max() * 0.9
    stereo = np.stack([mix, mix], axis=1)
    wav = tmp / "song.wav"
    sf.write(wav, stereo, SR)
    ff = ffmpeg_bin(load_config())
    subprocess.run([ff, "-y", "-loglevel", "error", "-i", str(wav), "-b:a", "192k", str(out_dir / "song.mp3")], check=True)
    (out_dir / "lyrics.txt").write_text("[куплет]\n" + "\n".join(LINES) + "\n", encoding="utf-8")
    print(f"Тестовая песня: {out_dir / 'song.mp3'} ({seconds:.0f} с, {BPM} BPM)")


if __name__ == "__main__":
    main()
