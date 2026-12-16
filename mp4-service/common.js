// shared helpers for the vercel functions. ffmpeg comes from the ffmpeg-static package.
import { spawn } from "node:child_process";
import { copyFile, chmod, access, mkdtemp, rm } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ffmpegStatic from "ffmpeg-static";

export const num = (v, d, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(+v) && v !== null && v !== "" && v !== undefined ? +v : d));

// the binary is copied to /tmp once, so it is certain to be executable
let ffmpegPath;
async function ffmpeg() {
  if (ffmpegPath) return ffmpegPath;
  const target = join(tmpdir(), "ffmpeg-bin");
  try { await access(target); } catch { await copyFile(ffmpegStatic, target); await chmod(target, 0o755); }
  return (ffmpegPath = target);
}
export async function run(args, cwd) {
  const bin = await ffmpeg();
  return new Promise((res, rej) => {
    const p = spawn(bin, args, { cwd }); let err = "";
    p.stderr.on("data", d => (err = (err + d).slice(-2000)));
    p.on("error", rej);
    p.on("close", c => (c === 0 ? res() : rej(new Error("ffmpeg " + c + ": " + err))));
  });
}
export async function grab(url, limit) {
  const r = await fetch(url, { headers: { "User-Agent": "DiscordBot (https://discord.com, 1.0)" }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`download ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > limit) throw new Error("file too big");
  return b;
}
export const tempDir = prefix => mkdtemp(join(tmpdir(), prefix));
export const body = req => (typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {});

// checks POST + secret. returns false (and answers) when the request should stop
export function guard(req, res) {
  if (req.method === "GET") { res.statusCode = 200; res.end("ok"); return false; }
  if (req.method !== "POST") { res.statusCode = 405; res.end("no"); return false; }
  const secret = process.env.SECRET || "";
  if (secret && req.headers.authorization !== `Bearer ${secret}`) { res.statusCode = 401; res.end("nope"); return false; }
  return true;
}
// streams a file back. streamed responses are not held to vercel's 4.5 MB limit for normal responses
export function sendFile(res, file, type, dir) {
  res.statusCode = 200;
  res.setHeader("Content-Type", type);
  const s = createReadStream(file);
  const done = () => rm(dir, { recursive: true, force: true }).catch(() => {});
  res.on("close", done);
  s.on("error", e => { res.destroy(e); });
  s.pipe(res);
}
export const fail = (res, e) => {
  console.log(e.stack || e.message);
  if (!res.headersSent) { res.statusCode = 500; res.end(String(e.message).slice(0, 300)); } else res.destroy();
};
