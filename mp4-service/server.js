// tiny ffmpeg service: POST /jumpscare -> mp4. no npm packages needed.
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SECRET = process.env.SECRET || "";
const SIZE = 480, FPS = 30, IDLE = 0.6, HOLD = 0.9, MAX_BYTES = 8e6;
const num = (v, d, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(+v) && v !== null && v !== "" && v !== undefined ? +v : d));

async function grab(url, limit) {
  const r = await fetch(url, { headers: { "User-Agent": "DiscordBot (https://discord.com, 1.0)" } });
  if (!r.ok) throw new Error(`download ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > limit) throw new Error("file too big");
  return b;
}
const run = (args, cwd) => new Promise((res, rej) => {
  const p = spawn("ffmpeg", args, { cwd }); let err = "";
  p.stderr.on("data", d => (err = (err + d).slice(-2000)));
  p.on("close", c => (c === 0 ? res() : rej(new Error("ffmpeg " + c + ": " + err))));
});

async function jumpscare({ image, sound, zoomtime, zoomsize }) {
  const zt = num(zoomtime, 0.25, 0.05, 3), zs = num(zoomsize, 1, 0.5, 4), big = 1.6 * zs, T = IDLE + zt + HOLD;
  const dir = await mkdtemp(join(tmpdir(), "js-"));
  try {
    await writeFile(join(dir, "img"), await grab(image, 8e6));
    if (sound) await writeFile(join(dir, "snd"), await grab(sound, 8e6));
    const s = `if(lt(t,${IDLE}),0.1+0.03*min(1,t/${IDLE}),if(lt(t,${IDLE + zt}),0.13+(${big}-0.13)*pow((t-${IDLE})/${zt},3),${big}))`;
    const amp = 0.035 * SIZE * zs, hit = `gte(t,${IDLE + zt})`;
    const graph = [
      `[0:v]format=rgba,scale=${SIZE}:${SIZE}:force_original_aspect_ratio=decrease[img]`,
      `[img]scale=w='max(2,iw*${s})':h='max(2,ih*${s})':eval=frame[sp]`,
      `color=c=black:s=${SIZE}x${SIZE}:r=${FPS}:d=${T.toFixed(3)}[bg]`,
      `[bg][sp]overlay=x='(W-w)/2+${hit}*${amp.toFixed(2)}*sin(2*PI*31*t)':y='(H-h)/2+${hit}*${amp.toFixed(2)}*sin(2*PI*23*t+1)':shortest=1,format=yuv420p[v]`,
      sound
        ? `[1:a]aformat=sample_rates=44100:channel_layouts=stereo,adelay=${Math.round(IDLE * 1000)}:all=1,apad,atrim=0:${T.toFixed(3)}[a]`
        : `anullsrc=r=44100:cl=stereo,atrim=0:${T.toFixed(3)}[a]`
    ].join(";");
    await writeFile(join(dir, "g.txt"), graph);
    const args = ["-y", "-loop", "1", "-framerate", String(FPS), "-i", "img", ...(sound ? ["-i", "snd"] : []),
      "-filter_complex_script", "g.txt", "-map", "[v]", "-map", "[a]", "-t", T.toFixed(3),
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "out.mp4"];
    await run(args, dir);
    const out = await readFile(join(dir, "out.mp4"));
    if (out.length > MAX_BYTES) throw new Error("result too big");
    return out;
  } finally { await rm(dir, { recursive: true, force: true }); }
}

http.createServer(async (req, res) => {
  if (req.method === "GET") return res.end("ok");
  try {
    if (req.method !== "POST" || req.url !== "/jumpscare") { res.statusCode = 404; return res.end("no"); }
    if (SECRET && req.headers.authorization !== `Bearer ${SECRET}`) { res.statusCode = 401; return res.end("nope"); }
    let body = ""; for await (const c of req) { body += c; if (body.length > 20000) throw new Error("too long"); }
    const mp4 = await jumpscare(JSON.parse(body));
    res.setHeader("Content-Type", "video/mp4"); res.end(mp4);
  } catch (e) { console.log(e.message); res.statusCode = 500; res.end(String(e.message).slice(0, 300)); }
}).listen(process.env.PORT || 8080);
