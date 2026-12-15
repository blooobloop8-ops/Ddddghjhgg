import { readPng } from "./media.js";
import { LINE_MUTE, nope, oops, withFiles } from "./shared.js";
// ---- animated gif commands: /bounce /slide /spin /shake /pulse ----
// no libraries: this reads gifs/pngs, then writes a transparent animated gif by hand.
const ANIM_MAX = 300; // longest side (px) of the picture inside the gif
const ANIM_LIMIT = 8e6; // biggest gif we will upload, in bytes

// gif reader: every frame comes out as small RGBA, already composited (disposal + transparency handled)
function readGif(buffer, maxDim) {
  const b = new Uint8Array(buffer);
  if (String.fromCharCode(...b.subarray(0, 4)) !== "GIF8") throw new Error("not a gif");
  const W = b[6] | (b[7] << 8), H = b[8] | (b[9] << 8);
  let p = 13, gct = null;
  if (b[10] & 0x80) { const n = 3 << ((b[10] & 7) + 1); gct = b.subarray(p, p + n); p += n; }
  const k = Math.min(1, maxDim / Math.max(W, H));
  const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  const canvas = new Uint8Array(W * H * 4), frames = [];
  let gce = null, prev = null, saved = null;
  const skip = () => { while (p < b.length && b[p]) p += b[p] + 1; p++; };
  while (p < b.length && frames.length < 60) {
    const t = b[p++];
    if (t === 0x3b) break;
    if (t === 0x21) {
      const label = b[p++];
      if (label === 0xf9) gce = { disposal: (b[p + 1] >> 2) & 7, trans: b[p + 1] & 1 ? b[p + 4] : -1, delay: (b[p + 2] | (b[p + 3] << 8)) * 10 };
      skip();
      continue;
    }
    if (t !== 0x2c) break;
    const fx = b[p] | (b[p + 1] << 8), fy = b[p + 2] | (b[p + 3] << 8), fw = b[p + 4] | (b[p + 5] << 8), fh = b[p + 6] | (b[p + 7] << 8);
    const flags = b[p + 8]; p += 9;
    let table = gct;
    if (flags & 0x80) { const n = 3 << ((flags & 7) + 1); table = b.subarray(p, p + n); p += n; }
    const min = b[p++], parts = [];
    while (p < b.length && b[p]) { parts.push(b.subarray(p + 1, p + 1 + b[p])); p += b[p] + 1; }
    p++;
    const data = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
    parts.reduce((o, x) => (data.set(x, o), o + x.length), 0);
    const pix = lzwDecode(data, min, fw * fh);
    // put the previous frame's disposal into effect, then draw this one
    if (prev?.disposal === 2) for (let y = prev.y; y < Math.min(H, prev.y + prev.h); y++) canvas.fill(0, (y * W + prev.x) * 4, (y * W + Math.min(W, prev.x + prev.w)) * 4);
    else if (prev?.disposal === 3 && saved) canvas.set(saved);
    const g = gce || { disposal: 0, trans: -1, delay: 100 };
    if (g.disposal === 3) saved = canvas.slice();
    const rows = [], pass = [[0, 8], [4, 8], [2, 4], [1, 2]];
    if (flags & 0x40) pass.forEach(([s, st]) => { for (let y = s; y < fh; y += st) rows.push(y); });
    else for (let y = 0; y < fh; y++) rows.push(y);
    for (let r = 0; r < fh; r++) {
      const Y = fy + rows[r];
      if (Y >= H) continue;
      for (let x = 0; x < fw; x++) {
        const v = pix[r * fw + x], X = fx + x;
        if (v === g.trans || X >= W || !table) continue;
        const o = (Y * W + X) * 4;
        canvas[o] = table[v * 3]; canvas[o + 1] = table[v * 3 + 1]; canvas[o + 2] = table[v * 3 + 2]; canvas[o + 3] = 255;
      }
    }
    frames.push({ rgba: shrink(canvas, W, H, w, h), delay: g.delay <= 10 ? 100 : g.delay });
    prev = { disposal: g.disposal, x: fx, y: fy, w: fw, h: fh };
    gce = null;
  }
  if (!frames.length) throw new Error("empty gif");
  return { w, h, frames };
}
function lzwDecode(data, min, n) {
  const out = new Uint8Array(n), clear = 1 << min, end = clear + 1;
  const prefix = new Uint16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
  for (let c = 0; c < clear; c++) suffix[c] = c;
  let size = min + 1, mask = (1 << size) - 1, next = end + 1, old = -1, first = 0, bits = 0, acc = 0, o = 0;
  for (let i = 0; o < n;) {
    while (bits < size && i < data.length) { acc |= data[i++] << bits; bits += 8; }
    if (bits < size) break;
    const code = acc & mask; acc >>>= size; bits -= size;
    if (code === clear) { size = min + 1; mask = (1 << size) - 1; next = end + 1; old = -1; continue; }
    if (code === end) break;
    if (old === -1) { out[o++] = code; old = code; first = code; continue; }
    let c = code, sp = 0;
    if (c >= next) { stack[sp++] = first; c = old; }
    while (c >= clear) { stack[sp++] = suffix[c]; c = prefix[c]; }
    first = c; stack[sp++] = c;
    if (next < 4096) {
      prefix[next] = old; suffix[next] = first; next++;
      if ((next & mask) === 0 && size < 12) { size++; mask = (1 << size) - 1; }
    }
    old = code;
    while (sp > 0 && o < n) out[o++] = stack[--sp];
  }
  return out;
}
// area-averaged downscale of RGBA (colour weighted by alpha so edges stay clean)
function shrink(src, W, H, w, h) {
  if (W === w && H === h) return src.slice();
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * H / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * H / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * W / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * W / w));
      let r = 0, g = 0, bl = 0, a = 0, c = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
        const i = (yy * W + xx) * 4, al = src[i + 3];
        r += src[i] * al; g += src[i + 1] * al; bl += src[i + 2] * al; a += al; c++;
      }
      const o = (y * w + x) * 4;
      if (a) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = bl / a; out[o + 3] = a / c; }
    }
  }
  return out;
}

