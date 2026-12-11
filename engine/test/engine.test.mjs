// Тесты движка в настоящем браузере (headless Edge/Chrome): IK, пружины, детерминизм.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, "..", "src", "browser");
const ROOT = path.join(HERE, "..", "..");
let browser, page;

function exe() {
  for (const p of [process.env.GLEOF_BROWSER, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium", "/usr/bin/google-chrome"])
    if (p && fs.existsSync(p)) return p;
}

before(async () => {
  browser = await chromium.launch({ executablePath: exe(), headless: true });
  page = await browser.newPage();
  await page.setContent("<html><body></body></html>");
  for (const f of ["core.js", "ink.js", "puppet.js", "anim.js", "scene.js", "main.js"])
    await page.addScriptTag({ content: fs.readFileSync(path.join(SRC, f), "utf8") });
});
after(async () => browser && (await browser.close()));

test("IK: кисть достаёт до цели, длины костей сохраняются", async () => {
  const r = await page.evaluate(() => G.ik2({ x: 0, y: 0 }, { x: 120, y: 80 }, 100, 100, 1));
  assert.ok(Math.hypot(r.end.x - 120, r.end.y - 80) < 0.5);
  assert.ok(Math.abs(Math.hypot(r.joint.x, r.joint.y) - 100) < 0.01);
});

test("IK: недостижимая цель — рука вытянута, без NaN", async () => {
  const r = await page.evaluate(() => G.ik2({ x: 0, y: 0 }, { x: 999, y: 0 }, 100, 100, 1));
  assert.ok(Number.isFinite(r.end.x) && r.end.x > 199 && r.end.x <= 200);
});

test("пружина: кончик отстаёт при движении головы, захлёстывает и успокаивается", async () => {
  const r = await page.evaluate(() => {
    const c = new G.Chain([[0, 0], [0, 25], [0, 50], [0, 75]], { stiffness: 0.07, damping: 0.86, gravity: 0 });
    c.reset(new DOMMatrix());
    const dt = 1 / 96, lag = [], tip = [];
    for (let i = 0; i < 500; i++) {
      const ax = Math.min(100, Math.max(0, (i - 10) * 10)); // быстрый поворот за ~0.1 с
      c.step(new DOMMatrix().translate(ax, 0), dt, 0);
      lag.push(c.pts[3].x - ax);
      tip.push(c.pts[3].x);
    }
    return { minLag: Math.min(...lag), maxTip: Math.max(...tip), end: tip[tip.length - 1] };
  });
  assert.ok(r.minLag < -10, `кончик должен отставать, отставание ${r.minLag}`);
  assert.ok(r.maxTip > 100.5, `должен быть захлёст, максимум ${r.maxTip}`);
  assert.ok(Math.abs(r.end - 100) < 1, `в конце успокаивается, ${r.end}`);
});

test("детерминизм: один seed — одинаковый кадр", async () => {
  const rig = JSON.parse(fs.readFileSync(path.join(ROOT, "characters", "gleof", "rig.json"), "utf8"));
  const shot = { id: "t1", start: 1, end: 2, action: "sing-bounce", emotion: "joy", camera: { type: "push", zoom: [1, 1.1] } };
  const data = { structure: { tempo: 100, beats: [0.6, 1.2, 1.8, 2.4] }, words: [], visemes: [{ start: 1.2, end: 1.5, value: "D" }], envelope: { fps: 24, values: [] } };
  const render = () => page.evaluate(({ rig, shot, data }) => {
    G.init({ rig, style: {}, data, seed: 7, fps: 24, scale: 0.25, format: "png" });
    G.beginShot(shot);
    let last;
    for (let f = 24; f < 36; f++) last = G.frame(f);
    return last;
  }, { rig, shot, data });
  const a = await render(), b = await render();
  assert.equal(a.img, b.img);
  assert.equal(a.viseme, "D");
});
