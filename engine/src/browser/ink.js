// GleoF engine — кисть народной печати (линогравюра): вырезанные штрихи, точки, дрожащий контур, бумага.
// Штрихи считаются один раз в координатах детали, поэтому едут вместе с ней, а не «плавают» по экрану.
(function () {
  const G = globalThis.G;

  G.ink = {
    // набор штрихов-«выборок» внутри прямоугольника [x0,y0,x1,y1]
    marks(rnd, box, count, o = {}) {
      const [x0, y0, x1, y1] = box;
      const out = [];
      for (let i = 0; i < count; i++) {
        const len = (o.len || 18) * (0.55 + rnd() * 0.9);
        out.push({
          x: x0 + rnd() * (x1 - x0),
          y: y0 + rnd() * (y1 - y0),
          len,
          w: (o.w || 3.2) * (0.6 + rnd() * 0.8),
          ang: (o.ang ?? 0) + (rnd() - 0.5) * (o.spread ?? 0.5),
        });
      }
      return out;
    },

    // вырезанный штрих: вытянутая «чечевица» с острыми концами, одна сторона выпуклее (след резца)
    gouge(ctx, m) {
      const c = Math.cos(m.ang),
        s = Math.sin(m.ang);
      const h = m.len / 2;
      const ax = m.x - c * h,
        ay = m.y - s * h,
        bx = m.x + c * h,
        by = m.y + s * h;
      ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo(m.x - s * m.w, m.y + c * m.w, bx, by);
      ctx.quadraticCurveTo(m.x + s * m.w * 0.35, m.y - c * m.w * 0.35, ax, ay);
    },

    drawMarks(ctx, marks, color, alpha = 1) {
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const m of marks) G.ink.gouge(ctx, m);
      ctx.fill();
      ctx.restore();
    },

    dots(rnd, box, count, r = 2) {
      const [x0, y0, x1, y1] = box;
      return Array.from({ length: count }, () => ({
        x: x0 + rnd() * (x1 - x0),
        y: y0 + rnd() * (y1 - y0),
        r: r * (0.5 + rnd() * 0.8),
      }));
    },

    drawDots(ctx, dots, color, alpha = 1) {
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const d of dots) {
        ctx.moveTo(d.x + d.r, d.y);
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.restore();
    },

    // параллельная штриховка в тени: линии под углом ang внутри текущего clip
    hatch(ctx, box, step, ang, color, width = 2.2, alpha = 1) {
      const [x0, y0, x1, y1] = box;
      const cx = (x0 + x1) / 2,
        cy = (y0 + y1) / 2,
        r = Math.hypot(x1 - x0, y1 - y0) / 2;
      const c = Math.cos(ang),
        s = Math.sin(ang);
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let k = -r; k <= r; k += step) {
        ctx.moveTo(cx - s * k - c * r, cy + c * k - s * r);
        ctx.lineTo(cx - s * k + c * r, cy + c * k + s * r);
      }
      ctx.stroke();
      ctx.restore();
    },

    // дрожащий контур печати: SVG-фильтр (шум + смещение). Несколько зёрен — «живая» линия между кадрами.
    setup(scale = 1, strength = 1) {
      if (G.ink._ready) return;
      const NS = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(NS, "svg");
      svg.setAttribute("width", "0");
      svg.setAttribute("height", "0");
      svg.style.position = "absolute";
      const mk = (id, seed, freq, amp) => {
        const f = document.createElementNS(NS, "filter");
        f.setAttribute("id", id);
        f.setAttribute("x", "-2%");
        f.setAttribute("y", "-2%");
        f.setAttribute("width", "104%");
        f.setAttribute("height", "104%");
        f.setAttribute("color-interpolation-filters", "sRGB");
        const t = document.createElementNS(NS, "feTurbulence");
        t.setAttribute("type", "fractalNoise");
        t.setAttribute("baseFrequency", String(freq / scale));
        t.setAttribute("numOctaves", "2");
        t.setAttribute("seed", String(seed));
        t.setAttribute("result", "n");
        const d = document.createElementNS(NS, "feDisplacementMap");
        d.setAttribute("in", "SourceGraphic");
        d.setAttribute("in2", "n");
        d.setAttribute("scale", String(amp * scale * strength));
        d.setAttribute("xChannelSelector", "R");
        d.setAttribute("yChannelSelector", "G");
        f.append(t, d);
        svg.append(f);
      };
      for (let i = 0; i < 3; i++) mk(`gleofInk${i}`, 3 + i * 7, 0.045, 5);
      mk("gleofInkBg", 11, 0.03, 6);
      document.body.append(svg);
      G.ink._ready = true;
    },

    // имя фильтра для кадра: линия «кипит» раз в boil кадров (как перерисованная от руки)
    filterFor(frame, boil = 3) {
      return `url(#gleofInk${Math.floor(frame / boil) % 3})`;
    },

    // прогон готового холста через дрожащий контур (для запечённых слоёв фона)
    roughen(canvas) {
      const c = document.createElement("canvas");
      c.width = canvas.width;
      c.height = canvas.height;
      const x = c.getContext("2d", { willReadFrequently: true });
      x.filter = "url(#gleofInkBg)";
      x.drawImage(canvas, 0, 0);
      return c;
    },

    // бумага: тёплые волокна, тёмные крапины краски и светлые «непропечатки»
    paper(w, h, seed) {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const x = c.getContext("2d", { willReadFrequently: true });
      const r = G.prng(seed);
      const img = x.createImageData(w, h);
      for (let p = 0; p < img.data.length; p += 4) {
        const v = 128 + (r() - 0.5) * 70;
        img.data[p] = v + 6;
        img.data[p + 1] = v;
        img.data[p + 2] = v - 8;
        img.data[p + 3] = 255;
      }
      x.putImageData(img, 0, 0);
      // волокна
      x.strokeStyle = "rgba(255,240,210,0.25)";
      x.lineWidth = 1;
      for (let i = 0; i < (w * h) / 900; i++) {
        const px = r() * w,
          py = r() * h,
          a = r() * Math.PI;
        x.beginPath();
        x.moveTo(px, py);
        x.lineTo(px + Math.cos(a) * (4 + r() * 10), py + Math.sin(a) * (4 + r() * 10));
        x.stroke();
      }
      return c;
    },

    specks(w, h, seed, n) {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const x = c.getContext("2d", { willReadFrequently: true });
      const r = G.prng(seed);
      for (let i = 0; i < n; i++) {
        const light = r() < 0.7;
        x.fillStyle = light ? "rgba(246,234,206,0.75)" : "rgba(36,22,14,0.55)";
        const px = r() * w,
          py = r() * h,
          s = 0.6 + r() * (light ? 2.2 : 1.6);
        x.beginPath();
        x.ellipse(px, py, s, s * (0.5 + r() * 0.6), r() * 3, 0, Math.PI * 2);
        x.fill();
      }
      return c;
    },
  };
})();
