// GleoF engine — кукла: кости, IK, пружины и отрисовка в стиле народной печати (линогравюра).
// Детали процедурные (пока нет PNG-набора), штрихи «резца» посчитаны в координатах детали и едут вместе с ней.
(function () {
  const G = globalThis.G;
  const DEG = Math.PI / 180;

  // точки квадратичной кривой a→b с изгибом bend (доля длины, вбок)
  function curve(ax, ay, bx, by, bend, n = 8, wave = 0) {
    const mx = (ax + bx) / 2,
      my = (ay + by) / 2;
    const dx = bx - ax,
      dy = by - ay;
    const cx = mx - dy * bend,
      cy = my + dx * bend;
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        u = 1 - t;
      // волна поперёк пряди: S-изгиб, как у лохматых локонов
      const wv = wave * Math.sin(t * Math.PI * 2) * t;
      pts.push({ x: u * u * ax + 2 * u * t * cx + t * t * bx - dy * wv, y: u * u * ay + 2 * u * t * cy + t * t * by + dx * wv });
    }
    return pts;
  }

  G.Puppet = class {
    constructor(rig, seed) {
      this.rig = rig;
      this.P = rig.palette;
      this.lw = rig.lineWidth || 6;
      this.rand = G.prng(seed);
      // штрихи и пряди — от отдельного зерна персонажа: одинаковы во всех кадрах и шотах
      const r = G.prng(G.hash("gleof-look"));
      const B = rig.bones;
      const R = (this.R = B.head.radius);
      const ph = rig.physics;

      // ---- волосы на пружинах: длинные заострённые пряди-языки по макушке и бокам
      this.strands = [];
      const hs = ph.hairStrands;
      for (let i = 0; i < hs.count; i++) {
        const u = i / (hs.count - 1);
        const ang = (-200 + 220 * u) * DEG;
        const cs = Math.cos(ang);
        const side = Math.abs(cs) > 0.72;
        const r0 = R * 0.84;
        const ax = cs * r0,
          ay = Math.sin(ang) * r0 - 14;
        // верхние пряди уходят вбок и загибаются вниз-наружу, боковые свисают к плечам
        let dir = side ? { x: Math.sign(cs) * 0.55, y: 0.9 } : { x: cs * 1.9 + (cs >= 0 ? 0.15 : -0.15), y: Math.sin(ang) * 0.75 };
        const dl = Math.hypot(dir.x, dir.y);
        dir = { x: dir.x / dl, y: dir.y / dl };
        const len = hs.segLength * (side ? 1.25 : 0.7 + r() * 0.2);
        const pts = [];
        for (let s = 0; s <= hs.segments; s++) pts.push([ax + dir.x * len * s, ay + dir.y * len * s]);
        this.strands.push({
          side,
          chain: new G.Chain(pts, {
            stiffness: side ? hs.stiffness * 0.7 : hs.stiffness * 1.6,
            damping: hs.damping,
            gravity: side ? hs.gravity : hs.gravity * 0.7,
          }),
          w: (side ? 40 : 36) + r() * 10,
          dark: i % 3 === 1,
          hook: (cs >= 0 ? 1 : -1) * (side ? 0.3 : 0.55 + r() * 0.25),
        });
      }
      // ---- неподвижная «грива»: пышные волнистые пряди вокруг головы (едут с головой)
      this.locks = [];
      for (let i = 0; i < 30; i++) {
        const a = (-215 + 250 * (i / 29) + (r() - 0.5) * 8) * DEG;
        const cs = Math.cos(a);
        const sideness = Math.abs(cs);
        const base = { x: cs * R * 0.8, y: Math.sin(a) * R * 0.8 - 6 };
        const dx = cs * 1.5 + Math.sign(cs) * 0.25,
          dy = Math.sin(a) + sideness * sideness * 1.6;
        const d = Math.hypot(dx, dy);
        const len = (sideness > 0.65 ? 140 : 88) * (0.8 + r() * 0.4);
        this.locks.push({
          a: base,
          b: { x: base.x + (dx / d) * len, y: base.y + (dy / d) * len },
          bend: (cs >= 0 ? 1 : -1) * (0.22 + r() * 0.26),
          wave: (r() - 0.5) * 0.35,
          w: 40 + r() * 16,
          dark: r() < 0.4,
        });
      }
      // чёлка: пряди с линии волос на лоб
      this.fringe = [];
      for (let i = 0; i < 6; i++) {
        const x = -R * 0.7 + (i / 5) * R * 1.4;
        const y = -R * 0.72 + Math.abs(x) * 0.22;
        this.fringe.push({
          a: { x, y },
          b: { x: x + (x < 0 ? -1 : 1) * (26 + r() * 16), y: y + 22 + r() * 14 },
          bend: (x < 0 ? -1 : 1) * (0.3 + r() * 0.2),
          w: 30 + r() * 10,
          dark: i % 2 === 0,
        });
      }

      // ---- штрихи резца по деталям (координаты детали)
      const ink = G.ink;
      this.cut = {
        cap: ink.marks(r, [-R * 0.9, -R * 1.25, R * 0.9, -R * 0.5], 34, { len: 34, w: 3.6, ang: -1.0, spread: 1.8 }),
        face: ink.marks(r, [-R * 0.6, -R * 0.75, R * 0.6, -R * 0.45], 7, { len: 16, w: 2.6, ang: 0.1, spread: 0.6 }),
        stubble: ink.dots(r, [-R, R * 0.2, R, R * 1.05], 420, 2.3).filter((d) => {
          const ex = d.x / (R * 0.95),
            ey = (d.y - R * 0.82) / (R * 0.55);
          return ex * ex + ey * ey < 1 && !(Math.abs(d.x) < 34 && d.y > R * 0.42 && d.y < R * 0.68); // не на губах
        }),
        hoodie: ink.marks(r, [-110, -230, 110, 30], 46, { len: 26, w: 3.6, ang: Math.PI / 2, spread: 0.5 }),
        pocket: ink.marks(r, [-70, -40, 70, 6], 10, { len: 20, w: 3, ang: 0, spread: 0.3 }),
        scarf: ink.marks(r, [-95, -265, 95, -180], 18, { len: 14, w: 2.4, ang: 0.2, spread: 0.8 }),
        brow: ink.marks(r, [-26, -10, 26, 6], 5, { len: 12, w: 2, ang: -0.2, spread: 0.4 }),
      };
      // штрихи вдоль конечностей: t — доля длины, off — доля ширины
      const limbMarks = (n) =>
        Array.from({ length: n }, () => ({ t: 0.05 + r() * 0.9, off: (r() - 0.5) * 0.55, len: 16 + r() * 14, w: 2.4 + r() * 1.8, da: (r() - 0.5) * 0.4 }));
      this.limbCut = [limbMarks(9), limbMarks(9), limbMarks(10), limbMarks(10)];

      const sc = ph.scarfTail;
      const tailPts = (x0) => Array.from({ length: sc.segments + 1 }, (_, s) => [x0 + s * 1.5, s * sc.segLength]);
      this.scarfTails = [
        new G.Chain(tailPts(-34), { stiffness: sc.stiffness, damping: sc.damping, gravity: sc.gravity }),
        new G.Chain(tailPts(-6), { stiffness: sc.stiffness * 0.8, damping: sc.damping, gravity: sc.gravity }),
      ];
      const wh = ph.whistle;
      this.whistle = new G.Chain(
        Array.from({ length: wh.segments + 1 }, (_, s) => [0, s * wh.segLength]),
        { stiffness: wh.stiffness, damping: wh.damping, gravity: wh.gravity }
      );
    }

    // ---- кости: из позы — мировые (сценические) матрицы
    solve(pose) {
      const B = this.rig.bones;
      const m = {};
      m.char = new DOMMatrix().translate(pose.x, pose.y).scale(pose.sx * (pose.facing || 1), pose.sy);
      m.hip = m.char.translate(B.hip.pivot[0], B.hip.pivot[1] + pose.hipDip);
      m.torso = m.hip.rotate(pose.torsoRot);
      m.neck = m.torso.translate(B.neck.pivot[0], B.neck.pivot[1]);
      m.head = m.neck.translate(B.head.pivot[0], B.head.pivot[1]).rotate(pose.headRot);
      m.headC = m.head.translate(B.head.center[0], B.head.center[1]);
      this.m = m;
      this.pose = pose;
      // ноги: IK в системе персонажа, стопы стоят на земле
      this.legs = ["legL", "legR"].map((k) => {
        const b = B[k];
        const root = { x: b.pivot[0], y: B.hip.pivot[1] + pose.hipDip };
        const foot = pose.feet?.[k] || { x: b.foot[0], y: b.foot[1] };
        return { ...G.ik2(root, foot, b.upper, b.lower, b.bend), root, foot };
      });
      // руки: IK в системе туловища; локоть смотрит вниз-наружу
      this.arms = ["shoulderL", "shoulderR"].map((k, i) => {
        const b = B[k];
        const root = { x: b.pivot[0], y: b.pivot[1] };
        const hand = i === 0 ? pose.handL : pose.handR;
        const side = i === 0 ? -1 : 1;
        const a = G.ik2(root, hand, b.upper, b.lower, 1),
          c = G.ik2(root, hand, b.upper, b.lower, -1);
        const score = (s) => s.joint.y + side * s.joint.x * 0.6;
        return { ...(score(a) >= score(c) ? a : c), root };
      });
      return m;
    }

    // ---- физика: шаг пружин после solve()
    simulate(dt, windX) {
      const m = this.m;
      for (const s of this.strands) s.chain.step(m.headC, dt, windX * 0.3);
      const scarfM = m.torso.translate(0, -212);
      for (const c of this.scarfTails) c.step(scarfM, dt, windX);
      this.whistle.step(m.torso.translate(0, -214), dt, windX * 0.2);
    }

    resetPhysics() {
      const m = this.m;
      for (const s of this.strands) s.chain.reset(m.headC);
      for (const c of this.scarfTails) c.reset(m.torso.translate(0, -212));
      this.whistle.reset(m.torso.translate(0, -214));
    }

    // ---- отрисовка; cam — матрица камеры для слоя персонажа
    draw(ctx, cam) {
      this._cam = cam;
      const set = (mm) => ctx.setTransform(cam.multiply(mm));
      const m = this.m;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";

      // тень на земле
      set(m.char.scale(1 / (this.pose.sy || 1), 1));
      ctx.fillStyle = this.P.shadow;
      ctx.beginPath();
      ctx.ellipse(0, 4, 125 - this.pose.hipDip * 0.6, 18, 0, 0, Math.PI * 2);
      ctx.fill();

      this.drawHairBack(ctx, set);
      this.drawScarfTail(ctx, cam, this.scarfTails[1], true);
      this.drawLegs(ctx, set);
      this.drawArm(ctx, set, 0);
      this.drawTorso(ctx, set);
      this.drawWhistle(ctx, cam);
      this.drawScarf(ctx, set);
      this.drawScarfTail(ctx, cam, this.scarfTails[0], false);
      this.drawHead(ctx, set);
      this.drawHairFront(ctx, set);
      this.drawArm(ctx, set, 1);
    }

    // ---- примитивы
    _outline(ctx, w = this.lw) {
      ctx.strokeStyle = this.P.outline;
      ctx.lineWidth = w;
      ctx.stroke();
    }

    _blob(ctx, x, y, rx, ry, fill, rot = 0) {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      this._outline(ctx);
    }

    // конечность: толстая линия с контуром + вырезанные штрихи вдоль неё
    _limb(ctx, pts, width, color, marks, carve) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.strokeStyle = this.P.outline;
      ctx.lineWidth = width + this.lw * 2;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
      if (!marks) return;
      // штрихи по двум сегментам (плечо/предплечье или бедро/голень)
      const seg = [
        [pts[0], pts[1]],
        [pts[1], pts[2]],
      ];
      const out = [];
      marks.forEach((mk, i) => {
        const [a, b] = seg[i % 2];
        const dx = b.x - a.x,
          dy = b.y - a.y;
        const L = Math.hypot(dx, dy) || 1;
        const ang = Math.atan2(dy, dx);
        out.push({
          x: a.x + dx * mk.t - (dy / L) * mk.off * width,
          y: a.y + dy * mk.t + (dx / L) * mk.off * width,
          len: Math.min(mk.len, L * 0.4),
          w: mk.w,
          ang: ang + mk.da,
        });
      });
      G.ink.drawMarks(ctx, out, carve, 0.9);
    }

    // прядь: заострённая лента по осевой линии, с бликом-«выборкой» вдоль
    _lock(ctx, pts, w0, dark) {
      const P = this.P;
      const n = pts.length;
      const L = [],
        Rr = [];
      for (let i = 0; i < n; i++) {
        const a = pts[Math.max(0, i - 1)],
          b = pts[Math.min(n - 1, i + 1)];
        let nx = -(b.y - a.y),
          ny = b.x - a.x;
        const d = Math.hypot(nx, ny) || 1;
        nx /= d;
        ny /= d;
        const t = i / (n - 1);
        const w = w0 * 0.5 * Math.pow(1 - t, 0.75) * (i === 0 ? 0.9 : 1);
        L.push({ x: pts[i].x + nx * w, y: pts[i].y + ny * w });
        Rr.push({ x: pts[i].x - nx * w, y: pts[i].y - ny * w });
      }
      ctx.beginPath();
      ctx.moveTo(L[0].x, L[0].y);
      for (let i = 1; i < n; i++) ctx.lineTo(L[i].x, L[i].y);
      for (let i = n - 1; i >= 0; i--) ctx.lineTo(Rr[i].x, Rr[i].y);
      ctx.closePath();
      ctx.fillStyle = dark ? P.hairDark : P.hair;
      ctx.fill();
      this._outline(ctx, this.lw - 1);
      // блик: тонкая лента ближе к одному краю, от трети до кончика
      ctx.beginPath();
      const k0 = Math.floor(n * 0.2),
        k1 = n - 2;
      for (let i = k0; i <= k1; i++) {
        const p = { x: (pts[i].x * 2 + L[i].x) / 3, y: (pts[i].y * 2 + L[i].y) / 3 };
        if (i === k0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = dark ? P.hair : P.hairLight;
      ctx.lineWidth = Math.max(2, w0 * 0.12);
      ctx.stroke();
    }

    _strand(ctx, s) {
      const pts = s.chain.pts;
      if (!pts) return;
      ctx.setTransform(this._cam);
      // кончик с загибом: продолжаем цепочку дугой
      const n = pts.length;
      const e = pts[n - 1],
        f = pts[n - 2];
      const dx = e.x - f.x,
        dy = e.y - f.y;
      const tip = { x: e.x + dx * 0.6 - dy * s.hook, y: e.y + dy * 0.6 + dx * s.hook };
      // завиток: смещение поперёк пряди растёт к кончику (физика двигает ось, форма остаётся локоном)
      const curled = pts.map((p, i) => {
        const a = pts[Math.max(0, i - 1)],
          b = pts[Math.min(n - 1, i + 1)];
        const tx = b.x - a.x,
          ty = b.y - a.y;
        const tl = Math.hypot(tx, ty) || 1;
        const t = i / (n - 1);
        const k = s.hook * 58 * t * t;
        return { x: p.x - (ty / tl) * k, y: p.y + (tx / tl) * k };
      });
      const tl2 = curled[n - 1];
      this._lock(ctx, [...curled, { x: tip.x + (tl2.x - e.x), y: tip.y + (tl2.y - e.y) }], s.w, s.dark);
    }

    drawHairBack(ctx, set) {
      set(this.m.headC);
      const turn = this.pose.headTurn;
      ctx.save();
      ctx.translate(-turn * 12, 0);
      // общая масса за головой, чтобы между прядями не просвечивал фон
      const R = this.R;
      ctx.beginPath();
      ctx.ellipse(0, -8, R * 1.12, R * 1.02, 0, 0, Math.PI * 2);
      ctx.fillStyle = this.P.hairDark;
      ctx.fill();
      this._outline(ctx);
      for (const l of this.locks) this._lock(ctx, curve(l.a.x, l.a.y, l.b.x, l.b.y, l.bend, 10, l.wave), l.w, l.dark);
      ctx.restore();
      for (const s of this.strands) if (s.side) this._strand(ctx, s);
    }

    drawHairFront(ctx, set) {
      const P = this.P,
        R = this.R;
      set(this.m.headC);
      const turn = this.pose.headTurn;
      const ox = turn * 14;
      // «шапка» волос: накрывает макушку, нижний край — волнистая линия волос
      const capPath = () => {
        ctx.beginPath();
        ctx.moveTo(-R * 1.0 + ox, -R * 0.3);
        ctx.bezierCurveTo(-R * 1.08 + ox, -R * 1.42, R * 1.08 + ox, -R * 1.42, R * 1.0 + ox, -R * 0.3);
        const n = 6;
        for (let k = 1; k <= n; k++) {
          const x0 = R * (1.0 - (2 * (k - 1)) / n) + ox,
            x1 = R * (1.0 - (2 * k) / n) + ox;
          const yb = -R * 0.7 + Math.abs((x0 + x1) / 2 - ox) * 0.28;
          ctx.quadraticCurveTo((x0 + x1) / 2, yb + 22, x1, yb - 6);
        }
        ctx.closePath();
      };
      capPath();
      ctx.fillStyle = P.hair;
      ctx.fill();
      ctx.save();
      capPath();
      ctx.clip();
      ctx.translate(ox, 0);
      G.ink.drawMarks(ctx, this.cut.cap, P.hairLight, 0.95);
      ctx.restore();
      capPath();
      this._outline(ctx);
      for (const s of this.strands) if (!s.side) this._strand(ctx, s);
      set(this.m.headC);
      ctx.translate(turn * 22, 0);
      for (const l of this.fringe) this._lock(ctx, curve(l.a.x, l.a.y, l.b.x, l.b.y, l.bend, 6), l.w * 0.8, l.dark);
      // густые брови поверх чёлки, как принято в мультфильме
      set(this.m.headC);
      this.drawBrows(ctx, turn * R * 0.3);
    }

    _headPath(ctx, ox, w) {
      const R = this.R;
      ctx.beginPath();
      ctx.moveTo(ox, -R);
      ctx.bezierCurveTo(ox + w * 0.78, -R, ox + w, -R * 0.55, ox + w, -R * 0.08);
      ctx.bezierCurveTo(ox + w * 1.02, R * 0.5, ox + w * 0.8, R * 0.94, ox, R * 1.04);
      ctx.bezierCurveTo(ox - w * 0.8, R * 0.94, ox - w * 1.02, R * 0.5, ox - w, -R * 0.08);
      ctx.bezierCurveTo(ox - w, -R * 0.55, ox - w * 0.78, -R, ox, -R);
      ctx.closePath();
    }

    drawHead(ctx, set) {
      const P = this.P,
        R = this.R,
        pose = this.pose;
      set(this.m.headC);
      const turn = pose.headTurn;
      const fx = turn * R * 0.3;
      const w = R * 0.97 * (1 - 0.06 * Math.abs(turn));
      const ox = turn * 6;
      // уши (дальнее прячется при повороте)
      const earL = -w + turn * 18,
        earR = w + turn * 18;
      for (const [ex, show, sgn] of [
        [earR, turn < 0.5, 1],
        [earL, turn > -0.5, -1],
      ]) {
        if (!show) continue;
        this._blob(ctx, ex, 6, 20, 28, P.skin);
        ctx.beginPath();
        ctx.arc(ex - sgn * 2, 8, 10, sgn > 0 ? -1.2 : 1.9, sgn > 0 ? 1.4 : 4.4);
        ctx.strokeStyle = P.skinShade;
        ctx.lineWidth = 4;
        ctx.stroke();
      }
      // голова
      this._headPath(ctx, ox, w);
      ctx.fillStyle = P.skin;
      ctx.fill();
      ctx.save();
      this._headPath(ctx, ox, w);
      ctx.clip();
      // щетина: тёплое пятно на челюсти и щеках + крапинки
      ctx.fillStyle = P.stubble;
      ctx.beginPath();
      ctx.ellipse(fx * 0.9, R * 0.74, w * 1.02, R * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(fx * 0.9, 0);
      G.ink.drawDots(ctx, this.cut.stubble, P.stubbleDot, 0.8);
      ctx.restore();
      // тень на дальней стороне — штриховкой, как в гравюре
      ctx.save();
      ctx.beginPath();
      const sx = turn >= 0 ? -1 : 1;
      ctx.ellipse(ox + sx * w * 0.95, 10, w * 0.42, R * 1.2, 0, 0, Math.PI * 2);
      ctx.clip();
      G.ink.hatch(ctx, [-R * 1.2, -R * 1.2, R * 1.2, R * 1.2], 9, 1.15, P.skinShade, 3);
      ctx.restore();
      ctx.save();
      ctx.translate(fx, 0);
      G.ink.drawMarks(ctx, this.cut.face, P.skinLight, 0.9);
      ctx.restore();
      ctx.restore();
      this._headPath(ctx, ox, w);
      this._outline(ctx);

      this.drawEyes(ctx, fx);
      // спираль на щеке
      ctx.save();
      ctx.translate(fx - 70 + turn * 10, 40);
      ctx.strokeStyle = P.cheekSpiral;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      for (let a = 0; a < Math.PI * 4.6; a += 0.2) {
        const rr = 1.5 + a * 1.35;
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr * 0.92);
      }
      ctx.stroke();
      ctx.restore();
      this.drawMouth(ctx, fx * 1.1, 78, pose.viseme, pose.emotion);
      this.drawNose(ctx, fx * 1.25, 30);
    }

    drawNose(ctx, x, y) {
      const P = this.P;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1.22, 1.22);
      const path = () => {
        ctx.beginPath();
        ctx.moveTo(-26, 4);
        ctx.bezierCurveTo(-36, -24, -8, -36, 4, -22);
        ctx.bezierCurveTo(26, -32, 42, -6, 27, 11);
        ctx.bezierCurveTo(18, 28, -18, 28, -26, 4);
        ctx.closePath();
      };
      path();
      ctx.fillStyle = P.nose;
      ctx.fill();
      ctx.save();
      path();
      ctx.clip();
      ctx.fillStyle = P.noseShade;
      ctx.beginPath();
      ctx.ellipse(4, 22, 34, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      G.ink.hatch(ctx, [-30, 4, 30, 28], 5, 1.1, P.noseShade, 2);
      ctx.restore();
      path();
      this._outline(ctx, this.lw / 1.22);
      ctx.fillStyle = P.noseLight;
      ctx.beginPath();
      G.ink.gouge(ctx, { x: -8, y: -14, len: 18, w: 5, ang: -0.6 });
      G.ink.gouge(ctx, { x: 12, y: -16, len: 8, w: 2.5, ang: 0.3 });
      ctx.fill();
      ctx.restore();
    }

    drawEyes(ctx, fx) {
      const P = this.P,
        pose = this.pose;
      // тяжёлые веки: Глеоф смотрит лениво-хитро; радость — прищур, удивление — глаза открыты
      const cover0 = { joy: 0.5, surprise: 0.08, sad: 0.4, angry: 0.48, calm: 0.46 }[pose.emotion] ?? 0.4;
      const cover = 1 - (1 - cover0) * G.clamp(pose.eyeOpen, 0, 1);
      for (const side of [-1, 1]) {
        const far = side * pose.headTurn < 0 ? 1 - Math.abs(pose.headTurn) * 0.35 : 1;
        const x = fx + side * 40 * (1 - Math.abs(pose.headTurn) * 0.15),
          y = -22;
        const rx = 21 * far,
          ry = 18;
        if (cover > 0.9) {
          // закрытые глаза: дуга (в радости — «домиком»)
          ctx.beginPath();
          const up = pose.emotion === "joy" ? -1 : 1;
          ctx.moveTo(x - rx, y + 2);
          ctx.quadraticCurveTo(x, y + 2 + up * 12, x + rx, y + 2);
          this._outline(ctx, this.lw);
          continue;
        }
        const lidY = y - ry + 2 * ry * cover;
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = P.eyeWhite;
        ctx.fill();
        ctx.clip();
        const px = x + pose.lookX * rx * 0.45,
          py = y + pose.lookY * ry * 0.3 + 3;
        ctx.fillStyle = P.pupil;
        ctx.beginPath();
        ctx.ellipse(px, py, 9.5 * far, 11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = P.eyeWhite;
        ctx.beginPath();
        ctx.arc(px + 3, py - 4, 2.6, 0, Math.PI * 2);
        ctx.fill();
        // веко: кожа сверху до lidY
        ctx.fillStyle = P.skin;
        ctx.fillRect(x - rx - 2, y - ry - 2, rx * 2 + 4, lidY - (y - ry) + 2);
        ctx.restore();
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
        this._outline(ctx, this.lw - 2);
        // жирная линия века
        ctx.beginPath();
        const half = Math.sqrt(Math.max(0, 1 - ((lidY - y) / ry) ** 2)) * rx;
        ctx.moveTo(x - half - 4, lidY + 1);
        ctx.quadraticCurveTo(x, lidY - 4, x + half + 4, lidY + 1);
        this._outline(ctx, this.lw + 1);
        // складка над веком
        ctx.beginPath();
        ctx.moveTo(x - rx * 0.8, lidY - 9);
        ctx.quadraticCurveTo(x, lidY - 15, x + rx * 0.8, lidY - 9);
        ctx.strokeStyle = P.skinShade;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }

    drawBrows(ctx, fx) {
      const P = this.P,
        pose = this.pose;
      const E = {
        neutral: { tilt: 0, lift: 0, curve: 3 },
        calm: { tilt: 4, lift: 4, curve: 2 },
        joy: { tilt: -4, lift: -8, curve: 7 },
        sad: { tilt: -14, lift: -2, curve: -1 },
        angry: { tilt: 16, lift: 6, curve: 0 },
        surprise: { tilt: -2, lift: -18, curve: 8 },
      }[pose.emotion] || { tilt: 0, lift: 0, curve: 3 };
      const lift = E.lift - pose.browRaise * 10;
      for (const side of [-1, 1]) {
        const x = fx + side * 42,
          y = -60 + lift;
        const t = side * E.tilt;
        const yi = y + (side < 0 ? t : -t) * 0.5, // внутренний/внешний конец
          yo = y + (side < 0 ? -t : t) * 0.5;
        const x0 = x - 28,
          x1 = x + 28;
        // густая бровь: нижний край — дуга, верхний — «рваный» щёткой
        ctx.beginPath();
        ctx.moveTo(x0, (side < 0 ? yo : yi) + 6);
        ctx.quadraticCurveTo(x, y - E.curve + 6, x1, (side < 0 ? yi : yo) + 6);
        const steps = 6;
        for (let k = steps; k >= 0; k--) {
          const u = k / steps;
          const bx = x0 + (x1 - x0) * u;
          const by = (side < 0 ? yo : yi) + ((side < 0 ? yi : yo) - (side < 0 ? yo : yi)) * u - E.curve * 4 * u * (1 - u);
          ctx.lineTo(bx, by - 10 - (k % 2) * 6);
        }
        ctx.closePath();
        ctx.fillStyle = P.brow;
        ctx.fill();
        this._outline(ctx, 3);
        ctx.save();
        ctx.translate(x, y);
        G.ink.drawMarks(ctx, this.cut.brow, P.hair, 0.8);
        ctx.restore();
      }
    }

    // Формы рта Rhubarb: A–F основные, G H X расширенные
    drawMouth(ctx, x, y, v, emotion) {
      const P = this.P;
      ctx.save();
      ctx.translate(x, y);
      ctx.strokeStyle = P.outline;
      ctx.lineWidth = this.lw;
      const smile = emotion === "joy" ? 10 : emotion === "sad" ? -8 : 5;
      const cavity = (w, h, dy = 0, tongue = true, teethTop = false, teethBottom = false) => {
        ctx.beginPath();
        ctx.ellipse(0, dy, w, h, 0, 0, Math.PI * 2);
        ctx.fillStyle = P.mouth;
        ctx.fill();
        ctx.save();
        ctx.clip();
        if (tongue) {
          ctx.fillStyle = P.tongue;
          ctx.beginPath();
          ctx.ellipse(0, dy + h * 0.75, w * 0.7, h * 0.5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = P.teeth;
        if (teethTop) {
          ctx.fillRect(-w, dy - h, w * 2, h * 0.34);
          ctx.fillStyle = P.mouth;
          for (let k = -w + w / 3; k < w; k += w / 2.5) ctx.fillRect(k, dy - h, 2, h * 0.34);
          ctx.fillStyle = P.teeth;
        }
        if (teethBottom) ctx.fillRect(-w, dy + h * 0.7, w * 2, h * 0.3);
        ctx.restore();
        ctx.beginPath();
        ctx.ellipse(0, dy, w, h, 0, 0, Math.PI * 2);
        ctx.stroke();
      };
      switch (v) {
        case "A": // М Б П — губы сомкнуты
          ctx.lineWidth = this.lw + 2;
          ctx.beginPath();
          ctx.moveTo(-26, -1);
          ctx.quadraticCurveTo(0, 3, 26, -1);
          ctx.stroke();
          break;
        case "B": // большинство согласных, «и» — зубы
          ctx.beginPath();
          ctx.roundRect(-28, -8, 56, 18, 8);
          ctx.fillStyle = P.teeth;
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(-26, 1);
          ctx.lineTo(26, 1);
          ctx.lineWidth = 2.5;
          ctx.stroke();
          break;
        case "C": // «э», «а» средне
          cavity(28, 18, 2, true, true);
          break;
        case "D": // «а» широко — смех
          cavity(34, 30, 6, true, true);
          break;
        case "E": // «о»
          cavity(20, 24, 4, true);
          break;
        case "F": // «у», «в» — трубочка
          cavity(11, 13, 2, false);
          ctx.beginPath();
          ctx.ellipse(0, 2, 17, 18, 0, 0, Math.PI * 2);
          ctx.lineWidth = 3;
          ctx.stroke();
          break;
        case "G": // ф/в — верхние зубы на нижней губе
          cavity(24, 10, 2, false, true);
          ctx.beginPath();
          ctx.moveTo(-22, 8);
          ctx.quadraticCurveTo(0, 16, 22, 8);
          ctx.stroke();
          break;
        case "H": // «л» — язык вверх
          cavity(26, 20, 4, false, false);
          ctx.fillStyle = P.tongue;
          ctx.beginPath();
          ctx.ellipse(0, -4, 14, 9, 0, 0, Math.PI * 2);
          ctx.fill();
          break;
        default: // X — покой: хитрая полуулыбка
          ctx.beginPath();
          ctx.moveTo(-26, -smile * 0.35);
          ctx.quadraticCurveTo(0, smile, 26, -smile * 0.55);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(24, -smile * 0.5 - 4);
          ctx.lineTo(30, -smile * 0.55 - 1);
          ctx.lineWidth = 3;
          ctx.stroke();
      }
      ctx.restore();
    }

    drawLegs(ctx, set) {
      set(this.m.char);
      this.legs.forEach((L, i) => {
        this._limb(ctx, [L.root, L.joint, L.end], 56, this.P.pants, this.limbCut[2 + i], this.P.pantsLight);
        // валенок-ботинок с обмоткой
        const sx = Math.sign(L.end.x) || 1;
        this._blob(ctx, L.end.x + sx * 14, L.end.y - 12, 44, 22, this.P.shoes);
        ctx.fillStyle = this.P.carve;
        ctx.beginPath();
        G.ink.gouge(ctx, { x: L.end.x + sx * 6, y: L.end.y - 22, len: 26, w: 3, ang: 0.1 * sx });
        G.ink.gouge(ctx, { x: L.end.x + sx * 20, y: L.end.y - 14, len: 18, w: 2.5, ang: 0.15 * sx });
        ctx.fill();
      });
    }

    drawArm(ctx, set, i) {
      const P = this.P;
      set(this.m.torso);
      const A = this.arms[i];
      this._limb(ctx, [A.root, A.joint, A.end], 46, P.hoodie, this.limbCut[i], P.carve);
      // манжета с орнаментом и кисть
      const dx = A.end.x - A.joint.x,
        dy = A.end.y - A.joint.y;
      const d = Math.hypot(dx, dy) || 1;
      const ang = Math.atan2(dy, dx);
      ctx.save();
      ctx.translate(A.end.x - (dx / d) * 6, A.end.y - (dy / d) * 6);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.rect(-8, -25, 16, 50);
      ctx.fillStyle = P.ornament;
      ctx.fill();
      this._outline(ctx, 4);
      ctx.restore();
      const hx = A.end.x + (dx / d) * 16,
        hy = A.end.y + (dy / d) * 16;
      this._blob(ctx, hx, hy, 26, 23, P.skin, ang);
      // большой палец
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(ang);
      this._blob(ctx, 4, i === 0 ? 18 : -18, 11, 8, P.skin, i === 0 ? 0.6 : -0.6);
      ctx.restore();
    }

    _hoodiePath(ctx) {
      ctx.beginPath();
      ctx.moveTo(-78, -228);
      ctx.bezierCurveTo(-98, -120, -114, -30, -106, 24);
      ctx.quadraticCurveTo(0, 46, 106, 24);
      ctx.bezierCurveTo(114, -30, 98, -120, 78, -228);
      ctx.quadraticCurveTo(0, -246, -78, -228);
      ctx.closePath();
    }

    drawTorso(ctx, set) {
      const P = this.P;
      set(this.m.torso);
      // капюшон за шеей
      this._blob(ctx, 0, -222, 94, 36, P.hoodieShade);
      this._hoodiePath(ctx);
      ctx.fillStyle = P.hoodie;
      ctx.fill();
      ctx.save();
      this._hoodiePath(ctx);
      ctx.clip();
      // тень штриховкой справа, выборки резцом по всей ткани
      ctx.save();
      ctx.beginPath();
      ctx.rect(36, -260, 100, 320);
      ctx.clip();
      G.ink.hatch(ctx, [36, -260, 136, 60], 10, 1.2, P.hoodieShade, 3.5);
      ctx.restore();
      G.ink.drawMarks(ctx, this.cut.hoodie, P.carve, 0.85);
      // народный орнамент по подолу: красная полоса с кремовым зигзагом и ромбами
      ctx.fillStyle = P.ornament;
      ctx.fillRect(-130, -6, 260, 60);
      ctx.strokeStyle = P.carve;
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let xx = -130, k = 0; xx <= 130; xx += 14, k++) ctx.lineTo(xx, k % 2 ? 4 : 18);
      ctx.stroke();
      ctx.fillStyle = P.carve;
      for (let xx = -112; xx <= 112; xx += 28) {
        ctx.beginPath();
        ctx.moveTo(xx, 24);
        ctx.lineTo(xx + 6, 30);
        ctx.lineTo(xx, 36);
        ctx.lineTo(xx - 6, 30);
        ctx.fill();
      }
      ctx.restore();
      this._hoodiePath(ctx);
      this._outline(ctx);
      ctx.beginPath();
      ctx.moveTo(-106, -6);
      ctx.quadraticCurveTo(0, 8, 106, -6);
      this._outline(ctx, 4);
      // карман-кенгуру
      ctx.beginPath();
      ctx.moveTo(-60, -52);
      ctx.lineTo(60, -52);
      ctx.lineTo(74, -10);
      ctx.lineTo(-74, -10);
      ctx.closePath();
      ctx.fillStyle = P.hoodieShade;
      ctx.fill();
      this._outline(ctx);
      ctx.save();
      ctx.translate(0, -12);
      G.ink.drawMarks(ctx, this.cut.pocket, P.carve, 0.7);
      ctx.restore();
    }

    _scarfPath(ctx) {
      ctx.beginPath();
      ctx.moveTo(-90, -240);
      ctx.quadraticCurveTo(0, -274, 90, -240);
      ctx.quadraticCurveTo(100, -208, 82, -192);
      ctx.quadraticCurveTo(0, -172, -82, -192);
      ctx.quadraticCurveTo(-100, -208, -90, -240);
      ctx.closePath();
    }

    drawScarf(ctx, set) {
      const P = this.P;
      set(this.m.torso);
      this._scarfPath(ctx);
      ctx.fillStyle = P.scarf;
      ctx.fill();
      ctx.save();
      this._scarfPath(ctx);
      ctx.clip();
      // вязаный узор: кремовый зигзаг, ряд оленей, точки-снежинки
      ctx.strokeStyle = P.scarfLight;
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let x = -96; x <= 96; x += 12) ctx.lineTo(x, -236 + ((x / 12) % 2 === 0 ? -5 : 5) + Math.abs(x) * -0.08);
      ctx.stroke();
      ctx.fillStyle = P.scarfLight;
      for (let x = -66; x <= 66; x += 33) this._deer(ctx, x, -206 - Math.abs(x) * 0.05, 0.7, x < 0);
      G.ink.drawMarks(ctx, this.cut.scarf, P.scarfLight, 0.5);
      ctx.restore();
      this._scarfPath(ctx);
      this._outline(ctx);
    }

    _deer(ctx, x, y, s, flip) {
      // олень-пиктограмма из вязаного узора
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(flip ? -s : s, s);
      ctx.fillRect(-12, -4, 22, 8);
      ctx.fillRect(-11, 4, 3, 9);
      ctx.fillRect(-4, 4, 3, 9);
      ctx.fillRect(3, 4, 3, 9);
      ctx.fillRect(7, -13, 6, 10);
      ctx.fillRect(13, -11, 4, 3);
      ctx.fillRect(6, -21, 2, 8);
      ctx.fillRect(3, -21, 5, 2);
      ctx.fillRect(11, -21, 2, 8);
      ctx.fillRect(11, -21, 5, 2);
      ctx.fillRect(-14, -6, 3, 3);
      ctx.restore();
    }

    drawScarfTail(ctx, cam, chain, back) {
      if (!chain.pts) return;
      const P = this.P;
      ctx.setTransform(cam);
      const pts = chain.pts;
      const w0 = back ? 32 : 38;
      const L = [],
        R = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)],
          b = pts[Math.min(pts.length - 1, i + 1)];
        let nx = -(b.y - a.y),
          ny = b.x - a.x;
        const d = Math.hypot(nx, ny) || 1;
        nx /= d;
        ny /= d;
        const w = w0 * (1 - 0.15 * (i / pts.length));
        L.push({ x: pts[i].x + nx * w * 0.5, y: pts[i].y + ny * w * 0.5 });
        R.push({ x: pts[i].x - nx * w * 0.5, y: pts[i].y - ny * w * 0.5 });
      }
      const path = () => {
        ctx.beginPath();
        ctx.moveTo(L[0].x, L[0].y);
        for (const p of L) ctx.lineTo(p.x, p.y);
        for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i].x, R[i].y);
        ctx.closePath();
      };
      path();
      ctx.fillStyle = back ? P.scarfDark : P.scarf;
      ctx.fill();
      ctx.save();
      path();
      ctx.clip();
      ctx.fillStyle = P.scarfLight;
      for (let i = 1; i < pts.length - 1; i += 2) {
        ctx.beginPath();
        ctx.moveTo(L[i].x, L[i].y);
        ctx.lineTo(L[i + 1].x, L[i + 1].y);
        ctx.lineTo(R[i + 1].x, R[i + 1].y);
        ctx.lineTo(R[i].x, R[i].y);
        ctx.closePath();
        ctx.fill();
      }
      // зубчатая кромка полос, как у вязки
      ctx.fillStyle = back ? P.scarfDark : P.scarf;
      for (let i = 1; i < pts.length - 1; i += 2) {
        const a = { x: (L[i].x + R[i].x) / 2, y: (L[i].y + R[i].y) / 2 };
        ctx.beginPath();
        ctx.arc(a.x, a.y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      path();
      this._outline(ctx);
      // бахрома
      const e = pts[pts.length - 1],
        f = pts[pts.length - 2];
      const ang = Math.atan2(e.y - f.y, e.x - f.x);
      ctx.strokeStyle = P.scarfLight;
      ctx.lineWidth = 4.5;
      for (let k = -2; k <= 2; k++) {
        const ox = Math.cos(ang + Math.PI / 2) * k * 7,
          oy = Math.sin(ang + Math.PI / 2) * k * 7;
        ctx.beginPath();
        ctx.moveTo(e.x + ox, e.y + oy);
        ctx.lineTo(e.x + ox + Math.cos(ang) * 18, e.y + oy + Math.sin(ang) * 18);
        ctx.stroke();
      }
    }

    drawWhistle(ctx, cam) {
      const ch = this.whistle;
      if (!ch.pts) return;
      const P = this.P;
      const pts = ch.pts;
      const tl = this.m.torso.transformPoint(new DOMPoint(-24, -224));
      const tr = this.m.torso.transformPoint(new DOMPoint(24, -224));
      ctx.setTransform(cam);
      ctx.strokeStyle = P.whistleCord;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(tl.x, tl.y);
      ctx.lineTo(pts[2].x, pts[2].y);
      ctx.lineTo(tr.x, tr.y);
      ctx.moveTo(pts[2].x, pts[2].y);
      for (let i = 3; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      const e = pts[pts.length - 1],
        f = pts[pts.length - 2];
      const ang = Math.atan2(e.y - f.y, e.x - f.x) - Math.PI / 2;
      ctx.setTransform(cam.translate(e.x, e.y).rotate(ang / DEG));
      // свисток: корпус-бочонок + мундштук + кольцо
      ctx.beginPath();
      ctx.roundRect(-21, 4, 42, 32, 14);
      ctx.fillStyle = P.whistle;
      ctx.fill();
      this._outline(ctx, this.lw - 1);
      ctx.beginPath();
      ctx.rect(14, 10, 23, 13);
      ctx.fill();
      this._outline(ctx, this.lw - 1);
      ctx.beginPath();
      ctx.arc(0, 2, 6, 0, Math.PI * 2);
      this._outline(ctx, 4);
      ctx.fillStyle = P.outline;
      ctx.fillRect(-6, 15, 12, 5);
      ctx.fillStyle = P.whistleLight;
      ctx.beginPath();
      G.ink.gouge(ctx, { x: -6, y: 28, len: 20, w: 3, ang: 0 });
      ctx.fill();
    }
  };
})();
