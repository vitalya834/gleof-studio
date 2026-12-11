"""M3 (задел этапа 3): промпты для набора куклы и проверка присланных PNG."""
from __future__ import annotations

from pathlib import Path

from .core import ROOT

MOUTHS = {"A": "губы сомкнуты (м, б, п)", "B": "чуть открыт, видны зубы (и, с, з)", "C": "открыт средне (э)",
          "D": "широко открыт (а)", "E": "округлый (о)", "F": "трубочка (у)", "G": "верхние зубы на нижней губе (ф, в)",
          "H": "открыт, язык вверх (л)", "X": "покой, закрыт"}
VIEWS = {"front": "анфас", "3q": "три четверти", "profile": "профиль"}

KIT = (
    [f"head_{v}.png" for v in VIEWS] + ["torso.png"]
    + [f"{p}_{s}.png" for s in ("L", "R") for p in ("upperarm", "forearm", "hand", "thigh", "shin", "foot")]
    + [f"mouth_{v}_{m}.png" for v in VIEWS for m in MOUTHS]
    + [f"eyes_{e}.png" for e in ("open", "squint", "closed", "surprised")]
    + [f"brows_{e}.png" for e in ("neutral", "joy", "sad", "angry")]
    + ["hair_strand_1.png", "hair_strand_2.png", "scarf_tail.png", "whistle.png"]
)


def cmd_kit(action: str, character: str) -> None:
    cdir = ROOT / "characters" / character
    card = (cdir / "card.md").read_text(encoding="utf-8") if (cdir / "card.md").exists() else ""
    traits = " ".join(l[3:].strip() for l in card.splitlines() if l[:2].strip().rstrip(".").isdigit())
    if action == "prompts":
        base = ("Плоская 2D-иллюстрация для перекладной анимации, стиль GleoF-folk: тёмный контур 5px, плоские заливки, "
                "без теней на фоне, ПРОЗРАЧНЫЙ фон PNG, одинаковый масштаб для всех деталей. Персонаж: " + traits)
        out = [f"# Промпты набора «{character}»\n", f"Карточка героя вшита в каждый промпт: {traits}\n"]
        out.append(f"## Головы\n" + "\n".join(f"- head_{k}.png — {base} Голова без рта, ракурс {v}." for k, v in VIEWS.items()))
        out.append(f"## Рты (для каждого ракурса)\n" + "\n".join(
            f"- mouth_<ракурс>_{m}.png — {base} Только рот, форма: {d}." for m, d in MOUTHS.items()))
        out.append("## Тело и суставы\n- Каждая деталь отдельно, с запасом-кругом на суставе (для поворота без разрывов): "
                   "плечо, предплечье, кисть, бедро, голень, стопа — левые и правые.")
        out.append("## Фоны слоями (2400–3200 px)\n- небо, дальний план, средний план, ближний план + маски окон и фонарей.")
        path = cdir / "kit_prompts.md"
        path.write_text("\n\n".join(out), encoding="utf-8")
        print(f"[M3] промпты: {path.relative_to(ROOT)}")
    else:
        kit = cdir / "kit"
        have = {p.name for p in kit.glob("*.png")} if kit.exists() else set()
        missing = [k for k in KIT if k not in have]
        bad = []
        try:
            from PIL import Image

            for name in sorted(have):
                im = Image.open(kit / name)
                if im.mode != "RGBA":
                    bad.append(f"{name}: нет прозрачности ({im.mode})")
        except ImportError:
            print("  (pip install pillow — для проверки прозрачности)")
        print(f"[M3] набор {character}: есть {len(have)}/{len(KIT)}; нет: {len(missing)}")
        for m in missing[:20]:
            print("  нет:", m)
        for b in bad:
            print("  ошибка:", b)
