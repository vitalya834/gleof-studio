// GleoF engine — библиотека движений: поза куклы как функция времени (параметрами, не покадрово)
(function () {
  const G = globalThis.G;

  // параметры действий: сколько качать, кивать, жестикулировать
  const ACTIONS = {
    idle: { bounce: 0.0, nod: 0.35, sway: 0.5, gestures: 0, pump: 0, turns: 0.6 },
    sing: { bounce: 0.25, nod: 1.0, sway: 1.0, gestures: 1, pump: 0, turns: 1 },
    "sing-bounce": { bounce: 1.0, nod: 1.0, sway: 0.6, gestures: 0.6, pump: 1, turns: 1 },
    dance: { bounce: 1.0, nod: 1.2, sway: 1.6, gestures: 0.3, pump: 1, turns: 1.3 },
  };

  G.Animator = class {
    constructor(shot, data, seed) {
      this.shot = shot;
      this.data = data;
      this.A = ACTIONS[shot.action] || ACTIONS.sing;
      const rnd = G.prng(seed ^ G.hash(shot.id));
      this.rnd = rnd;
      const t0 = shot.start - 1.5,
        t1 = shot.end + 0.5;
      const beats = (data.structure?.beats || []).filter((b) => b > t0 - 2 && b < t1 + 2);
      this.beats = beats;
      this.beatPeriod = data.structure?.tempo ? 60 / data.structure.tempo : 0.5;
      this.envFps = data.envelope?.fps || 24;
      this.env = data.envelope?.values || [];

      // повороты головы: резкий поворот с захлёстом (outBack) — пружины волос/шарфа отыгрывают
      const turnVals = [0.5, -0.45, 0.1, 0.35, -0.3, 0];
      this.turnKeys = [{ t: t0, v: 0 }];
      let t = t0 + 1 + rnd() * 1.5,
        k = Math.floor(rnd() * turnVals.length);
      while (t < t1) {
        const v = turnVals[k++ % turnVals.length] * this.A.turns;
        this.turnKeys.push({ t: t, v: this.turnKeys[this.turnKeys.length - 1].v, ease: "inOut" });
        this.turnKeys.push({ t: t + 0.32, v, ease: "outBack" });
        t += 2.2 + rnd() * 2.8;
      }

      // моргание каждые 3–6 с
      this.blinks = [];
      for (let b = t0 + rnd() * 2; b < t1; b += 3 + rnd() * 3) this.blinks.push(b);

      // жесты рук на началах строк
      const words = (data.words || []).filter((w) => w.end > t0 && w.start < t1 && (w.performer || "hero") === "hero");
      const lineStarts = [];
      let lastLine = null;
      for (const w of words) {
        if (w.line !== lastLine) {
          lineStarts.push(w.start);
          lastLine = w.line;
        }
      }
      if (!lineStarts.length && words.length) lineStarts.push(words[0].start);
      this.gestures = lineStarts.map((ts, i) => ({
        t: ts - 0.18, // упреждение: рука идёт чуть раньше слова
        dur: 1.1 + rnd() * 0.9,
        hand: i % 2 ? "L" : "R",
        kind: Math.floor(rnd() * 3),
      }));
      this.saccades = [];
      for (let s = t0; s < t1; s += 0.9 + rnd() * 1.6) this.saccades.push({ t: s, x: (rnd() - 0.5) * 0.6, y: (rnd() - 0.5) * 0.4 });
    }

    envAt(t) {
      const i = Math.floor(t * this.envFps);
      return this.env[i] || 0;
    }

    beatPulse(t, width, delay = 0) {
      const b = G.nearest(this.beats, t - delay);
      return b == null ? 0 : G.pulse(t - delay, b, width);
    }

    gestureTarget(t, hand, rest) {
      if (!this.A.gestures) return rest;
      for (const g of this.gestures) {
        if (g.hand !== hand) continue;
        const u = (t - g.t) / g.dur;
        if (u < 0 || u > 1) continue;
        const s = hand === "R" ? 1 : -1;
        const targets = [
          { x: s * 250, y: -150 }, // рука в сторону, ладонь открыта
          { x: s * 30, y: -120 }, // к груди
          { x: s * 175, y: -370 }, // вверх
        ];
        const tg = targets[g.kind];
        // вход с захлёстом, удержание, мягкий уход
        let w;
        if (u < 0.25) w = G.ease.outBack(u / 0.25, 1.4);
        else if (u < 0.7) w = 1;
        else w = 1 - G.ease.inOut((u - 0.7) / 0.3);
        w *= this.A.gestures;
        return { x: G.lerp(rest.x, tg.x, w), y: G.lerp(rest.y, tg.y, w) };
      }
      return rest;
    }

    pose(t, viseme) {
      const A = this.A;
      const env = this.envAt(t);
      // подскок на долях: упреждение (приподнялся) → удар (присел, сплющился) → захлёст
      const hit = this.beatPulse(t, 0.07);
      const pre = this.beatPulse(t, 0.05, -0.16);
      const after = this.beatPulse(t, 0.09, 0.14);
      const bounce = A.bounce;
      const breathe = Math.sin((2 * Math.PI * t) / 3.4);
      const hipDip = 3 * breathe + bounce * (26 * hit - 8 * pre - 6 * after);
      const squash = bounce * (0.05 * hit - 0.03 * pre - 0.015 * after);
      const sx = 1 + squash * 0.6,
        sy = 1 - squash;

      // покачивание в полтемпа
      const b0 = this.beats.length ? this.beats[0] : 0;
      const phase = (t - b0) / (this.beatPeriod * 2);
      const sway = Math.sin(Math.PI * 2 * phase * 0.5) * A.sway;

      const turn = G.track(this.turnKeys, t, 0);
      const nod = A.nod * (5 * this.beatPulse(t, 0.08, 0.05) - 1.5 * this.beatPulse(t, 0.06, -0.12));
      const headRot = -turn * 7 + nod + sway * 2.5 + 1.2 * Math.sin((2 * Math.PI * t) / 4.7) + env * 2;
      const torsoRot = sway * 3 + 1.2 * breathe * 0.5;

      const pump = A.pump * 34 * this.beatPulse(t, 0.08, 0.02);
      const restL = { x: -112, y: 4 - pump + breathe * 2 },
        restR = { x: 112, y: 4 - pump + breathe * 2 };
      const handL = this.gestureTarget(t, "L", restL);
      const handR = this.gestureTarget(t, "R", restR);

      // моргание: открыт → прищур → закрыт → прищур → открыт (≈0.17 с)
      let eyeOpen = 1;
      for (const b of this.blinks) {
        const u = (t - b) / 0.17;
        if (u >= 0 && u <= 1) eyeOpen = Math.min(eyeOpen, Math.abs(u - 0.5) * 2 < 0.35 ? 0 : 0.45);
      }
      const emo = this.shot.emotion || "neutral";
      if (emo === "joy" && env > 0.85) eyeOpen = Math.min(eyeOpen, 0.6); // счастливый прищур на громких нотах
      let sac = { x: 0, y: 0 };
      for (const s of this.saccades) if (s.t <= t) sac = s;

      return {
        x: 960,
        y: 990,
        sx,
        sy,
        facing: 1,
        hipDip,
        torsoRot,
        headRot,
        headTurn: turn,
        handL,
        handR,
        viseme,
        emotion: emo,
        eyeOpen,
        lookX: G.clamp(turn * 0.9 + sac.x, -1, 1),
        lookY: sac.y,
        browRaise: G.clamp((env - 0.7) * 3, 0, 1),
      };
    }
  };
})();