// colour palette for the whole animation (median cut). index 0 is always "see through"
function makePalette(frames) {
  const hist = new Uint32Array(1 << 18), key = (r, g, b) => ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
  for (const f of frames) for (let i = 0; i < f.rgba.length; i += 4)
    if (f.rgba[i + 3] >= 128) hist[key(f.rgba[i], f.rgba[i + 1], f.rgba[i + 2])]++;
  const all = [];
  for (let c = 0; c < hist.length; c++) if (hist[c]) all.push(c);
  const chan = [c => c >> 12, c => (c >> 6) & 63, c => c & 63];
  const info = keys => {
    let best = 0, bestRange = -1, pop = 0;
    chan.forEach((f, ci) => {
      let lo = 63, hi = 0;
      for (const c of keys) { const v = f(c); if (v < lo) lo = v; if (v > hi) hi = v; }
      if (hi - lo > bestRange) { bestRange = hi - lo; best = ci; }
    });
    for (const c of keys) pop += hist[c];
    return { keys, ch: best, range: bestRange, pop };
  };
  const boxes = all.length ? [info(all)] : [];
  while (boxes.length < 255) {
    let pick = -1;
    boxes.forEach((bx, n) => { if (bx.keys.length > 1 && (pick < 0 || bx.pop > boxes[pick].pop)) pick = n; });
    if (pick < 0) break;
    const bx = boxes[pick], f = chan[bx.ch];
    bx.keys.sort((a, c) => f(a) - f(c));
    let run = 0, cut = 1;
    for (let i = 0; i < bx.keys.length - 1; i++) { run += hist[bx.keys[i]]; cut = i + 1; if (run * 2 >= bx.pop) break; }
    boxes.splice(pick, 1, info(bx.keys.slice(0, cut)), info(bx.keys.slice(cut)));
  }
  const table = new Uint8Array(768), lut = new Uint8Array(1 << 18);
  boxes.forEach((bx, n) => {
    let r = 0, g = 0, b = 0;
    for (const c of bx.keys) { const wgt = hist[c]; r += (c >> 12) * wgt; g += ((c >> 6) & 63) * wgt; b += (c & 63) * wgt; lut[c] = n + 1; }
    table[(n + 1) * 3] = Math.min(255, Math.round(r / bx.pop * 4 + 2));
    table[(n + 1) * 3 + 1] = Math.min(255, Math.round(g / bx.pop * 4 + 2));
    table[(n + 1) * 3 + 2] = Math.min(255, Math.round(b / bx.pop * 4 + 2));
  });
  return { table, lut, key };
}

