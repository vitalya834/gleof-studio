// GleoF engine — общие помощники (классический скрипт, кладёт всё в globalThis.G)
(function () {
  const G = (globalThis.G = globalThis.G || {});

  // детерминированный ГПСЧ: один seed — один рендер
  G.prng = function (seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  G.hash = function (str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    return h >>> 0;
  };

  G.clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  G.lerp = (a, b, t) => a + (b - a) * t;
  G.smooth = (t) => t * t * (3 - 2 * t);

  // сглаживание (easing): принципы анимации как параметры
  G.ease = {
    linear: (t) => t,
    inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    out: (t) => 1 - Math.pow(1 - t, 3),
    in: (t) => t * t * t,
    // захлёст (overshoot)
    outBack: (t, s = 1.70158) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2),
    // упреждение (anticipation): сначала чуть назад, потом вперёд
    inBack: (t, s = 1.70158) => (s + 1) * t * t * t - s * t * t,
    inOutBack: (t, s = 1.70158 * 1.525) =>
      t < 0.5
        ? (Math.pow(2 * t, 2) * ((s + 1) * 2 * t - s)) / 2
        : (Math.pow(2 * t - 2, 2) * ((s + 1) * (t * 2 - 2) + s) + 2) / 2,
  };

  // твин между ключами [{t, v, ease}] — значение в момент time
  G.track = function (keys, time, def = 0) {
    if (!keys.length) return def;
    if (time <= keys[0].t) return keys[0].v;
    for (let i = 1; i < keys.length; i++) {
      const k = keys[i];
      if (time < k.t) {
        const p = keys[i - 1];
        const u = (time - p.t) / (k.t - p.t);
        const e = (G.ease[k.ease] || G.ease.inOut)(G.clamp(u, 0, 1));
        return G.lerp(p.v, k.v, e);
      }
    }
    return keys[keys.length - 1].v;
  };

  // импульс вокруг момента (гауссиана)
  G.pulse = (t, at, width) => Math.exp(-Math.pow((t - at) / width, 2));

  // бинарный поиск метки времени
  G.findCue = function (cues, t) {
    let lo = 0,
      hi = cues.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const c = cues[mid];
      if (t < c.start) hi = mid - 1;
      else if (t >= c.end) lo = mid + 1;
      else return c;
    }
    return null;
  };
  G.nearest = function (arr, t) {
    // arr отсортирован; ближайший элемент
    let lo = 0,
      hi = arr.length - 1;
    if (hi < 0) return null;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (arr[m] < t) lo = m;
      else hi = m;
    }
    return Math.abs(arr[lo] - t) < Math.abs(arr[hi] - t) ? arr[lo] : arr[hi];
  };

  // 2-костная аналитическая обратная кинематика.
  // root, target: {x,y}; l1, l2 — длины; bend = +1/-1 сторона сгиба. Возвращает {a1, a2, joint, end} (радианы, мировые)
  G.ik2 = function (root, target, l1, l2, bend) {
    let dx = target.x - root.x,
      dy = target.y - root.y;
    let d = Math.hypot(dx, dy);
    const maxD = (l1 + l2) * 0.9999;
    const minD = Math.abs(l1 - l2) + 1e-3;
    const dd = G.clamp(d, minD, maxD);
    const base = Math.atan2(dy, dx);
    const cosA = G.clamp((l1 * l1 + dd * dd - l2 * l2) / (2 * l1 * dd), -1, 1);
    const a1 = base - bend * Math.acos(cosA);
    const joint = { x: root.x + Math.cos(a1) * l1, y: root.y + Math.sin(a1) * l1 };
    const a2 = Math.atan2(root.y + Math.sin(base) * dd - joint.y, root.x + Math.cos(base) * dd - joint.x);
    const end = { x: joint.x + Math.cos(a2) * l2, y: joint.y + Math.sin(a2) * l2 };
    return { a1, a2, joint, end };
  };

  // Пружинная цепочка (Verlet): волосы, шарф, шнурок свистка.
  // rest — точки в локальной системе якоря; stiffness тянет к позе покоя, damping гасит, gravity тянет вниз.
  G.Chain = class {
    constructor(rest, opts = {}) {
      this.rest = rest.map((p) => ({ x: p[0], y: p[1] }));
      this.len = [];
      for (let i = 1; i < this.rest.length; i++)
        this.len.push(Math.hypot(this.rest[i].x - this.rest[i - 1].x, this.rest[i].y - this.rest[i - 1].y));
      this.k = opts.stiffness ?? 0.08;
      this.damp = opts.damping ?? 0.9;
      this.g = opts.gravity ?? 900;
      this.wind = opts.wind ?? 0;
      this.pts = null;
    }
    _target(m, i) {
      return m.transformPoint(new DOMPoint(this.rest[i].x, this.rest[i].y));
    }
    reset(m) {
      this.pts = this.rest.map((_, i) => {
        const q = this._target(m, i);
        return { x: q.x, y: q.y, px: q.x, py: q.y };
      });
    }
    step(m, dt, windX = 0) {
      if (!this.pts) this.reset(m);
      const p0 = this._target(m, 0);
      const P = this.pts;
      P[0].px = P[0].x;
      P[0].py = P[0].y;
      P[0].x = p0.x;
      P[0].y = p0.y;
      for (let i = 1; i < P.length; i++) {
        const p = P[i];
        const tq = this._target(m, i);
        const vx = (p.x - p.px) * this.damp;
        const vy = (p.y - p.py) * this.damp;
        p.px = p.x;
        p.py = p.y;
        const k = this.k * (1 - (0.35 * i) / P.length); // кончик мягче основания
        p.x += vx + (tq.x - p.x) * k + (this.wind + windX) * dt * dt;
        p.y += vy + (tq.y - p.y) * k + this.g * dt * dt;
      }
      for (let it = 0; it < 3; it++) {
        for (let i = 1; i < P.length; i++) {
          const a = P[i - 1],
            b = P[i];
          const dx = b.x - a.x,
            dy = b.y - a.y;
          const d = Math.hypot(dx, dy) || 1e-6;
          const diff = (d - this.len[i - 1]) / d;
          if (i === 1) {
            b.x -= dx * diff;
            b.y -= dy * diff;
          } else {
            a.x += dx * diff * 0.5;
            a.y += dy * diff * 0.5;
            b.x -= dx * diff * 0.5;
            b.y -= dy * diff * 0.5;
          }
        }
        P[0].x = p0.x;
        P[0].y = p0.y;
      }
    }
  };
})();
