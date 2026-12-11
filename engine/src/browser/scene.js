// GleoF engine — сцена: мультиплан-фон, частицы, камера, пост-обработка стиля
(function () {
  const G = globalThis.G;
  const W = 1920,
    H = 1080,
    BW = 2880; // фон шире кадра — запас под панораму

  function canvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }

  G.Scene = class {
    constructor(style, seed) {
      this.S = style;
      this.seed = seed;
      this.rnd = G.prng(seed ^ 0x51ed);
      this.layers = [
        { d: 0.05, c: this.bakeSky() },
        { d: 0.3, c: this.bakeFar() },
        { d: 0.6, c: this.bakeMid() },
        { d: 0.9, c: this.bakeGround() },
      ];
      this.fore = { d: 1.3, c: this.bakeFore() };
      this.stars = Array.from({ length: 90 }, () => ({
        x: this.rnd() * BW,
        y: this.rnd() * 420,
        r: 0.8 + this.rnd() * 2,
        w: 1 + this.rnd() * 3,
        ph: this.rnd() * 6.28,
      }));
      this.snow = [0.5, 1.0, 1.4].map((d, band) =>
        Array.from({ length: [140, 90, 40][band] }, () => ({
          x: this.rnd() * BW,
          y: this.rnd() * H,
          s: [1.8, 3.2, 6][band] * (0.7 + this.rnd() * 0.6),
          v: [45, 80, 130][band] * (0.8 + this.rnd() * 0.4),
          a: 10 + this.rnd() * 30,
          f: 0.5 + this.rnd(),
          ph: this.rnd() * 6.28,
          d,
        }))
      );
      this.vignette = this.bakeVignette();
      this.grain = [0, 1, 2, 3].map((i) => this.bakeGrain(i));
    }

    // ---- запекание слоёв (один раз)
    bakeSky() {
      const c = canvas(BW, H),
        x = c.getContext("2d");
      const g = x.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "#141a3a");
      g.addColorStop(0.55, "#2c3470");
      g.addColorStop(1, "#5a5f9e");
      x.fillStyle = g;
      x.fillRect(0, 0, BW, H);
      // луна со свечением
      const mx = BW * 0.68,
        my = 170;
      const glow = x.createRadialGradient(mx, my, 20, mx, my, 260);
      glow.addColorStop(0, "rgba(255,240,200,0.55)");
      glow.addColorStop(1, "rgba(255,240,200,0)");
      x.fillStyle = glow;
      x.fillRect(mx - 300, my - 300, 600, 600);
      x.fillStyle = "#fff4d6";
      x.beginPath();
      x.arc(mx, my, 62, 0, Math.PI * 2);
      x.fill();
      x.fillStyle = "rgba(200,190,160,0.5)";
      for (const [dx, dy, r] of [[-18, -10, 12], [20, 14, 9], [6, -26, 6]]) {
        x.beginPath();
        x.arc(mx + dx, my + dy, r, 0, Math.PI * 2);
        x.fill();
      }
      return c;
    }

    bakeFar() {
      // многоэтажки на горизонте с горящими окнами
      const c = canvas(BW, H),
        x = c.getContext("2d");
      const glow = canvas(BW, H),
        gx = glow.getContext("2d");
      const base = 760;
      let px = -40;
      while (px < BW) {
        const w = 140 + this.rnd() * 120,
          h = 260 + this.rnd() * 300;
        x.fillStyle = this.rnd() > 0.5 ? "#252c5c" : "#2b3266";
        x.fillRect(px, base - h, w, h + 40);
        x.fillStyle = "#1d2350";
        x.fillRect(px, base - h - 10, w, 12);
        for (let wy = base - h + 18; wy < base - 20; wy += 24)
          for (let wx = px + 12; wx < px + w - 14; wx += 20) {
            if (this.rnd() < 0.32) {
              const col = this.rnd() < 0.8 ? "#ffcf6b" : "#9fd3ff";
              x.fillStyle = col;
              x.fillRect(wx, wy, 10, 13);
              gx.fillStyle = col;
              gx.fillRect(wx - 3, wy - 3, 16, 19);
            }
          }
        px += w + 18 + this.rnd() * 30;
      }
      x.save();
      x.globalCompositeOperation = "lighter";
      x.filter = "blur(6px)";
      x.globalAlpha = 0.6;
      x.drawImage(glow, 0, 0);
      x.restore();
      // фокусное размытие дальнего плана
      const out = canvas(BW, H),
        o = out.getContext("2d");
      o.filter = "blur(1.5px)";
      o.drawImage(c, 0, 0);
      return out;
    }

    bakeMid() {
      const c = canvas(BW, H),
        x = c.getContext("2d");
      // сугробы-холмы
      x.fillStyle = "#b9c3e6";
      x.beginPath();
      x.moveTo(0, H);
      for (let px = 0; px <= BW; px += 40) x.lineTo(px, 770 + Math.sin(px * 0.004) * 18 + Math.sin(px * 0.013) * 8);
      x.lineTo(BW, H);
      x.fill();
      // берёзы и фонари
      for (let i = 0; i < 16; i++) {
        const tx = this.rnd() * BW,
          th = 220 + this.rnd() * 140,
          base = 790;
        if (this.rnd() < 0.35) {
          // фонарь со светом
          x.strokeStyle = "#1d1a24";
          x.lineWidth = 7;
          x.beginPath();
          x.moveTo(tx, base);
          x.lineTo(tx, base - th);
          x.lineTo(tx + 26, base - th);
          x.stroke();
          const g = x.createRadialGradient(tx + 26, base - th + 10, 4, tx + 26, base - th + 10, 140);
          g.addColorStop(0, "rgba(255,214,120,0.85)");
          g.addColorStop(1, "rgba(255,214,120,0)");
          x.fillStyle = g;
          x.fillRect(tx - 120, base - th - 130, 300, 300);
          x.fillStyle = "#ffe3a0";
          x.beginPath();
          x.arc(tx + 26, base - th + 8, 9, 0, Math.PI * 2);
          x.fill();
        } else {
          x.fillStyle = "#eef0f6";
          x.strokeStyle = "#1d1a24";
          x.lineWidth = 3;
          x.beginPath();
          x.roundRect(tx - 9, base - th, 18, th, 6);
          x.fill();
          x.stroke();
          x.fillStyle = "#1d1a24";
          for (let m = base - th + 20; m < base - 10; m += 26 + this.rnd() * 20) x.fillRect(tx - 9 + this.rnd() * 6, m, 7 + this.rnd() * 6, 3);
          x.strokeStyle = "#3a3346";
          x.lineWidth = 2;
          for (let b = 0; b < 6; b++) {
            const by = base - th + 10 + b * 18,
              s = b % 2 ? 1 : -1;
            x.beginPath();
            x.moveTo(tx, by);
            x.quadraticCurveTo(tx + s * 30, by - 20, tx + s * 50, by + 10);
            x.stroke();
          }
        }
      }
      return c;
    }

    bakeGround() {
      const c = canvas(BW, H),
        x = c.getContext("2d");
      const g = x.createLinearGradient(0, 820, 0, H);
      g.addColorStop(0, "#d4dcf2");
      g.addColorStop(1, "#eef2fb");
      x.fillStyle = g;
      x.beginPath();
      x.moveTo(0, H);
      for (let px = 0; px <= BW; px += 60) x.lineTo(px, 860 + Math.sin(px * 0.003 + 1) * 10);
      x.lineTo(BW, H);
      x.fill();
      x.strokeStyle = "rgba(120,130,190,0.35)";
      x.lineWidth = 3;
      for (let i = 0; i < 30; i++) {
        const sx = this.rnd() * BW,
          sy = 900 + this.rnd() * 160;
        x.beginPath();
        x.moveTo(sx, sy);
        x.quadraticCurveTo(sx + 40, sy - 6, sx + 80 + this.rnd() * 60, sy);
        x.stroke();
      }
      return c;
    }

    bakeFore() {
      const c = canvas(BW, H),
        x = c.getContext("2d");
      x.fillStyle = "#c3cdea";
      x.strokeStyle = "#1d1a24";
      x.lineWidth = 5;
      for (const [cx, w, h] of [[BW / 2 - 1100, 520, 150], [BW / 2 + 1150, 560, 170]]) {
        x.beginPath();
        x.moveTo(cx - w / 2, H + 10);
        x.bezierCurveTo(cx - w / 3, H - h, cx + w / 3, H - h * 1.1, cx + w / 2, H + 10);
        x.closePath();
        x.fill();
        x.stroke();
      }
      return c;
    }

    bakeVignette() {
      const c = canvas(W, H),
        x = c.getContext("2d");
      const g = x.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.95);
      g.addColorStop(0, "rgba(10,8,30,0)");
      g.addColorStop(1, "rgba(10,8,30,0.55)");
      x.fillStyle = g;
      x.fillRect(0, 0, W, H);
      return c;
    }

    bakeGrain(i) {
      const w = 480,
        h = 270;
      const c = canvas(w, h),
        x = c.getContext("2d");
      const img = x.createImageData(w, h);
      const r = G.prng(this.seed * 7 + i);
      for (let p = 0; p < img.data.length; p += 4) {
        const v = 128 + (r() - 0.5) * 120;
        img.data[p] = img.data[p + 1] = img.data[p + 2] = v;
        img.data[p + 3] = 255;
      }
      x.putImageData(img, 0, 0);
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
          for (const s of this.stars) {
            ctx.globalAlpha = 0.45 + 0.55 * Math.abs(Math.sin(t * s.w + s.ph));
            ctx.fillStyle = "#fff8e0";
            ctx.beginPath();
            ctx.arc(s.x - (BW - W) / 2, s.y, s.r, 0, Math.PI * 2);
            ctx.fill();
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
      ctx.fillStyle = "#ffffff";
      ctx.globalAlpha = [0.55, 0.8, 0.9][band];
      for (const f of flakes) {
        let x = (f.x + wind * t * f.d + Math.sin(t * f.f + f.ph) * f.a) % BW;
        if (x < 0) x += BW;
        const y = (f.y + f.v * t) % (H + 20);
        ctx.beginPath();
        ctx.arc(x - (BW - W) / 2, y - 10, f.s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    post(ctx, frame) {
      const cw = ctx.canvas.width,
        ch = ctx.canvas.height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.vignette, 0, 0, cw, ch);
      ctx.globalCompositeOperation = "overlay";
      ctx.globalAlpha = this.S.grain ?? 0.12;
      ctx.drawImage(this.grain[frame % 4], 0, 0, cw, ch);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }
  };
})();