// gif writer
function lzwEncode(pix, w) {
  const out = new Uint8Array(pix.length * 2 + 1024), HS = 1 << 14, keys = new Int32Array(HS), vals = new Uint16Array(HS);
  let n = 0, acc = 0, bits = 0, size = 9, next = 258;
  const emit = code => { acc |= code << bits; bits += size; while (bits >= 8) { out[n++] = acc & 255; acc >>>= 8; bits -= 8; } };
  const reset = () => { keys.fill(-1); size = 9; next = 258; };
  reset(); emit(256);
  let cur = pix[0];
  for (let i = 1; i < pix.length; i++) {
    const c = pix[i], k = (cur << 8) | c;
    let h = Math.imul(k, 0x9e3779b1) >>> 18;
    while (keys[h] !== -1 && keys[h] !== k) h = (h + 1) & (HS - 1);
    if (keys[h] === k) { cur = vals[h]; continue; }
    emit(cur);
    if (next < 4096) {
      keys[h] = k; vals[h] = next;
      if (next === (1 << size)) size++;
      next++;
    } else { emit(256); reset(); }
    cur = c;
  }
  emit(cur); emit(257);
  if (bits) out[n++] = acc & 255;
  return out.subarray(0, n);
}
function writeGif(ow, oh, table, frames, delay) {
  const parts = [], u16 = v => [v & 255, v >> 8];
  parts.push(new Uint8Array([...[..."GIF89a"].map(c => c.charCodeAt(0)), ...u16(ow), ...u16(oh), 0xf7, 0, 0]), table);
  parts.push(new Uint8Array([0x21, 0xff, 11, ...[..."NETSCAPE2.0"].map(c => c.charCodeAt(0)), 3, 1, 0, 0, 0]));
  for (const f of frames) {
    parts.push(new Uint8Array([0x21, 0xf9, 4, 9, ...u16(delay), 0, 0, 0x2c, ...u16(f.x), ...u16(f.y), ...u16(f.w), ...u16(f.h), 0]));
    const data = lzwEncode(f.data, f.w), blocks = [8];
    for (let o = 0; o < data.length; o += 255) { const part = data.subarray(o, o + 255); blocks.push(part.length, ...part); }
    blocks.push(0);
    parts.push(new Uint8Array(blocks));
  }
  parts.push(new Uint8Array([0x3b]));
  return new Blob(parts, { type: "image/gif" });
}

