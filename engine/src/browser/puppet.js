// GleoF engine — кукла: кости, IK, пружины, отрисовка деталей (процедурно, пока нет PNG-набора)
(function () {
  const G = globalThis.G;
  const DEG = Math.PI / 180;

  G.Puppet = class {
    constructor(rig, seed) {
      this.rig = rig;
      this.P = rig.palette;
      this.lw = rig.lineWidth || 5;
      this.rand = G.prng(seed);
      const B = rig.bones;
      this.R = B.head.radius;
      const ph = rig.physics;

      // волосы: пряди-кудри по дуге макушки и по бокам
      this.strands = [];
      const hs = ph.hairStrands;
      for (let i = 0; i < hs.count; i++) {
        const u = i / (hs.count - 1);
        const ang = (-200 + 220 * u) * DEG; // от левого бока через макушку к правому
        const side = Math.abs(Math.cos(ang)) > 0.75; // боковые пряди висят вниз
        const r0 = this.R * 0.9;
        const ax = Math.cos(ang) * r0,
          ay = Math.sin(ang) * r0;
        let dir = side ? { x: Math.sign(Math.cos(ang)) * 0.45, y: 1 } : { x: Math.cos(ang), y: Math.sin(ang) };
        const dl = Math.hypot(dir.x, dir.y);
        dir = { x: dir.x / dl, y: dir.y / dl };
        const pts = [];
        for (let s = 0; s <= hs.segments; s++) pts.push([ax + dir.x * hs.segLength * s, ay + dir.y * hs.segLength * s]);
        this.strands.push({
          side,
          chain: new G.Chain(pts, {
            stiffness: side ? hs.stiffness * 0.6 : hs.stiffness * 1.6,
            damping: hs.damping,
            gravity: side ? hs.gravity : hs.gravity * 0.4,
          }),
          size: 20 + this.rand() * 8,
        });
      }
      // статичная «масса» кудрей
      this.curls = [];
      for (let i = 0; i < 26; i++) {
        const a = (-195 + 210 * (i / 25) + (this.rand() - 0.5) * 8) * DEG;
        const r = this.R * (0.88 + this.rand() * 0.18);
        this.curls.push({ x: Math.cos(a) * r, y: Math.sin(a) * r - 6, s: 30 + this.rand() * 16 });
      }
      this.fringe = [];
      for (let i = 0; i < 7; i++) {
        const x = -this.R * 0.75 + (i / 6) * this.R * 1.5;
        this.fringe.push({ x, y: -this.R * 0.62 - this.rand() * 14 + Math.abs(x) * 0.25, s: 22 + this.rand() * 9 });
      }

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
      // руки: IK в системе туловища
      this.arms = ["shoulderL", "shoulderR"].map((k, i) => {
        const b = B[k];
        const root = { x: b.pivot[0], y: b.pivot[1] };
        const hand = i === 0 ? pose.handL : pose.handR;
        // локоть смотрит вниз-наружу: из двух решений IK берём более низкое и внешнее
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
      ctx.fillStyle = "rgba(20,24,60,0.28)";
      ctx.beginPath();
      ctx.ellipse(0, 4, 120 - this.pose.hipDip * 0.6, 18, 0, 0, Math.PI * 2);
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
      this.drawHairFront(ctx, set, cam);
      this.drawArm(ctx, set, 1);
    }

    _limb(ctx, pts, width, color) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.strokeStyle = this.P.outline;
      ctx.lineWidth = width + this.lw * 2;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    }

    _blob(ctx, x, y, rx, ry, fill, rot = 0) {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = this.P.outline;
      ctx.lineWidth = this.lw;
      ctx.stroke();
    }

    drawLegs(ctx, set) {
      set(this.m.char);
      for (const L of this.legs) {
        this._limb(ctx, [L.root, L.joint, L.end], 54, this.P.pants);
        this._blob(ctx, L.end.x + Math.sign(L.end.x) * 14, L.end.y - 10, 42, 20, this.P.shoes);
      }
    }

    drawArm(ctx, set, i) {
      set(this.m.torso);
      const A = this.arms[i];
      this._limb(ctx, [A.root, A.joint, A.end], 44, this.P.hoodie);
      // манжета и варежка-кисть
      const dx = A.end.x - A.joint.x,
        dy = A.end.y - A.joint.y;
      const d = Math.hypot(dx, dy) || 1;
      this._blob(ctx, A.end.x + (dx / d) * 14, A.end.y + (dy / d) * 14, 25, 23, this.P.skin, Math.atan2(dy, dx));
    }

    drawTorso(ctx, set) {
      const P = this.P;
      set(this.m.torso);
      // капюшон за шеей
      this._blob(ctx, 0, -222, 92, 34, P.hoodieShade);
      ctx.beginPath();
      ctx.moveTo(-78, -228);
      ctx.bezierCurveTo(-96, -120, -112, -30, -104, 24);
      ctx.quadraticCurveTo(0, 44, 104, 24);
      ctx.bezierCurveTo(112, -30, 96, -120, 78, -228);
      ctx.quadraticCurveTo(0, -246, -78, -228);
      ctx.fillStyle = P.hoodie;
      ctx.fill();
      ctx.strokeStyle = P.outline;
      ctx.lineWidth = this.lw;
      ctx.stroke();
      // карман-кенгуру и резинка
      ctx.beginPath();
      ctx.moveTo(-60, -40);
      ctx.lineTo(60, -40);
      ctx.lineTo(74, 6);
      ctx.lineTo(-74, 6);
      ctx.closePath();
      ctx.fillStyle = P.hoodieShade;
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-102, 14);
      ctx.quadraticCurveTo(0, 32, 102, 14);
      ctx.stroke();
    }

    drawScarf(ctx, set) {
      const P = this.P;
      set(this.m.torso);
      ctx.beginPath();
      ctx.moveTo(-88, -238);
      ctx.quadraticCurveTo(0, -270, 88, -238);
      ctx.quadraticCurveTo(96, -208, 80, -194);
      ctx.quadraticCurveTo(0, -176, -80, -194);
      ctx.quadraticCurveTo(-96, -208, -88, -238);
      ctx.fillStyle = P.scarf;
      ctx.fill();
      ctx.strokeStyle = P.outline;
      ctx.lineWidth = this.lw;
      ctx.stroke();
      // вязаный узор: белая полоса с «оленями» (зигзаг-рога и точки)
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = P.scarfLight;
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let x = -90; x <= 90; x += 12) ctx.lineTo(x, -222 + ((x / 12) % 2 === 0 ? -6 : 6) + Math.abs(x) * -0.08);
      ctx.stroke();
      ctx.fillStyle = P.scarfLight;
      for (let x = -70; x <= 70; x += 35) this._deer(ctx, x, -204 - Math.abs(x) * 0.05, 0.55);
      ctx.restore();
    }

    _deer(ctx, x, y, s) {
      // маленький вязаный олень-пиктограмма
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(s, s);
      ctx.fillRect(-10, -4, 20, 8);
      ctx.fillRect(-10, 4, 3, 8);
      ctx.fillRect(7, 4, 3, 8);
      ctx.fillRect(8, -12, 5, 9);
      ctx.fillRect(6, -18, 2, 6);
      ctx.fillRect(12, -18, 2, 6);
      ctx.restore();
    }

    drawScarfTail(ctx, cam, chain, back) {
      if (!chain.pts) return;
      const P = this.P;
      ctx.setTransform(cam);
      const pts = chain.pts;
      const w0 = back ? 30 : 36;
      // полоса как набор четырёхугольников по нормалям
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
      ctx.beginPath();
      ctx.moveTo(L[0].x, L[0].y);
      for (const p of L) ctx.lineTo(p.x, p.y);
      for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i].x, R[i].y);
      ctx.closePath();
      ctx.fillStyle = back ? "#1c4086" : P.scarf;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = P.scarfLight;
      for (let i = 1; i < pts.length - 1; i += 2) {
        ctx.beginPath();
        ctx.moveTo(L[i].x, L[i].y);
        ctx.lineTo(L[i + 1].x, L[i + 1].y);
        ctx.lineTo(R[i + 1].x, R[i + 1].y);
        ctx.lineTo(R[i].x, R[i].y);
        ctx.closePath();
        ctx.globalAlpha = 0.95;
        ctx.fill();
      }
      ctx.restore();
      ctx.beginPath();
      ctx.moveTo(L[0].x, L[0].y);
      for (const p of L) ctx.lineTo(p.x, p.y);
      for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i].x, R[i].y);
      ctx.closePath();
      ctx.strokeStyle = P.outline;
      ctx.lineWidth = this.lw;
      ctx.stroke();
      // бахрома
      const e = pts[pts.length - 1],
        f = pts[pts.length - 2];
      const ang = Math.atan2(e.y - f.y, e.x - f.x);
      ctx.strokeStyle = P.scarfLight;
      ctx.lineWidth = 4;
      for (let k = -2; k <= 2; k++) {
        const ox = Math.cos(ang + Math.PI / 2) * k * 7,
          oy = Math.sin(ang + Math.PI / 2) * k * 7;
        ctx.beginPath();
        ctx.moveTo(e.x + ox, e.y + oy);
        ctx.lineTo(e.x + ox + Math.cos(ang) * 16, e.y + oy + Math.sin(ang) * 16);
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
      ctx.roundRect(-20, 4, 40, 30, 14);
      ctx.fillStyle = P.whistle;
      ctx.fill();
      ctx.strokeStyle = P.outline;
      ctx.lineWidth = this.lw - 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.rect(14, 10, 22, 12);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 2, 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = P.outline;
      ctx.fillRect(-6, 14, 12, 5);
    }

    drawHairBack(ctx, set) {
      const P = this.P;
      set(this.m.headC);
      const turn = this.pose.headTurn;
      ctx.save();
      ctx.translate(-turn * 10, 0);
      for (const c of this.curls) this._blob(ctx, c.x, c.y, c.s, c.s * 0.92, P.hair);
      ctx.restore();
      // боковые пряди — за головой
      for (const s of this.strands) if (s.side) this._strand(ctx, set, s);
    }

    _strand(ctx, set, s) {
      const P = this.P;
      const pts = s.chain.pts;
      if (!pts) return;
      ctx.setTransform(this._cam);
      for (let i = pts.length - 1; i >= 1; i--) {
        const r = s.size * (1 - 0.18 * i);
        this._blob(ctx, pts[i].x, pts[i].y, r, r * 0.9, i % 2 ? P.hair : P.hairLight);
        // завиток
        ctx.beginPath();
        ctx.arc(pts[i].x, pts[i].y, r * 0.45, 0.5, 4.2);
        ctx.strokeStyle = P.outline;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }

    drawHairFront(ctx, set, cam) {
      const P = this.P;
      set(this.m.headC);
      const turn = this.pose.headTurn;
      // «шапка» волос поверх макушки — без лысины между кудрями
      const R = this.R;
      ctx.beginPath();
      ctx.ellipse(turn * 14, -R * 0.52, R * 0.98, R * 0.56, 0, Math.PI, Math.PI * 2);
      ctx.quadraticCurveTo(turn * 14, -R * 0.38, -R * 0.98 + turn * 14, -R * 0.52);
      ctx.fillStyle = P.hair;
      ctx.fill();
      for (const s of this.strands) if (!s.side) this._strand(ctx, set, s);
      set(this.m.headC);
      for (const c of this.fringe) {
        this._blob(ctx, c.x + turn * 22, c.y, c.s, c.s * 0.85, P.hair);
        ctx.beginPath();
        ctx.arc(c.x + turn * 22, c.y, c.s * 0.45, 0.4, 4);
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }

    drawHead(ctx, set) {
      const P = this.P,
        R = this.R,
        pose = this.pose;
      set(this.m.headC);
      const turn = pose.headTurn;
      const fx = turn * R * 0.3;
      // уши (дальнее прячется при повороте)
      const earL = -R * 0.9 + turn * 18,
        earR = R * 0.9 + turn * 18;
      if (turn < 0.5) this._blob(ctx, earR, 8, 18, 26, P.skin);
      if (turn > -0.5) this._blob(ctx, earL, 8, 18, 26, P.skin);
      // голова
      this._blob(ctx, turn * 6, 0, R * 0.92 * (1 - 0.06 * Math.abs(turn)), R, P.skin);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(turn * 6, 0, R * 0.92 * (1 - 0.06 * Math.abs(turn)), R, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = P.skinShade;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.ellipse(-turn * R * 0.9 + (turn >= 0 ? -R : R) * 0.85, 10, R * 0.5, R * 1.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      this.drawEyes(ctx, fx);
      this.drawBrows(ctx, fx);
      // спираль на щеке
      ctx.save();
      ctx.translate(fx - 66 + turn * 10, 44);
      ctx.strokeStyle = P.cheekSpiral;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      for (let a = 0; a < Math.PI * 5; a += 0.2) {
        const r = 1.2 + a * 1.1;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.9);
      }
      ctx.stroke();
      ctx.restore();
      this.drawMouth(ctx, fx * 1.1, 64, pose.viseme, pose.emotion);
      // нос картошкой
      ctx.save();
      ctx.translate(fx * 1.25, 18);
      ctx.beginPath();
      ctx.moveTo(-26, 4);
      ctx.bezierCurveTo(-34, -22, -8, -34, 4, -22);
      ctx.bezierCurveTo(24, -30, 40, -6, 26, 10);
      ctx.bezierCurveTo(18, 26, -18, 26, -26, 4);
      ctx.fillStyle = P.nose;
      ctx.fill();
      ctx.strokeStyle = P.outline;
      ctx.lineWidth = this.lw;
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.beginPath();
      ctx.ellipse(-6, -14, 7, 4, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    drawEyes(ctx, fx) {
      const P = this.P,
        pose = this.pose;
      const open = pose.eyeOpen; // 0..1 (моргание/прищур)
      const wide = pose.emotion === "surprise" ? 1.25 : 1;
      for (const side of [-1, 1]) {
        const far = side * pose.headTurn < 0 ? 1 - Math.abs(pose.headTurn) * 0.35 : 1;
        const x = fx + side * 42 * (1 - Math.abs(pose.headTurn) * 0.15),
          y = -22;
        const rx = 22 * far * wide,
          ry = 30 * wide;
        if (open < 0.15) {
          ctx.beginPath();
          ctx.moveTo(x - rx, y + 4);
          ctx.quadraticCurveTo(x, y + 14, x + rx, y + 4);
          ctx.strokeStyle = P.outline;
          ctx.lineWidth = this.lw;
          ctx.stroke();
          continue;
        }
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry * open, 0, 0, Math.PI * 2);
        ctx.fillStyle = P.eyeWhite;
        ctx.fill();
        ctx.clip();
        const px = x + pose.lookX * rx * 0.45,
          py = y + pose.lookY * ry * 0.3 + 4;
        ctx.fillStyle = P.pupil;
        ctx.beginPath();
        ctx.ellipse(px, py, 11 * far / wide, 14 / wide, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(px + 4, py - 5, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry * open, 0, 0, Math.PI * 2);
        ctx.strokeStyle = P.outline;
        ctx.lineWidth = this.lw - 1;
        ctx.stroke();
      }
    }

    drawBrows(ctx, fx) {
      const pose = this.pose;
      const E = {
        neutral: { tilt: 0, lift: 0, curve: 2 },
        calm: { tilt: 3, lift: 4, curve: 1 },
        joy: { tilt: -4, lift: -8, curve: 6 },
        sad: { tilt: -14, lift: -2, curve: -2 },
        angry: { tilt: 16, lift: 6, curve: 0 },
        surprise: { tilt: -2, lift: -18, curve: 7 },
      }[pose.emotion] || { tilt: 0, lift: 0, curve: 2 };
      const lift = E.lift - pose.browRaise * 10;
      ctx.strokeStyle = this.P.outline;
      ctx.lineWidth = 7;
      for (const side of [-1, 1]) {
        const x = fx + side * 42,
          y = -66 + lift;
        const t = side * E.tilt;
        ctx.beginPath();
        ctx.moveTo(x - 22, y + (side < 0 ? t : -t) * 0.5);
        ctx.quadraticCurveTo(x, y - E.curve, x + 22, y + (side < 0 ? -t : t) * 0.5);
        ctx.stroke();
      }
    }

    // Формы рта Rhubarb: A–F основные, G H X расширенные
    drawMouth(ctx, x, y, v, emotion) {
      const P = this.P;
      ctx.save();
      ctx.translate(x, y);
      ctx.strokeStyle = P.outline;
      ctx.lineWidth = this.lw;
      const smile = emotion === "joy" ? 8 : emotion === "sad" ? -8 : 3;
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
        if (teethTop) ctx.fillRect(-w, dy - h, w * 2, h * 0.32);
        if (teethBottom) ctx.fillRect(-w, dy + h * 0.7, w * 2, h * 0.3);
        ctx.restore();
        ctx.beginPath();
        ctx.ellipse(0, dy, w, h, 0, 0, Math.PI * 2);
        ctx.stroke();
      };
      switch (v) {
        case "A": // M B P — губы сомкнуты
          ctx.lineWidth = this.lw + 2;
          ctx.beginPath();
          ctx.moveTo(-24, 0);
          ctx.quadraticCurveTo(0, 3, 24, 0);
          ctx.stroke();
          break;
        case "B": // большинство согласных, «и» — зубы
          ctx.beginPath();
          ctx.roundRect(-26, -8, 52, 18, 8);
          ctx.fillStyle = P.teeth;
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(-24, 1);
          ctx.lineTo(24, 1);
          ctx.lineWidth = 2.5;
          ctx.stroke();
          break;
        case "C": // «э», «а» средне
          cavity(26, 18, 2, true, true);
          break;
        case "D": // «а» широко
          cavity(32, 30, 6, true, true);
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
        default: // X — покой, рот закрыт
          ctx.beginPath();
          ctx.moveTo(-22, -smile * 0.3);
          ctx.quadraticCurveTo(0, smile, 22, -smile * 0.3);
          ctx.stroke();
      }
      ctx.restore();
    }
  };
})();
