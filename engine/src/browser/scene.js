// GleoF engine — сцена в стиле народной печати: мультиплан-фон плоскими цветами, частицы, камера, бумага.
(function () {
  const G = globalThis.G;
  const W = 1920,
    H = 1080,
    BW = 2880; // фон шире кадра — запас под панораму

  // программный растр: на GPU сглаживание краёв иногда отличается на 1 в паре пикселей, а рендер обязан повторяться
  const CPU = { willReadFrequently: true };

  function canvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }

  // палитра фона (ночь в Мурино, линогравюра)
  const C = {
    ink: "#24160e",
    sky: ["#182b3a", "#1e3546", "#244055", "#2c4c61", "#355a6c"],
    aurora: ["#4f9a72", "#7cc093"],
    moon: "#efdfb4",
    moonShade: "#d8c28e",
    cream: "#eadfc6",
    snowShade: "#c9c6b4",
    snowCut: "#8fa7ad",
    house: ["#2a4454", "#304c5c", "#263d4c"],
    window: "#e8b65a",
    windowCool: "#cfd9c9",
    fir: "#1d3836",
    firLight: "#2d4d48",
    birch: "#e8dcc0",
    lamp: "#f0c062",
    red: "#a8452d",
  };

  G.Scene = class {
    constructor(style, seed) {
      this.S = style;
      this.seed = seed;
      this.rnd = G.prng(seed ^ 0x51ed);
      const rough = (c) => (G.ink?._ready ? G.ink.roughen(c) : c);
      this.layers = [
        { d: 0.05, c: this.bakeSky() },
        { d: 0.3, c: rough(this.bakeFar()) },
        { d: 0.6, c: rough(this.bakeMid()) },
        { d: 0.9, c: rough(this.bakeGround()) },
      ];
      this.fore = { d: 1.3, c: rough(this.bakeFore()) };
      this.stars = Array.from({ length: 80 }, () => ({
        x: this.rnd() * BW,
        y: this.rnd() * 380,
        r: 1.2 + this.rnd() * 2.2,
        cross: this.rnd() < 0.25,
        w: 1 + this.rnd() * 3,
        ph: this.rnd() * 6.28,
      }));
      this.snow = [0.5, 1.0, 1.4].map((d, band) =>
        Array.from({ length: [120, 80, 34][band] }, () => ({
          x: this.rnd() * BW,
          y: this.rnd() * H,
          s: [2, 3.4, 6][band] * (0.7 + this.rnd() * 0.6),
          v: [45, 80, 130][band] * (0.8 + this.rnd() * 0.4),
          a: 10 + this.rnd() * 30,
          f: 0.5 + this.rnd(),
          ph: this.rnd() * 6.28,
          rot: this.rnd() * 3,
          d,
        }))
      );
      this.vignette = this.bakeVignette();
      this.paper = G.ink ? G.ink.paper(960, 540, seed * 3 + 1) : null;
      this.specks = G.ink ? [0, 1, 2].map((i) => G.ink.specks(W, H, seed * 5 + i, 2600)) : [];
    }

    // волнистая граница цветовых полос
    _band(x, y0, y1, color, amp, freq, ph) {
      x.fillStyle = color;
      x.beginPath();
      x.moveTo(0, y1);
      for (let px = 0; px <= BW; px += 24) x.lineTo(px, y0 + Math.sin(px * freq + ph) * amp + Math.sin(px * freq * 2.7 + ph) * amp * 0.3);
      x.lineTo(BW, y1);
      x.closePath();
      x.fill();
    }

    // ---- запекание слоёв (один раз)
    bakeSky() {
      const c = canvas(BW, H),
        x = c.getContext("2d", CPU);
      x.fillStyle = C.sky[0];
      x.fillRect(0, 0, BW, H);
      C.sky.forEach((col, i) => i && this._band(x, 120 + i * 150, H, col, 14, 0.004, i * 1.7));
      // северное сияние: волнистые ленты с вертикальными «нитями»
      for (let k = 0; k < 2; k++) {
        const y0 = 120 + k * 70;
        x.save();
        x.globalAlpha = k ? 0.45 : 0.6;
        x.fillStyle = C.aurora[k];
        x.beginPath();
        for (let px = 0; px <= BW; px += 20) x.lineTo(px, y0 + Math.sin(px * 0.0025 + k * 2) * 60 + Math.sin(px * 0.007) * 18);
        for (let px = BW; px >= 0; px -= 20) x.lineTo(px, y0 + 70 + Math.sin(px * 0.0025 + k * 2 + 0.4) * 60);
        x.closePath();
        x.fill();
        x.clip();
        x.strokeStyle = C.sky[1];
        x.lineWidth = 3;
        for (let px = 0; px <= BW; px += 11 + this.rnd() * 10) {
          x.beginPath();
          x.moveTo(px, y0 - 80);
          x.lineTo(px + 6, y0 + 160);
          x.stroke();
        }
        x.restore();
      }
      // луна: кольца ореола плоскими кругами, диск с выборками и оленем
      const mx = BW * 0.68,
        my = 175;
      for (const [r, a] of [
        [190, 0.08],
        [140, 0.12],
        [100, 0.18],
      ]) {
        x.fillStyle = `rgba(239,223,180,${a})`;
        x.beginPath();
        x.arc(mx, my, r, 0, Math.PI * 2);
        x.fill();
      }
      x.fillStyle = C.moon;
      x.beginPath();
      x.arc(mx, my, 72, 0, Math.PI * 2);
      x.fill();
      x.strokeStyle = C.ink;
      x.lineWidth = 5;
      x.stroke();
      x.save();
      x.clip();
      G.ink?.hatch(x, [mx - 80, my - 80, mx + 80, my + 80], 8, -0.7, C.moonShade, 2.5, 0.6);
      x.restore();
      // олень на луне (силуэт)
      x.save();
      x.translate(mx - 6, my + 26);
      x.fillStyle = C.ink;
      x.beginPath();
      x.moveTo(-34, 0);
      x.lineTo(-30, -22);
      x.lineTo(14, -24);
      x.lineTo(22, -40);
      x.lineTo(32, -38);
      x.lineTo(26, -20);
      x.lineTo(22, 0);
      x.lineTo(16, 0);
      x.lineTo(14, -12);
      x.lineTo(-22, -12);
      x.lineTo(-26, 0);
      x.closePath();
      x.fill();
      x.lineWidth = 3;
      x.strokeStyle = C.ink;
      x.beginPath();
      x.moveTo(24, -40);
      x.lineTo(14, -60);
      x.moveTo(18, -52);
      x.lineTo(8, -56);
      x.moveTo(28, -40);
      x.lineTo(40, -60);
      x.moveTo(35, -52);
      x.lineTo(46, -54);
      x.stroke();
      x.restore();
      return c;
    }

    bakeFar() {
      // панельные многоэтажки Мурино: плоские цвета, тёплые окна, роспись-олень на торце
      const c = canvas(BW, H),
        x = c.getContext("2d", CPU);
      const base = 770;
      let px = -40,
        n = 0;
      x.lineWidth = 4;
      x.strokeStyle = C.ink;
      while (px < BW) {
        const w = 150 + this.rnd() * 130,
          h = 280 + this.rnd() * 280;
        x.fillStyle = C.house[n % 3];
        x.beginPath();
        x.rect(px, base - h, w, h + 40);
        x.fill();
        x.stroke();
        // антенна
        x.beginPath();
        x.moveTo(px + w * 0.7, base - h);
        x.lineTo(px + w * 0.7, base - h - 26);
        x.moveTo(px + w * 0.7 - 10, base - h - 18);
        x.lineTo(px + w * 0.7 + 10, base - h - 18);
        x.stroke();
        const mural = n === 3 && w > 190;
        for (let wy = base - h + 20; wy < base - 20; wy += 26)
          for (let wx = px + 12; wx < px + w - 16; wx += 22) {
            if (mural && wx > px + w * 0.25 && wx < px + w * 0.8 && wy < base - h + 190) continue;
            if (this.rnd() < 0.34) {
              x.fillStyle = this.rnd() < 0.85 ? C.window : C.windowCool;
              x.fillRect(wx, wy, 11, 14);
            }
          }
        if (mural) {
          // роспись на стене: кремовый олень
          x.save();
          x.translate(px + w * 0.52, base - h + 150);
          x.fillStyle = C.cream;
          x.beginPath();
          x.moveTo(-40, 0);
          x.lineTo(-36, -34);
          x.lineTo(20, -36);
          x.lineTo(30, -60);
          x.lineTo(42, -58);
          x.lineTo(34, -30);
          x.lineTo(30, 0);
          x.lineTo(22, 0);
          x.lineTo(18, -18);
          x.lineTo(-26, -18);
          x.lineTo(-30, 0);
          x.fill();
          x.strokeStyle = C.cream;
          x.lineWidth = 5;
          x.beginPath();
          x.moveTo(32, -60);
          x.lineTo(20, -96);
          x.moveTo(26, -80);
          x.lineTo(10, -86);
          x.moveTo(38, -60);
          x.lineTo(56, -94);
          x.moveTo(48, -80);
          x.lineTo(62, -82);
          x.stroke();
          x.restore();
          x.strokeStyle = C.ink;
          x.lineWidth = 4;
        }
        px += w + 16 + this.rnd() * 34;
        n++;
      }
      return c;
    }

    _fir(x, cx, base, h) {
      const tiers = 4;
      for (let k = 0; k < tiers; k++) {
        const ty = base - (h * k) / tiers - h * 0.12,
          tw = (h * 0.42 * (tiers - k)) / tiers + 14;
        x.beginPath();
        x.moveTo(cx - tw, ty);
        x.lineTo(cx, ty - h * 0.42);
        x.lineTo(cx + tw, ty);
        x.closePath();
        x.fillStyle = k % 2 ? C.firLight : C.fir;
        x.fill();
        x.strokeStyle = C.ink;
        x.lineWidth = 3;
        x.stroke();
        // снег на ярусе: кремовые зубцы
        x.fillStyle = C.cream;
        x.beginPath();
        x.moveTo(cx - tw + 4, ty - 2);
        for (let s = 0; s <= 6; s++) x.lineTo(cx - tw + 4 + ((tw * 2 - 8) * s) / 6, ty - 2 - (s % 2) * 9);
        x.lineTo(cx + tw - 4, ty - 2);
        x.fill();
      }
      x.fillStyle = C.ink;
      x.fillRect(cx - 5, base - h * 0.14, 10, h * 0.14);
    }

    bakeMid() {
      const c = canvas(BW, H),
        x = c.getContext("2d", CPU);
      // сугробы-холмы
      x.fillStyle = C.snowShade;
      x.beginPath();
      x.moveTo(0, H);
      for (let px = 0; px <= BW; px += 40) x.lineTo(px, 780 + Math.sin(px * 0.004) * 18 + Math.sin(px * 0.013) * 8);
      x.lineTo(BW, H);
      x.closePath();
      x.fill();
      x.strokeStyle = C.ink;
      x.lineWidth = 4;
      x.stroke();
      const items = Array.from({ length: 18 }, () => ({ tx: this.rnd() * BW, kind: this.rnd(), h: this.rnd() }));
      for (const it of items) {
        const base = 800;
        if (it.kind < 0.45) {
          this._fir(x, it.tx, base, 200 + it.h * 160);
        } else if (it.kind < 0.65) {
          // фонарь: свет плоскими кольцами
          const th = 230 + it.h * 100,
            lx = it.tx + 26,
            ly = base - th + 10;
          for (const [r, a] of [
            [120, 0.1],
            [80, 0.16],
            [46, 0.26],
          ]) {
            x.fillStyle = `rgba(240,192,98,${a})`;
            x.beginPath();
            x.arc(lx, ly, r, 0, Math.PI * 2);
            x.fill();
          }
          x.strokeStyle = C.ink;
          x.lineWidth = 7;
          x.beginPath();
          x.moveTo(it.tx, base);
          x.lineTo(it.tx, base - th);
          x.lineTo(lx, base - th);
          x.stroke();
          x.fillStyle = C.lamp;
          x.beginPath();
          x.arc(lx, ly, 11, 0, Math.PI * 2);
          x.fill();
          x.lineWidth = 3;
          x.stroke();
        } else {
          // берёза
          const th = 220 + it.h * 140,
            tx = it.tx;
          x.fillStyle = C.birch;
          x.strokeStyle = C.ink;
          x.lineWidth = 3;
          x.beginPath();
          x.roundRect(tx - 10, base - th, 20, th, 6);
          x.fill();
          x.stroke();
          x.fillStyle = C.ink;
          for (let m = base - th + 20; m < base - 10; m += 24 + this.rnd() * 20) {
            x.beginPath();
            G.ink?.gouge(x, { x: tx - 2 + this.rnd() * 6, y: m, len: 10 + this.rnd() * 8, w: 2.4, ang: 0.1 });
            x.fill();
          }
          x.lineWidth = 2.5;
          for (let b = 0; b < 6; b++) {
            const by = base - th + 10 + b * 18,
              s = b % 2 ? 1 : -1;
            x.beginPath();
            x.moveTo(tx, by);
            x.quadraticCurveTo(tx + s * 30, by - 20, tx + s * 52, by + 8);
            x.stroke();
          }
        }
      }
      return c;
    }

    bakeGround() {
      const c = canvas(BW, H),
        x = c.getContext("2d", CPU);
      x.fillStyle = C.cream;
      x.beginPath();
      x.moveTo(0, H);
      for (let px = 0; px <= BW; px += 60) x.lineTo(px, 862 + Math.sin(px * 0.003 + 1) * 10);
      x.lineTo(BW, H);
      x.closePath();
      x.fill();
      x.strokeStyle = C.ink;
      x.lineWidth = 4;
      x.stroke();
      x.save();
      x.clip();
      // вырезанные полосы снега
      const marks = G.ink ? G.ink.marks(this.rnd, [0, 880, BW, H], 160, { len: 70, w: 4, ang: 0, spread: 0.15 }) : [];
      G.ink?.drawMarks(x, marks, C.snowCut, 0.8);
      x.restore();
      return c;
    }

    bakeFore() {
      const c = canvas(BW, H),
        x = c.getContext("2d", CPU);
      for (const [cx, w, h] of [
        [BW / 2 - 1100, 540, 160],
        [BW / 2 + 1150, 580, 180],
      ]) {
        x.beginPath();
        x.moveTo(cx - w / 2, H + 10);
        x.bezierCurveTo(cx - w / 3, H - h, cx + w / 3, H - h * 1.1, cx + w / 2, H + 10);
        x.closePath();
        x.fillStyle = C.cream;
        x.fill();
        x.save();
        x.clip();
        const m = G.ink ? G.ink.marks(this.rnd, [cx - w / 2, H - h, cx + w / 2, H], 30, { len: 50, w: 4, ang: -0.1, spread: 0.3 }) : [];
        G.ink?.drawMarks(x, m, C.snowCut, 0.9);
        x.restore();
        x.strokeStyle = C.ink;
        x.lineWidth = 6;
        x.stroke();
      }
      return c;
    }

    bakeVignette() {
      const c = canvas(W, H),
        x = c.getContext("2d", CPU);
      const g = x.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, H * 0.98);
      g.addColorStop(0, "rgba(36,22,14,0)");
      g.addColorStop(1, "rgba(36,22,14,0.5)");
      x.fillStyle = g;
      x.fillRect(0, 0, W, H);
      return c;
    }

    // ---- камера: матрица для слоя глубины d
    camera(shot, t) {
      const cam = shot.camera || {};
      const dur = Math.max(0.001, shot.end - shot.start);
      const u = G.ease.inOut(G.clamp((t - shot.start) / dur, 0, 1));
      const z = cam.zoom ? G.lerp(cam.zoom[0], cam.zoom[1], u) : 1.04;
      const px = cam.x ? G.lerp(cam.x[0], cam.x[1], u) * W : 0;
      const focus = cam.target === "face" ? { x: 960, y: 420 } : { x: 960, y: 600 };
      // «живая» камера: лёгкий дрейф — ни одного статичного кадра
      const drift = { x: Math.sin(t * 0.37) * 8, y: Math.sin(t * 0.29 + 1) * 5 };
      const shake = cam.shake ? cam.shake * Math.sin(t * 60) : 0;
      return (d) => {
        const Z = 1 + (z - 1) * d;
        return new DOMMatrix()
          .translate(focus.x, focus.y)
          .scale(Z)
          .translate(-focus.x, -focus.y)
          .translate(-(px + drift.x) * d + shake, -drift.y * d);
      };
    }

    drawBackground(ctx, camFn, t) {
      for (const L of this.layers) {
        ctx.setTransform(camFn(L.d));
        ctx.drawImage(L.c, -(BW - W) / 2, 0);
        if (L.d === 0.05) {
          ctx.fillStyle = C.moon;
          ctx.strokeStyle = C.moon;
          ctx.lineWidth = 2;
          for (const s of this.stars) {
            ctx.globalAlpha = 0.5 + 0.5 * Math.abs(Math.sin(t * s.w + s.ph));
            const sx = s.x - (BW - W) / 2;
            if (s.cross) {
              ctx.beginPath();
              ctx.moveTo(sx - s.r * 3, s.y);
              ctx.lineTo(sx + s.r * 3, s.y);
              ctx.moveTo(sx, s.y - s.r * 3);
              ctx.lineTo(sx, s.y + s.r * 3);
              ctx.stroke();
            } else {
              ctx.beginPath();
              ctx.arc(sx, s.y, s.r, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.globalAlpha = 1;
        }
      }
      this.drawSnow(ctx, camFn, t, 0);
    }

    drawForeground(ctx, camFn, t) {
      this.drawSnow(ctx, camFn, t, 1);
      ctx.setTransform(camFn(this.fore.d));
      ctx.drawImage(this.fore.c, -(BW - W) / 2, 0);
      this.drawSnow(ctx, camFn, t, 2);
    }

    // снег без состояния: позиция — функция времени (детерминированно, можно рендерить с любого кадра)
    drawSnow(ctx, camFn, t, band) {
      const wind = 30 + 25 * Math.sin(t * 0.21);
      const flakes = this.snow[band];
      ctx.setTransform(camFn(flakes[0].d));
      ctx.fillStyle = "#f4ead2";
      ctx.globalAlpha = [0.6, 0.85, 0.95][band];
      ctx.beginPath();
      for (const f of flakes) {
        let x = (f.x + wind * t * f.d + Math.sin(t * f.f + f.ph) * f.a) % BW;
        if (x < 0) x += BW;
        const y = (f.y + f.v * t) % (H + 20);
        // снежинка-«клякса» печати: чуть неровный эллипс
        ctx.moveTo(x - (BW - W) / 2 + f.s, y - 10);
        ctx.ellipse(x - (BW - W) / 2, y - 10, f.s, f.s * 0.8, f.rot + t * 0.5, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // бумага и краска: виньетка, фактура бумаги, крапины и «непропечатки»
    post(ctx, frame) {
      const cw = ctx.canvas.width,
        ch = ctx.canvas.height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.vignette, 0, 0, cw, ch);
      if (this.paper) {
        ctx.globalCompositeOperation = "overlay";
        ctx.globalAlpha = (this.S.grain ?? 0.12) * 3;
        ctx.drawImage(this.paper, 0, 0, cw, ch);
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 0.9;
        // крапины «кипят» вместе с линией (раз в 3 кадра)
        ctx.drawImage(this.specks[Math.floor(frame / 3) % this.specks.length], 0, 0, cw, ch);
        ctx.globalAlpha = 1;
      }
    }
  };
})();
