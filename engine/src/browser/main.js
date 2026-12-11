// GleoF engine — точка входа в странице: init → beginShot → frame(f) по порядку
(function () {
  const G = globalThis.G;
  const W = 1920,
    H = 1080;
  let st = null;

  G.init = function (payload) {
    const scale = payload.scale || 1;
    const cv = document.createElement("canvas");
    cv.width = Math.round(W * scale);
    cv.height = Math.round(H * scale);
    document.body.appendChild(cv);
    const charCv = document.createElement("canvas");
    charCv.width = cv.width;
    charCv.height = cv.height;
    const style = payload.style || {};
    if (style.roughness !== 0) G.ink.setup(scale, style.roughness ?? 1);
    st = {
      ...payload,
      scale,
      cv,
      ctx: cv.getContext("2d"),
      charCv,
      charCtx: charCv.getContext("2d"),
      scene: new G.Scene(payload.style || {}, payload.seed),
    };
    return { w: cv.width, h: cv.height };
  };

  G.beginShot = function (shot) {
    const seed = st.seed ^ G.hash(shot.id);
    st.shot = shot;
    st.anim = new G.Animator(shot, st.data, st.seed);
    st.puppet = new G.Puppet(st.rig, seed);
    st.dt = 1 / (st.fps * 4); // 4 подшага физики на кадр
    // разгон физики за 1 с до кадра: пружины успокаиваются, рендер с любого кадра одинаков
    st.simT = shot.start - 1.0;
    const p0 = st.anim.pose(st.simT, "X");
    st.puppet.solve(p0);
    st.puppet.resetPhysics();
    st.lastCharFrame = -1;
    return true;
  };

  function wind(t) {
    return 40 * Math.sin(t * 0.21) + 25 * Math.sin(t * 0.9 + 2);
  }

  function visemeAt(t) {
    const c = G.findCue(st.data.visemes || [], t);
    return c ? c.value : "X";
  }

  // шаг физики до момента t
  function simulateTo(t) {
    while (st.simT + st.dt <= t + 1e-9) {
      st.simT += st.dt;
      st.puppet.solve(st.anim.pose(st.simT, visemeAt(st.simT)));
      st.puppet.simulate(st.dt, wind(st.simT));
    }
  }

  G.frame = function (f, opts = {}) {
    const fps = st.fps;
    const t = f / fps;
    const shot = st.shot;
    const s = st.scale;
    const ctx = st.ctx;
    const rawCam = st.scene.camera(shot, t);
    const camFn = (d) => new DOMMatrix().scale(s).multiply(rawCam(d));

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, st.cv.width, st.cv.height);
    st.scene.drawBackground(ctx, camFn, t);

    // персонаж: «на двойках» — новая поза только на чётных кадрах
    const charFrame = st.onTwos ? f - (f % 2) : f;
    const tc = charFrame / fps;
    let vis = st.lastVis || "X";
    if (charFrame !== st.lastCharFrame) {
      simulateTo(tc);
      vis = visemeAt(tc);
      st.puppet.solve(st.anim.pose(tc, vis));
      const cc = st.charCtx;
      cc.setTransform(1, 0, 0, 1, 0, 0);
      cc.clearRect(0, 0, st.charCv.width, st.charCv.height);
      st.puppet.draw(cc, camFn(1));
      st.lastCharFrame = charFrame;
      st.lastVis = vis;
    }
    // сдвиг заливок как в старой печати: полупрозрачная копия со смещением
    const off = (st.style?.printOffset ?? 3) * s;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // дрожащий контур печати; линия «кипит» раз в boil кадров (как перерисованная от руки)
    ctx.filter = G.ink._ready ? G.ink.filterFor(charFrame, st.style?.boil ?? 3) : "none";
    if (off > 0) {
      ctx.globalAlpha = 0.22;
      ctx.globalCompositeOperation = "multiply";
      ctx.drawImage(st.charCv, off, off * 0.7);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.drawImage(st.charCv, 0, 0);
    ctx.filter = "none";
    st.scene.drawForeground(ctx, camFn, t);
    st.scene.post(ctx, f);

    if (opts.noImage) return { viseme: vis };
    const type = st.format === "png" ? "image/png" : "image/jpeg";
    const url = st.cv.toDataURL(type, 0.93);
    return { viseme: vis, img: url.slice(url.indexOf(",") + 1) };
  };
})();
