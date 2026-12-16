// POST /gif { video, size? } -> a gif of the first 5 seconds (the bot's /speechbox and animation commands use it for videos)
import { writeFile, stat, rm } from "node:fs/promises";
import { join } from "node:path";
import { body, fail, grab, guard, num, run, sendFile, tempDir } from "../lib/common.js";

const MAX_BYTES = 11e6; // the bot refuses anything over 12 MB

export default async function handler(req, res) {
  if (!guard(req, res)) return;
  let dir;
  try {
    const { video, size } = body(req);
    if (!video) throw new Error("no video");
    const px = Math.round(num(size, 256, 64, 640));
    dir = await tempDir("gif-");
    await writeFile(join(dir, "in"), await grab(video, 25e6));
    // sharp first (12 fps, full size). if the gif is too heavy, fewer frames first and only then a little smaller
    for (const [fps, k] of [[12, 1], [8, 1], [8, 0.8]]) {
      const w = Math.max(2, Math.round(px * k / 2) * 2);
      await run(["-y", "-t", "5", "-i", "in", "-vf",
        `fps=${fps},scale='min(${w},iw)':-2:flags=lanczos,split[a][b];[a]palettegen=reserve_transparent=0[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`, "-loop", "0", "out.gif"], dir);
      if ((await stat(join(dir, "out.gif"))).size <= MAX_BYTES) return sendFile(res, join(dir, "out.gif"), "image/gif", dir);
    }
    throw new Error("gif too big");
  } catch (e) { if (dir) rm(dir, { recursive: true, force: true }).catch(() => {}); fail(res, e); }
}
