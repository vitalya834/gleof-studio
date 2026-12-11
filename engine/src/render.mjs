#!/usr/bin/env node
// GleoF engine — рендер кукольных кадров: headless Edge/Chrome (Canvas 2D) → ffmpeg → renders/shots/<id>.mp4
// node engine/src/render.mjs --project projects/<имя> --ffmpeg <путь> [--shot s01 ...] [--scale 0.5] [--seed 1984]
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const BROWSER_SCRIPTS = ["core.js", "ink.js", "puppet.js", "anim.js", "scene.js", "main.js"];

function parseArgs(argv) {
  const a = { shot: [], scale: 1, seed: 1984, fps: 24, format: "jpeg", crf: 18, onTwos: false };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    if (k === "--project") a.project = v();
    else if (k === "--shot") a.shot.push(v());
    else if (k === "--ffmpeg") a.ffmpeg = v();
    else if (k === "--browser") a.browser = v();
    else if (k === "--scale") a.scale = parseFloat(v());
    else if (k === "--seed") a.seed = parseInt(v(), 10);
    else if (k === "--fps") a.fps = parseInt(v(), 10);
    else if (k === "--format") a.format = v();
    else if (k === "--crf") a.crf = parseInt(v(), 10);
    else if (k === "--on-twos") a.onTwos = true;
    else if (k === "--still") a.still = parseFloat(v()); // один кадр PNG в момент (с) — для проверки
    else throw new Error("Неизвестный аргумент: " + k);
  }
  if (!a.project) throw new Error("--project обязателен");
  return a;
}

const readJson = (p, d = null) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : d);

function findBrowser(explicit) {
  const c = [
    explicit,
    process.env.GLEOF_BROWSER,
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ].filter(Boolean);
  for (const p of c) if (fs.existsSync(p)) return p;
  throw new Error("Не найден Edge/Chrome: укажите paths.browser в config.yaml");
}

function ffmpegWriter(ffmpeg, out, fps, format, crf) {
  const args = [
    "-y", "-loglevel", "error",
    "-f", "image2pipe", "-framerate", String(fps), "-c:v", format === "png" ? "png" : "mjpeg", "-i", "-",
    "-vf", "scale=out_range=tv,format=yuv420p", "-color_range", "tv",
    "-c:v", "libx264", "-preset", "medium", "-crf", String(crf), "-pix_fmt", "yuv420p", "-r", String(fps),
    "-movflags", "+faststart", out,
  ];
  const p = spawn(ffmpeg, args, { stdio: ["pipe", "inherit", "inherit"] });
  const done = new Promise((res, rej) => p.on("close", (code) => (code === 0 ? res() : rej(new Error("ffmpeg код " + code)))));
  return {
    write: (buf) => new Promise((res) => (p.stdin.write(buf) ? res() : p.stdin.once("drain", res))),
    end: async () => {
      p.stdin.end();
      await done;
    },
  };
}

async function main() {
  const a = parseArgs(process.argv);
  const proj = path.resolve(a.project);
  const shots = readJson(path.join(proj, "shots.json"));
  if (!shots) throw new Error("Нет shots.json — сначала gleof board");
  const data = {
    structure: readJson(path.join(proj, "audio", "structure.json"), {}),
    words: readJson(path.join(proj, "audio", "words.json"), []),
    visemes: readJson(path.join(proj, "audio", "visemes.json"), []),
    envelope: readJson(path.join(proj, "audio", "envelope.json"), { fps: 24, values: [] }),
  };
  const style = readJson(path.join(ROOT, "styles", "gleof-folk", "style.json"), {});
  const todo = shots.filter((s) => (a.shot.length ? a.shot.includes(s.id) : s.mode !== "ai_video"));
  if (!todo.length) throw new Error("Нет кукольных кадров для рендера");

  const browser = await chromium.launch({ executablePath: findBrowser(a.browser), headless: true });
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  page.on("pageerror", (e) => console.error("  [page]", e.message));
  await page.setContent("<!doctype html><html><body style='margin:0;background:#000'></body></html>");
  for (const f of BROWSER_SCRIPTS) await page.addScriptTag({ content: fs.readFileSync(path.join(HERE, "browser", f), "utf8") });

  const outDir = path.join(proj, "renders", "shots");
  fs.mkdirSync(outDir, { recursive: true });
  const rigCache = {};

  for (const shot of todo) {
    const hero = (shot.cast && shot.cast[0]) || "gleof";
    rigCache[hero] ??= readJson(path.join(ROOT, "characters", hero, "rig.json"));
    if (!rigCache[hero]) throw new Error("Нет characters/" + hero + "/rig.json");
    await page.evaluate(
      (p) => (globalThis.G.init(p), true),
      { rig: rigCache[hero], style, data, seed: a.seed, fps: a.fps, scale: a.scale, format: a.format, onTwos: a.onTwos }
    );
    await page.evaluate((s) => globalThis.G.beginShot(s), shot);

    if (a.still != null) {
      const f = Math.round(a.still * a.fps);
      const f0 = Math.round(shot.start * a.fps);
      for (let k = f0; k < f; k++) await page.evaluate((k) => globalThis.G.frame(k, { noImage: true }), k);
      const r = await page.evaluate((f) => globalThis.G.frame(f), f);
      const out = path.join(outDir, `${shot.id}.still.${a.format === "png" ? "png" : "jpg"}`);
      fs.writeFileSync(out, Buffer.from(r.img, "base64"));
      console.log(out);
      continue;
    }

    const f0 = Math.round(shot.start * a.fps);
    const f1 = Math.round(shot.end * a.fps);
    const out = path.join(outDir, `${shot.id}.mp4`);
    const tmp = out + ".part.mp4";
    const w = ffmpegWriter(a.ffmpeg || "ffmpeg", tmp, a.fps, a.format, a.crf);
    const mouth = [];
    const t0 = Date.now();
    for (let f = f0; f < f1; f++) {
      const r = await page.evaluate((f) => globalThis.G.frame(f), f);
      mouth.push(r.viseme);
      await w.write(Buffer.from(r.img, "base64"));
      if ((f - f0) % 48 === 0) process.stdout.write(`\r  ${shot.id}: ${f - f0}/${f1 - f0} кадров`);
    }
    await w.end();
    fs.renameSync(tmp, out);
    // журнал формы рта по кадрам — для проверки синхрона (M8)
    fs.writeFileSync(path.join(outDir, `${shot.id}.mouth.json`), JSON.stringify({ fps: a.fps, start_frame: f0, visemes: mouth }));
    const sec = (Date.now() - t0) / 1000;
    console.log(`\r  ${shot.id}: ${f1 - f0} кадров за ${sec.toFixed(1)} с (${((f1 - f0) / sec).toFixed(1)} к/с) → ${path.relative(proj, out)}`);
  }
  await browser.close();
}

main().catch((e) => {
  console.error("Ошибка рендера:", e.message);
  process.exit(1);
});