// draws the picture (palette indexes) rotated and scaled around (cx, cy); returns just the rectangle that changed
function drawSprite(src, sw, sh, ow, oh, cx, cy, ang, sx, sy = sx) {
  const cos = Math.cos(ang), sin = Math.sin(ang), hx = sw / 2, hy = sh / 2;
  // rotate first, then stretch, so a squash stays flat on the screen even while spinning
  const ex = sx * (Math.abs(cos) * hx + Math.abs(sin) * hy), ey = sy * (Math.abs(sin) * hx + Math.abs(cos) * hy);
  const x0 = Math.max(0, Math.floor(cx - ex)), x1 = Math.min(ow, Math.ceil(cx + ex));
  const y0 = Math.max(0, Math.floor(cy - ey)), y1 = Math.min(oh, Math.ceil(cy + ey));
  if (x1 <= x0 || y1 <= y0) return { x: 0, y: 0, w: 1, h: 1, data: new Uint8Array(1) };
  const rw = x1 - x0, rh = y1 - y0, data = new Uint8Array(rw * rh);
  let minX = rw, maxX = -1, minY = rh, maxY = -1;
  for (let y = 0; y < rh; y++) {
    const dy = (y0 + y + 0.5 - cy) / sy;
    for (let x = 0; x < rw; x++) {
      const dx = (x0 + x + 0.5 - cx) / sx;
      const u = Math.floor(dx * cos + dy * sin + sw / 2), v = Math.floor(-dx * sin + dy * cos + sh / 2);
      if (u < 0 || v < 0 || u >= sw || v >= sh) continue;
      const c = src[v * sw + u];
      if (!c) continue;
      data[y * rw + x] = c;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return { x: 0, y: 0, w: 1, h: 1, data: new Uint8Array(1) };
  // trim to the pixels that are actually drawn
  const tw = maxX - minX + 1, th = maxY - minY + 1, trimmed = new Uint8Array(tw * th);
  for (let y = 0; y < th; y++) trimmed.set(data.subarray((minY + y) * rw + minX, (minY + y) * rw + minX + tw), y * tw);
  return { x: x0 + minX, y: y0 + minY, w: tw, h: th, data: trimmed };
}

// what each command does. w and h are the picture's size on the canvas, at(u) says where it is at loop phase u (0 to 1)
function animPlan(name, o, w, h) {
  const TAU = Math.PI * 2, D = Math.ceil(Math.hypot(w, h)), m = Math.pow(1.35, (o.speed ?? 5) - 5);
  if (name === "bounce") {
    // squish: it lands, squashes flat on the ground, then springs up and floats a little fatter at the top
    const up = Math.round(h * (o.height ?? 33) / 100), spin = !!o.spin, q = (o.squish || 0) / 10, f = q ? 0.25 : 0;
    const bh = spin ? D : Math.ceil(h), bw = Math.ceil((spin ? D : w) * (1 + 0.41 * q));
    return { ow: bw, oh: bh + up, ms: 750 / (1 - f) / m,
      at: u => {
        const v = u < f ? 0 : (u - f) / (1 - f), lift = up * Math.sin(Math.PI * v);
        let sx = 1, sy = 1;
        if (q) {
          const s = Math.sin(Math.PI * (u < f ? u / f : v));
          sx = 1 + (u < f ? 0.41 : 0.13) * q * s; sy = 1 - (u < f ? 0.39 : 0.13) * q * s;
        }
        // the bottom edge stays planted, so the squash grows up from the ground
        return { cx: bw / 2, cy: bh + up - bh / 2 * sy - lift, ang: spin ? TAU * v : 0, sx, sy };
      } };
  }
  if (name === "slide") {
    const spin = !!o.spin, ow = Math.ceil(Math.max(w, h) * 3), oh = spin ? D : Math.ceil(h), half = (spin ? D : w) / 2;
    // spinning means rolling: it turns exactly as far as it travels
    return { ow, oh, ms: 1500 / m,
      at: u => { const cx = -half + (ow + 2 * half) * u; return { cx, cy: oh / 2, ang: spin ? cx / (Math.min(w, h) / 2) : 0 }; } };
  }
  if (name === "spin") {
    const dir = o.direction === "ccw" ? -1 : 1;
    return { ow: D, oh: D, ms: 1000 / m, at: u => ({ cx: D / 2, cy: D / 2, ang: dir * TAU * u }) };
  }
  if (name === "shake") {
    const power = (o.intensity ?? 5) / 5, amp = Math.max(w, h) * 0.06 * power, pad = Math.ceil(amp) + 2, S = D + pad * 2;
    return { ow: S, oh: S, ms: 600 / m, at: u => ({
      cx: S / 2 + amp * Math.sin(TAU * 7 * u), cy: S / 2 + amp * Math.sin(TAU * 5 * u + 1.3), ang: 0.1 * power * Math.sin(TAU * 6 * u + 0.5) }) };
  }
  // pulse: two quick heartbeats, then a rest
  const a = 0.06 * (o.strength ?? 5), ow = Math.ceil(w * (1 + a)), oh = Math.ceil(h * (1 + a));
  return { ow, oh, ms: 900 / m, at: u => ({ cx: ow / 2, cy: oh / 2, ang: 0, s: 1 + a * Math.pow(Math.max(0, Math.sin(2 * TAU * u)), 1.5) }) };
}

// turns the source frames into palette indexes once, so retries at a smaller size are cheap
function prepareAnim(src) {
  const pal = makePalette(src.frames);
  const idx = src.frames.map(f => {
    const out = new Uint8Array(src.w * src.h);
    for (let i = 0; i < out.length; i++) out[i] = f.rgba[i * 4 + 3] < 128 ? 0 : pal.lut[pal.key(f.rgba[i * 4], f.rgba[i * 4 + 1], f.rgba[i * 4 + 2])];
    return out;
  });
  const starts = [];
  let dur = 0;
  src.frames.forEach(f => { starts.push(dur); dur += f.delay; });
  return { sw: src.w, sh: src.h, pal, idx, starts, dur };
}
function renderAnim(prep, name, o, k = 1) {
  const { sw, sh, idx, starts, dur, pal } = prep, plan = animPlan(name, o, sw * k, sh * k);
  const ms = Math.max(250, plan.ms);
  // an animated source plays through while the effect repeats, so a gif keeps moving
  const reps = idx.length > 1 ? Math.max(1, Math.min(Math.round(dur / ms), Math.floor(3500 / ms))) : 1;
  const total = ms * reps, n = Math.max(6, Math.min(70, Math.round(total / 40)));
  const delay = Math.max(2, Math.round(total / n / 10)), frames = [];
  for (let j = 0; j < n; j++) {
    const p = plan.at((j * reps / n) % 1), t = (j * total / n) % dur;
    let fi = 0;
    while (fi + 1 < starts.length && starts[fi + 1] <= t) fi++;
    frames.push(drawSprite(idx[fi], sw, sh, plan.ow, plan.oh, p.cx, p.cy, p.ang || 0, k * (p.sx ?? p.s ?? 1), k * (p.sy ?? p.s ?? 1)));
  }
  return writeGif(plan.ow, plan.oh, pal.table, frames, delay);
}

// gets the first frame of anything (png, jpg, webp, video thumbnail) as one RGBA picture, same route /speechbox uses
async function stillPicture(file) {
  const scale = Math.min(1, ANIM_MAX / Math.max(file.width, file.height));
  const url = new URL(file.proxy_url);
  url.searchParams.set("format", "png");
  url.searchParams.set("width", Math.max(1, Math.round(file.width * scale)));
  url.searchParams.set("height", Math.max(1, Math.round(file.height * scale)));
  const sources = [url.toString()];
  if (file.content_type === "image/png") sources.push(file.url);
  sources.push("https://images.weserv.nl/?" + new URLSearchParams(
    { url: String(file.content_type).startsWith("video/") ? url.toString() : file.url, output: "png", w: String(ANIM_MAX), h: String(ANIM_MAX), fit: "inside", we: "" }));
  let problem;
  for (const source of sources) {
    try {
      const r = await fetch(source, { headers: { "User-Agent": "DiscordBot (https://discord.com, 1.0)" } });
      if (!r.ok || !String(r.headers.get("content-type")).startsWith("image/png")) throw new Error(`download ${r.status} from ${new URL(source).hostname} (${file.content_type})`);
      const pic = await readPng(await r.arrayBuffer()), rgba = new Uint8Array(pic.w * pic.h * 4);
      for (let y = 0; y < pic.h; y++) for (let x = 0; x < pic.w; x++) rgba.set(pic.get(x, y), (y * pic.w + x) * 4);
      return { w: pic.w, h: pic.h, frames: [{ rgba, delay: 100 }] };
    } catch (e) { problem = e; }
  }
  throw problem;
}
async function loadAnimSource(file) {
  const type = String(file.content_type || "");
  if (!file.width || !(type.startsWith("image/") || type.startsWith("video/")))
    throw nope("I can only animate pictures, gifs and videos. Feed me one of those.");
  if (type === "image/gif") {
    const scale = Math.min(1, ANIM_MAX / Math.max(file.width, file.height));
    const url = new URL(file.proxy_url);
    url.searchParams.set("width", Math.max(1, Math.round(file.width * scale)));
    url.searchParams.set("height", Math.max(1, Math.round(file.height * scale)));
    // the resized copy first (smaller, keeps the animation), then the original file
    for (const source of [url.toString(), file.url]) {
      try {
        const r = await fetch(source, { headers: { "User-Agent": "DiscordBot (https://discord.com, 1.0)" } });
        if (!r.ok) throw new Error(`download ${r.status}`);
        return readGif(await r.arrayBuffer(), ANIM_MAX);
      } catch (e) { console.log(e.stack); }
    }
  }
  return stillPicture(file); // videos animate their thumbnail
}

export const ANIMS = new Set(["bounce", "slide", "spin", "shake", "pulse"]);
export async function sendAnimation(i) {
  const hook = `https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`;
  try {
    const name = i.data.name, options = Object.fromEntries((i.data.options || []).map(o => [o.name, o.value]));
    const prep = prepareAnim(await loadAnimSource(i.data.resolved.attachments[options.attachment]));
    let gif;
    // too big for Discord? shrink and try again
    for (const k of [1, 0.7, 0.5]) {
      gif = renderAnim(prep, name, options, k);
      if (gif.size <= ANIM_LIMIT) break;
    }
    if (gif.size > ANIM_LIMIT) throw nope("That came out too big for Discord, even squished. Try something smaller.");
    const sent = await fetch(hook, { method: "PATCH", body: withFiles({}, [[gif, `${name}.gif`]]) });
    if (!sent.ok) throw new Error(`upload ${sent.status}`);
  } catch (e) {
    console.log(e.stack);
    await fetch(hook, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: e.asked ? e.message : oops(LINE_MUTE, 8) }) });
  }
}
