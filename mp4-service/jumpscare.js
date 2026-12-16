// POST /jumpscare { image, sound?, zoomtime?, zoomsize? } -> mp4 with sound
import { writeFile, stat, rm } from "node:fs/promises";
import { join } from "node:path";
import { body, fail, grab, guard, num, run, sendFile, tempDir } from "../lib/common.js";

const SIZE = 480, FPS = 30, IDLE = 0.6, HOLD = 0.9, MAX_BYTES = 8e6;

export default async function handler(req, res) {
  if (!guard(req, res)) return;
  let dir;
  try {
    const { image, sound, zoomtime, zoomsize } = body(req);
    if (!image) throw new Error("no image");
    const zt = num(zoomtime, 0.25, 0.05, 3), zs = num(zoomsize, 1, 0.5, 4), big = 1.6 * zs, T = IDLE + zt + HOLD;
    dir = await tempDir("js-");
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
    await run(["-y", "-loop", "1", "-framerate", String(FPS), "-i", "img", ...(sound ? ["-i", "snd"] : []),
      "-filter_complex_script", "g.txt", "-map", "[v]", "-map", "[a]", "-t", T.toFixed(3),
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "out.mp4"], dir);
    const out = join(dir, "out.mp4");
    if ((await stat(out)).size > MAX_BYTES) throw new Error("result too big");
    sendFile(res, out, "video/mp4", dir);
  } catch (e) { if (dir) rm(dir, { recursive: true, force: true }).catch(() => {}); fail(res, e); }
}
