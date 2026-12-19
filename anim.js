import { readPng } from "./media.js";
import { LINE_MUTE, nope, oops, where, withFiles } from "./shared.js";
// ---- animated gif commands: /bounce /slide /spin /shake /pulse /dvd /infinity /jumpscare /loophole /morph /circle /blob ----
// no libraries: this reads gifs/pngs, then writes a transparent animated gif by hand.
const ANIM_MAX = 300; // longest side (px) of a still picture inside the gif
const MOTION_MAX = 256; // same for gifs and videos: they have many frames, so each one is kept smaller (the output is shrunk to fit anyway)
const MOTION_FRAMES = 24; // a gif or video is boiled down to about this many frames, spread over its whole length
const MORPH_MAX = 300; // longest side of a morph gif
const STAGE_MAX = 720; // longest side of an animated gif
const ANIM_LIMIT = 8e6; // biggest gif we will upload, in bytes
const PIXEL_LIMIT = 2.5e6; // an original bigger than this (width x height) is never downloaded whole, only shrunk copies of it
const smallEnough = f => (f.width || 0) * (f.height || 0) <= PIXEL_LIMIT && (f.size || 0) <= 6e6;
// every download gets a time limit, so a stuck one can't leave the bot "thinking" forever
const grab = url => fetch(url, { headers: { "User-Agent": "DiscordBot (https://discord.com, 1.0)" }, signal: AbortSignal.timeout(9000) });

// gif reader: every frame comes out as small RGBA, already composited (disposal + transparency handled)
function readGif(buffer, maxDim) {
  const b = new Uint8Array(buffer);
  if (String.fromCharCode(...b.subarray(0, 4)) !== "GIF8") throw new Error("not a gif");
  const W = b[6] | (b[7] << 8), H = b[8] | (b[9] << 8);
  if (W * H > 6e6) throw new Error("gif too big");
  let p = 13, gct = null;
  if (b[10] & 0x80) { const n = 3 << ((b[10] & 7) + 1); gct = b.subarray(p, p + n); p += n; }
  const k = Math.min(1, maxDim / Math.max(W, H));
  const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  const canvas = new Uint8Array(W * H * 4), frames = [];
  // every frame costs about W x H of work, so the bigger the gif, the fewer frames we keep. this stops a huge gif from running the bot out of time
  const maxFrames = Math.max(8, Math.min(MOTION_FRAMES, Math.floor(30e6 / (W * H))));
  let gce = null, prev = null, saved = null;
  const skip = () => { while (p < b.length && b[p]) p += b[p] + 1; p++; };
  // count the frames first (cheap, nothing is decoded), so we know how many to skip to land near maxFrames
  let count = 0;
  for (let q = p; q < b.length;) {
    const t = b[q++];
    if (t === 0x3b) break;
    if (t === 0x21) { q++; while (q < b.length && b[q]) q += b[q] + 1; q++; continue; }
    if (t !== 0x2c) break;
    const f = b[q + 8]; q += 9;
    if (f & 0x80) q += 3 << ((f & 7) + 1);
    q++;
    while (q < b.length && b[q]) q += b[q] + 1;
    q++; count++;
  }
  const step = Math.max(1, Math.ceil(Math.min(count, 300) / maxFrames));
  let seen = 0;
  while (p < b.length && seen < 300) {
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
    // keep one frame out of every `step`. the ones in between are only drawn into the canvas (needed so the next kept frame is right), and their time is added to the kept frame
    if (seen++ % step === 0) frames.push({ rgba: shrink(canvas, W, H, w, h), delay: 0 });
    frames[frames.length - 1].delay += g.delay <= 10 ? 100 : g.delay; // every frame's time goes to the kept frame before it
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
  // colours made by smooth resampling were never in the source, so find the closest palette entry (cached)
  const cache = new Uint8Array(1 << 18), count = boxes.length;
  const nearest = (r, g, b) => {
    const k = key(r, g, b);
    if (lut[k]) return lut[k];
    if (cache[k]) return cache[k];
    let best = 1, bd = Infinity;
    for (let n = 1; n <= count; n++) {
      const dr = table[n * 3] - r, dg = table[n * 3 + 1] - g, db = table[n * 3 + 2] - b, d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
      if (d < bd) { bd = d; best = n; }
    }
    return (cache[k] = best);
  };
  return { table, lut, key, nearest };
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
function writeGif(ow, oh, table, frames, delay, loop = true) {
  const parts = [], u16 = v => [v & 255, v >> 8];
  parts.push(new Uint8Array([...[..."GIF89a"].map(c => c.charCodeAt(0)), ...u16(ow), ...u16(oh), 0xf7, 0, 0]), table);
  if (loop) parts.push(new Uint8Array([0x21, 0xff, 11, ...[..."NETSCAPE2.0"].map(c => c.charCodeAt(0)), 3, 1, 0, 0, 0]));
  for (const f of frames) {
    parts.push(new Uint8Array([0x21, 0xf9, 4, f.keep ? 5 : 9, ...u16(f.delay ?? delay), 0, 0, 0x2c, ...u16(f.x), ...u16(f.y), ...u16(f.w), ...u16(f.h), 0]));
    const data = lzwEncode(f.data, f.w), blocks = [8];
    for (let o = 0; o < data.length; o += 255) { const part = data.subarray(o, o + 255); blocks.push(part.length, ...part); }
    blocks.push(0);
    parts.push(new Uint8Array(blocks));
  }
  parts.push(new Uint8Array([0x3b]));
  return new Blob(parts, { type: "image/gif" });
}

// draws the picture rotated and scaled around (cx, cy); returns just the rectangle that changed.
// it samples the full-colour picture smoothly (bilinear) and only then picks a palette colour, so moving and
// resizing no longer turns the picture into blocky, smeared pixels
function drawSprite(src, sw, sh, ow, oh, cx, cy, ang, sx, sy = sx, pal, srcIdx) {
  const cos = Math.cos(ang), sin = Math.sin(ang), hx = sw / 2, hy = sh / 2;
  // rotate first, then stretch, so a squash stays flat on the screen even while spinning
  const ex = sx * (Math.abs(cos) * hx + Math.abs(sin) * hy), ey = sy * (Math.abs(sin) * hx + Math.abs(cos) * hy);
  const x0 = Math.max(0, Math.floor(cx - ex)), x1 = Math.min(ow, Math.ceil(cx + ex));
  const y0 = Math.max(0, Math.floor(cy - ey)), y1 = Math.min(oh, Math.ceil(cy + ey));
  if (x1 <= x0 || y1 <= y0) return { x: 0, y: 0, w: 1, h: 1, data: new Uint8Array(1) };
  const rw = x1 - x0, rh = y1 - y0, data = new Uint8Array(rw * rh);
  let minX = rw, maxX = -1, minY = rh, maxY = -1;
  if (ang === 0 && sx === 1 && sy === 1 && srcIdx) {
    // the picture only moves (no turning, no resizing): copy its pixels as they are. exact, and several times faster
    const ox = Math.round(cx - hx), oy = Math.round(cy - hy);
    for (let y = 0; y < rh; y++) {
      const v = y0 + y - oy;
      if (v < 0 || v >= sh) continue;
      for (let x = 0; x < rw; x++) {
        const u = x0 + x - ox;
        if (u < 0 || u >= sw) continue;
        const c = srcIdx[v * sw + u];
        if (!c) continue;
        data[y * rw + x] = c;
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  } else {
  // when the picture is drawn much smaller than it is, average a few samples per pixel so it doesn't get jagged
  const ss = Math.min(sx, sy) < 0.6 ? 2 : 1, step = 1 / ss, lut = pal.lut, n2 = ss * ss;
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      let r = 0, g = 0, bl = 0, al = 0;
      for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) {
        const dy = (y0 + y + (j + 0.5) * step - cy) / sy, dx = (x0 + x + (i + 0.5) * step - cx) / sx;
        const u = dx * cos + dy * sin + hx, v = -dx * sin + dy * cos + hy;
        if (u < 0 || v < 0 || u >= sw || v >= sh) continue;
        // bilinear sample, weighted by transparency
        const fu = Math.min(sw - 1, Math.max(0, u - 0.5)), fv = Math.min(sh - 1, Math.max(0, v - 0.5));
        const iu = fu | 0, iv = fv | 0, tu = fu - iu, tv = fv - iv, ju = iu + 1 < sw ? iu + 1 : iu, jv = iv + 1 < sh ? iv + 1 : iv;
        const p = (iv * sw + iu) * 4, q = (iv * sw + ju) * 4, s = (jv * sw + iu) * 4, t = (jv * sw + ju) * 4;
        const a0 = src[p + 3] * (1 - tu) * (1 - tv), a1 = src[q + 3] * tu * (1 - tv), a2 = src[s + 3] * (1 - tu) * tv, a3 = src[t + 3] * tu * tv;
        r += src[p] * a0 + src[q] * a1 + src[s] * a2 + src[t] * a3;
        g += src[p + 1] * a0 + src[q + 1] * a1 + src[s + 1] * a2 + src[t + 1] * a3;
        bl += src[p + 2] * a0 + src[q + 2] * a1 + src[s + 2] * a2 + src[t + 2] * a3;
        al += a0 + a1 + a2 + a3;
      }
      if (al / n2 < 128) continue; // mostly see-through here
      const R = r / al, G = g / al, B = bl / al;
      data[y * rw + x] = lut[((R & 252) << 10) | ((G & 252) << 4) | ((B & 252) >> 2)] || pal.nearest(R, G, B);
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  }
  if (maxX < 0) return { x: 0, y: 0, w: 1, h: 1, data: new Uint8Array(1) };
  // trim to the pixels that are actually drawn
  const tw = maxX - minX + 1, th = maxY - minY + 1, trimmed = new Uint8Array(tw * th);
  for (let y = 0; y < th; y++) trimmed.set(data.subarray((minY + y) * rw + minX, (minY + y) * rw + minX + tw), y * tw);
  return { x: x0 + minX, y: y0 + minY, w: tw, h: th, data: trimmed };
}

// draws several copies of the picture on top of each other (largest first) into one full frame
function drawLayers(src, sw, sh, ow, oh, layers, k, pal, srcIdx) {
  const data = new Uint8Array(ow * oh);
  for (const p of layers) {
    const r = drawSprite(src, sw, sh, ow, oh, p.cx, p.cy, p.ang || 0, k * (p.sx ?? p.s ?? 1), k * (p.sy ?? p.s ?? 1), pal, srcIdx);
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) { const c = r.data[y * r.w + x]; if (c) data[(r.y + y) * ow + r.x + x] = c; }
  }
  return { x: 0, y: 0, w: ow, h: oh, data };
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
  const tri = t => { t = ((t % 1) + 1) % 1; return t < 0.5 ? t * 2 : 2 - t * 2; };
  if (name === "dvd") {
    // classic screensaver: it flies in a straight line and bounces off all four walls
    const spin = Math.round(o.spin ?? 0), ow = Math.ceil(Math.max(w, h) * 4), oh = Math.ceil(Math.max(w, h) * 3);
    const bound = spin ? Math.hypot(w, h) : w, boundH = spin ? Math.hypot(w, h) : h;
    const sc = Math.min((o.size ?? 100) / 100, (ow * 0.9) / bound, (oh * 0.9) / boundH), bw = bound * sc, bh = boundH * sc;
    return { ow, oh, ms: 6000 / m, maxN: 100,
      at: u => ({ cx: bw / 2 + (ow - bw) * tri(3 * u), cy: bh / 2 + (oh - bh) * tri(2 * u + 0.13), ang: TAU * spin * u, s: sc }) };
  }
  if (name === "infinity") {
    // lemniscate (an infinity sign) like a boss flying about the arena
    const ow = Math.ceil(o.owidth ? o.owidth : Math.max(w, h) * 4), oh = Math.ceil(o.oheight ? o.oheight : Math.max(w, h) * 2.4);
    const sc = Math.min(1, (ow * 0.4) / w, (oh * 0.6) / h), bw = w * sc, bh = h * sc;
    const pw = Math.max(0, Math.min(o.width ? o.width : Infinity, ow - bw)), ph = Math.max(0, Math.min(o.height ? o.height : Infinity, oh - bh));
    return { ow, oh, ms: Math.min(10, o.duration ?? 4) * 1000, maxN: 100,
      at: u => { const t = TAU * u, d = 1 + Math.sin(t) ** 2;
        return { cx: ow / 2 + pw / 2 * Math.cos(t) / d, cy: oh / 2 + ph / 2 * (Math.sin(t) * Math.cos(t) / d) / 0.35355, ang: 0.12 * Math.sin(2 * t), s: sc }; } };
  }
  if (name === "circle") {
    const D2 = Math.hypot(w, h), pw = o.width ? o.width : Math.max(w, h) * 2, ph = o.height ? o.height : Math.max(w, h) * 2;
    const ow = Math.ceil(pw + w), oh = Math.ceil(ph + h);
    return { ow, oh, ms: 2000 / m, maxN: 80, at: u => ({ cx: ow / 2 + pw / 2 * Math.cos(TAU * u), cy: oh / 2 + ph / 2 * Math.sin(TAU * u), ang: 0 }) };
  }
  if (name === "blob") {
    // volume-preserving jelly wobble: wide and short, then tall and thin
    const q = (o.squish ?? 5) / 10, ow = Math.ceil(o.owidth ? o.owidth : w * 1.8), oh = Math.ceil(o.oheight ? o.oheight : h * 1.8);
    const f = 1 + 0.5 * q, base = Math.min(1, ow / (w * f), oh / (h * f));
    return { ow, oh, ms: Math.min(10, o.duration ?? 1.5) * 1000, maxN: 100,
      at: u => { const a = 0.4 * q * (0.75 * Math.sin(TAU * u) + 0.25 * Math.sin(TAU * 3 * u + 0.8)), sx = 1 + a;
        return { cx: ow / 2, cy: oh / 2, ang: 0, sx: base * sx, sy: base / sx }; } };
  }
  if (name === "loophole") {
    // endless zoom into the picture, like a picture of the picture of the picture
    const q = 0.6, ow = Math.ceil(w), oh = Math.ceil(h);
    return { ow, oh, ms: 2500 / m, maxN: 40,
      layers: u => { const out = []; for (let n = 0; Math.pow(q, n - u) * Math.max(w, h) >= 2; n++) out.push({ cx: ow / 2, cy: oh / 2, ang: 0, s: Math.pow(q, n - u) }); return out; } };
  }
  if (name === "jumpscare") {
    // creeps in the distance, lunges at the screen, then shakes. plays once.
    const zt = o.zoomtime ?? 0.25, zs = o.zoomsize ?? 1, idle = 0.6, hold = 0.9, T = idle + zt + hold, ow = Math.ceil(w), oh = Math.ceil(h), big = 1.6 * zs;
    return { ow, oh, once: true, ms: T * 1000, maxN: 100,
      at: u => { const t = u * T; let s = 0.1 + 0.03 * Math.min(1, t / idle), amp = 0;
        if (t >= idle && t < idle + zt) { const z = (t - idle) / zt; s = 0.13 + (big - 0.13) * z * z * z; }
        else if (t >= idle + zt) { s = big; amp = Math.max(w, h) * 0.035 * zs; }
        return { cx: ow / 2 + amp * Math.sin(TAU * 31 * t), cy: oh / 2 + amp * Math.sin(TAU * 23 * t + 1), ang: amp ? 0.03 * Math.sin(TAU * 17 * t) : 0, s }; } };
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
  return { sw: src.w, sh: src.h, pal, idx, rgba: src.frames.map(f => f.rgba), starts, dur };
}
function drawAnim(prep, name, o, k = 1) {
  const { sw, sh, idx, rgba, starts, dur, pal } = prep;
  let plan = animPlan(name, o, sw * k, sh * k);
  // commands with a big stage (dvd, infinity...) used to make 1900px gifs: slow to draw and too big for Discord, so it re-drew them again and again.
  // the whole gif is kept to ~900px on its longest side, which is still sharp in Discord
  const over = Math.max(plan.ow, plan.oh) / STAGE_MAX;
  if (over > 1) { k /= over; plan = animPlan(name, o, sw * k, sh * k); }
  const ms = Math.max(250, plan.ms);
  // an animated source plays through while the effect repeats, so a gif keeps moving
  const reps = plan.once ? 1 : idx.length > 1 ? Math.max(1, Math.min(Math.round(dur / ms), Math.floor(3500 / ms))) : 1;
  const total = ms * reps, n = Math.max(6, Math.min(plan.maxN ?? 48, 60, Math.round(total / 50)));
  const delay = Math.max(2, Math.round(total / n / 10)), frames = [];
  for (let j = 0; j < n; j++) {
    const p = plan.at ? plan.at((j * reps / n) % 1) : {}, t = (j * total / n) % dur;
    let fi = 0;
    while (fi + 1 < starts.length && starts[fi + 1] <= t) fi++;
    frames.push(plan.layers ? drawLayers(rgba[fi], sw, sh, plan.ow, plan.oh, plan.layers((j * reps / n) % 1), k, pal, idx[fi])
      : drawSprite(rgba[fi], sw, sh, plan.ow, plan.oh, p.cx, p.cy, p.ang || 0, k * (p.sx ?? p.s ?? 1), k * (p.sy ?? p.s ?? 1), pal, idx[fi]));
  }
  return { plan, pal, frames, delay };
}
function encodeAnim(d, lite) {
  const frames = d.frames.filter((_, i) => !lite || i % 2 === 0);
  return writeGif(d.plan.ow, d.plan.oh, d.pal.table, frames, lite ? d.delay * 2 : d.delay, !d.plan.once);
}
const renderAnim = (prep, name, o, k = 1, lite = false) => encodeAnim(drawAnim(prep, name, o, k), lite);

// gets the first frame of anything (png, jpg, webp, video thumbnail) as one RGBA picture, same route /speechbox uses
let IMAGES = null; // Cloudflare's Images binding (see wrangler.jsonc). it can read webp, jpg, gif, png and hands back a png
async function stillPicture(file, max = ANIM_MAX) {
  const scale = Math.min(1, max / Math.max(file.width, file.height)), w = Math.max(1, Math.round(file.width * scale)), h = Math.max(1, Math.round(file.height * scale));
  const proxied = new URL(file.proxy_url);
  proxied.searchParams.set("format", "png");
  proxied.searchParams.set("width", w);
  proxied.searchParams.set("height", h);
  const png = async url => {
    const r = await grab(url);
    if (!r.ok || !String(r.headers.get("content-type")).startsWith("image/png")) throw new Error(`download ${r.status} ${String(r.headers.get("content-type")).slice(0, 20)} from ${new URL(url).hostname}`);
    return r.arrayBuffer();
  };
  const sources = [() => png(proxied.toString())];
  if (IMAGES && !String(file.content_type).startsWith("video/") && (file.size || 0) <= 25e6) sources.push(async () => {
    const r = await grab(file.url);
    if (!r.ok) throw new Error(`download ${r.status} from the original`);
    const out = await IMAGES.input(r.body).transform({ width: w, height: h, fit: "scale-down" }).output({ format: "image/png" });
    return out.response().arrayBuffer();
  });
  if (file.content_type === "image/png" && smallEnough(file)) sources.push(async () => { const r = await grab(file.url); if (!r.ok) throw new Error(`download ${r.status}`); return r.arrayBuffer(); });
  sources.push(() => png("https://images.weserv.nl/?" + new URLSearchParams(
    { url: String(file.content_type).startsWith("video/") ? proxied.toString() : file.url, output: "png", w: String(max), h: String(max), fit: "inside", we: "" })));
  const problems = [];
  for (const source of sources) {
    try {
      const pic = await readPng(await source());
      return { w: pic.w, h: pic.h, frames: [{ rgba: pic.rgba(), delay: 100 }] };
    } catch (e) { problems.push(String(e.message || e)); }
  }
  throw new Error(problems.join(" | "));
}
// every frame of a gif, shrunk to fit `max`. null if it could not be read (the caller then falls back to a still)
async function gifFrames(file, max) {
  // the resized copy first (smaller, keeps the animation). if it is still too heavy, ask for a smaller one,
  // and only then try the original (when that is small enough). a gif only turns into a still when all of that fails
  for (const size of [max, Math.round(max * 0.75), Math.round(max * 0.55)]) {
    const scale = Math.min(1, size / Math.max(file.width, file.height));
    const url = new URL(file.proxy_url);
    url.searchParams.set("width", Math.max(1, Math.round(file.width * scale)));
    url.searchParams.set("height", Math.max(1, Math.round(file.height * scale)));
    try {
      const r = await grab(url.toString());
      if (!r.ok) throw new Error(`download ${r.status}`);
      const buf = await r.arrayBuffer();
      if (buf.byteLength > 12e6) throw new Error("gif download too big");
      return readGif(buf, max);
    } catch (e) { console.log(e.stack); if (!/too big|too heavy/.test(String(e.message))) break; } // a smaller copy only helps when it was too big
  }
  if (smallEnough(file)) {
    try {
      const r = await grab(file.url);
      if (r.ok) { const buf = await r.arrayBuffer(); if (buf.byteLength <= 12e6) return readGif(buf, max); }
    } catch (e) { console.log(e.stack); }
  }
  return null;
}
async function loadAnimSource(file, env) {
  const type = String(file.content_type || "");
  if (!file.width || !(type.startsWith("image/") || type.startsWith("video/")))
    throw nope("I can only animate pictures, gifs and videos. Feed me one of those.");
  if (type === "image/gif") {
    const gif = await gifFrames(file, MOTION_MAX);
    if (gif) return gif;
  }
  // a video becomes a short gif through the mp4 service, so it really moves. if that can't be done it falls back to its thumbnail
  if (type.startsWith("video/")) {
    const motion = await videoFrames(file, env, MOTION_MAX);
    if (motion) return motion;
  }
  return stillPicture(file);
}

// a video as a short gif (first 5 seconds), made by the ffmpeg service in mp4-service/. null if it isn't set up or fails
let MP4_PROBLEM = ""; // why the video service last failed, so the error message can say so instead of hiding it
export const mp4Problem = () => MP4_PROBLEM;
async function videoFrames(file, env, max) {
  MP4_PROBLEM = "";
  if (!env?.MP4_URL) { MP4_PROBLEM = "MP4_URL is not set on the worker"; return null; }
  try {
    const r = await fetch(env.MP4_URL.replace(/\/$/, "") + "/gif", { method: "POST",
      headers: { "Content-Type": "application/json", ...(env.MP4_SECRET ? { Authorization: `Bearer ${env.MP4_SECRET}` } : {}) },
      body: JSON.stringify({ video: file.url, size: max }), signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`mp4 service ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const buf = await r.arrayBuffer();
    if (buf.byteLength > 12e6) throw new Error("converted gif too big");
    return readGif(buf, max);
  } catch (e) { console.log(e.stack); MP4_PROBLEM = `video service: ${String(e.message || e).replace(/\s+/g, " ").slice(0, 160)}`; return null; }
}
// frames for the speechbox: a gif keeps all its frames, a video becomes a short gif, and if that isn't possible
// a video falls back to its thumbnail (one frame)
export async function loadMotionSource(file, env, max = 256) {
  IMAGES = env?.IMAGES || null;
  const type = String(file.content_type || "");
  const found = type === "image/gif" ? await gifFrames(file, max) : type.startsWith("video/") ? await videoFrames(file, env, max) : null;
  if (found) return found;
  try { return await stillPicture(file, max); }
  catch (e) { throw new Error(`${e.message}${MP4_PROBLEM ? ` | ${MP4_PROBLEM}` : ""}`); }
}

// morph types: [how the first picture leaves, how the second arrives], each "sort", "fade" or "cut"
const MORPH_NAMES = { default: "Default", inout: "In and out", in: "In", out: "Out", fadeinout: "Fade in and out", fadein: "Fade in", fadeout: "Fade out", none: "None" };
const MORPH_TYPES = { default: null, inout: ["sort", "sort"], in: ["cut", "sort"], out: ["sort", "cut"], fadeinout: ["fade", "fade"], fadein: ["cut", "fade"], fadeout: ["fade", "cut"], none: ["cut", "cut"] };
// morph: every pixel of the first picture travels to a place in the second one. pixels are matched by brightness,
// they fly on curved paths at different moments (so they pile up in layers on the way) and turn into the second picture's colours as they land.
function drawMorph(a, b, o, k) {
  // the gif is exactly as big as the first picture and never changes size; the second is scaled to fit inside it
  const sc = Math.min(1, MORPH_MAX / Math.max(a.w, a.h)) * k, W = Math.max(1, Math.round(a.w * sc)), H = Math.max(1, Math.round(a.h * sc));
  const fitTo = (src, mode) => {
    const out = new Uint8Array(W * H * 4), f = src.frames[0];
    const s2 = mode === "fill" ? null : (mode === "cover" ? Math.max : Math.min)(W / src.w, H / src.h);
    const tw = Math.max(1, Math.round(s2 ? src.w * s2 : W)), th = Math.max(1, Math.round(s2 ? src.h * s2 : H));
    const px = tw === src.w && th === src.h ? f.rgba : shrink(f.rgba, src.w, src.h, tw, th), ox = Math.floor((W - tw) / 2), oy = Math.floor((H - th) / 2);
    for (let y = 0; y < th; y++) { const Y = y + oy; if (Y < 0 || Y >= H) continue;
      for (let x = 0; x < tw; x++) { const X = x + ox; if (X < 0 || X >= W) continue; const i = (y * tw + x) * 4; out.set(px.subarray(i, i + 4), (Y * W + X) * 4); } }
    return out;
  };
  const A = fitTo(a, "fill"), B = fitTo(b, o.fit || "contain");
  const sorted = img => {
    const lum = new Float32Array(W * H), ids = [];
    for (let i = 0; i < W * H; i++) if (img[i * 4 + 3] >= 128) { ids.push(i); lum[i] = img[i * 4] * 0.3 + img[i * 4 + 1] * 0.59 + img[i * 4 + 2] * 0.11; }
    return ids.sort((p, q) => lum[p] - lum[q] || p - q);
  };
  const sa = sorted(A), sb = sorted(B);
  if (!sa.length || !sb.length) throw nope("One of those pictures is completely see-through. I can't morph nothing.");
  const N = Math.max(sa.length, sb.length);
  const x0 = new Float32Array(N), y0 = new Float32Array(N), x1 = new Float32Array(N), y1 = new Float32Array(N);
  const c0 = new Uint8Array(N * 3), c1 = new Uint8Array(N * 3), delay = new Float32Array(N), bend = new Float32Array(N);
  const rnd = n => { let h = Math.imul(n + 1, 0x9e3779b1); h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
  for (let n = 0; n < N; n++) {
    const ia = sa[Math.floor(n * sa.length / N)], ib = sb[Math.floor(n * sb.length / N)];
    x0[n] = ia % W; y0[n] = Math.floor(ia / W); x1[n] = ib % W; y1[n] = Math.floor(ib / W);
    for (let c = 0; c < 3; c++) { c0[n * 3 + c] = A[ia * 4 + c]; c1[n * 3 + c] = B[ib * 4 + c]; }
    delay[n] = rnd(n) * 0.45; bend[n] = (rnd(n + 77777) - 0.5) * 0.7;
  }
  const M = Math.max(10, Math.min(100, Math.round((Math.min(10, o.duration ?? 1.5) * 1000) / 40))), still = 8, frames = [];
  const smooth = t => t * t * (3 - 2 * t);
  const kind = MORPH_TYPES[o.type] ? o.type : "default";
  if (kind === "default") {
  for (let f = 0; f < still * 2 + M; f++) {
    const g = f < still ? 0 : f >= still + M ? 1 : (f - still + 1) / M, rgba = new Uint8Array(W * H * 4);
    // the second picture waits underneath: it speckles in at first, then brightens as the pixels arrive
    if (g > 0) { const vis = Math.min(1, g * 4), lit = 0.3 + 0.7 * smooth(g);
      for (const i of sb) if (rnd(i + 31337) < vis) { for (let c = 0; c < 3; c++) rgba[i * 4 + c] = B[i * 4 + c] * lit; rgba[i * 4 + 3] = 255; } }
    for (let n = 0; n < N; n++) {
      const t = Math.min(1, Math.max(0, (g - delay[n]) / 0.55)), e = smooth(t);
      const dx = x1[n] - x0[n], dy = y1[n] - y0[n], arc = Math.sin(Math.PI * e) * bend[n];
      const x = Math.round(x0[n] + dx * e - dy * arc), y = Math.round(y0[n] + dy * e + dx * arc);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const cb = Math.min(1, Math.max(0, (e - 0.55) / 0.45)), o4 = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) rgba[o4 + c] = c0[n * 3 + c] + (c1[n * 3 + c] - c0[n * 3 + c]) * cb;
      rgba[o4 + 3] = 255;
    }
    frames.push({ rgba, delay: 40 });
  }
  } else {
    // staged types: the first picture leaves ("out"), then the second arrives ("in"). each half is a pixel sort, a fade, or just a cut.
    // the sorted state is every pixel of the picture lined up by brightness (dark at the top, bright at the bottom) across the whole canvas.
    const [outM, inM] = MORPH_TYPES[kind];
    const xs = new Float32Array(N), ys = new Float32Array(N), nz = new Float32Array(N);
    for (let n = 0; n < N; n++) { const cell = Math.min(W * H - 1, Math.floor(n * W * H / N)); xs[n] = cell % W; ys[n] = Math.floor(cell / W); nz[n] = rnd(n + 31337); }
    const both = outM !== "cut" && inM !== "cut";
    const Mo = outM === "cut" ? 0 : both ? Math.max(5, Math.round(M / 2)) : M, Mi = inM === "cut" ? 0 : both ? Math.max(5, Math.round(M / 2)) : M;
    // where pixel n is when it travels from (ax, ay) to (bx, by), e is how far along (0 to 1) and g the phase it is in
    const spot = (n, ax, ay, bx, by, g) => {
      const e = smooth(Math.min(1, Math.max(0, (g - delay[n]) / 0.55))), dx = bx - ax, dy = by - ay, arc = Math.sin(Math.PI * e) * bend[n];
      return [Math.round(ax + dx * e - dy * arc), Math.round(ay + dy * e + dx * arc)];
    };
    const frame = parts => {
      const rgba = new Uint8Array(W * H * 4);
      for (const [n, x, y, col, mix] of parts) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const o4 = (y * W + x) * 4;
        for (let c = 0; c < 3; c++) rgba[o4 + c] = mix === undefined ? col[n * 3 + c] : c0[n * 3 + c] + (c1[n * 3 + c] - c0[n * 3 + c]) * mix;
        rgba[o4 + 3] = 255;
      }
      return rgba;
    };
    const rest = (n, which) => which === "A" ? [x0[n], y0[n]] : which === "B" ? [x1[n], y1[n]] : [xs[n], ys[n]]; // A, B or the sorted layout
    const all = (which, col, keep) => { const out = []; for (let n = 0; n < N; n++) if (!keep || keep(n)) { const [x, y] = rest(n, which); out.push([n, x, y, col]); } return out; };
    const push = parts => frames.push({ rgba: frame(parts), delay: 40 });
    for (let f = 0; f < still; f++) push(all("A", c0));
    // what is still on screen once the first picture has left
    const left = outM === "cut" ? () => all("A", c0) : outM === "sort" ? () => all("S", c0) : () => [];
    for (let f = 0; f < Mo; f++) {
      const g = (f + 1) / Mo;
      if (outM === "sort") push(Array.from({ length: N }, (_, n) => [n, ...spot(n, x0[n], y0[n], xs[n], ys[n], g), c0]));
      else push(all("A", c0, n => nz[n] >= g)); // fade: pixels vanish one by one
    }
    if (both && outM === "sort") for (let f = 1; f <= 6; f++) push(all("S", c0).map(p => [p[0], p[1], p[2], null, f / 6])); // the sorted pixels change colour into the second picture's
    for (let f = 0; f < Mi; f++) {
      const g = (f + 1) / Mi;
      if (inM === "sort") push(Array.from({ length: N }, (_, n) => [n, ...spot(n, xs[n], ys[n], x1[n], y1[n], g), c1]));
      else push([...left().filter(p => nz[p[0]] >= g), ...all("B", c1, n => nz[n] < g)]); // fade: the second picture dissolves in over what is left
    }
    const last = all("B", c1);
    for (let f = 0; f < still; f++) push(last);
  }
  return { W, H, frames };
}
// encoding is the cheap part, so "too big" is answered by encoding again with every other frame, not by drawing everything again
function encodeMorph(d, lite) {
  d.prep ||= prepareAnim({ w: d.W, h: d.H, frames: d.frames });
  const idx = d.prep.idx.filter((_, i) => !lite || i % 2 === 0);
  return writeGif(d.W, d.H, d.prep.pal.table, idx.map(data => ({ x: 0, y: 0, w: d.W, h: d.H, data })), lite ? 8 : 4);
}
const renderMorph = (a, b, o, k, lite = false) => encodeMorph(drawMorph(a, b, o, k), lite);

export { readGif, prepareAnim, renderAnim, renderMorph, makePalette, writeGif };

const att = (name, description) => ({ type: 11, name, description, required: true });
const speedOpt = { type: 4, name: "speed", description: "How fast it goes, 1 to 10 (default 5)", min_value: 1, max_value: 10 };
const px = (name, description, min = 8, max = 2000) => ({ type: 4, name, description, min_value: min, max_value: max });
const secs = (name, description, min = 0.5) => ({ type: 10, name, description, min_value: min, max_value: 10 });
const squishOpt = { type: 4, name: "squish", description: "How squishy it gets, 1 to 10 (default 5)", min_value: 1, max_value: 10 };
const infinityOptions = [att("attachment", "The picture, gif or video to fly about"), px("width", "How wide the infinity path is, in pixels"), px("height", "How tall the infinity path is, in pixels"),
  px("owidth", "Width of the finished gif, in pixels", 32, 1000), px("oheight", "Height of the finished gif, in pixels", 32, 1000), secs("duration", "Seconds for one full lap, max 10 (default 4)")];
const blobOptions = [att("attachment", "The picture, gif or video to squish"), secs("duration", "Seconds for one wobble, max 10 (default 1.5)"), squishOpt,
  px("owidth", "Width of the finished gif, in pixels", 32, 1000), px("oheight", "Height of the finished gif, in pixels", 32, 1000)];
const morphOptions = [att("attachment", "The picture to start from (sets the size of the gif)"), att("attachment2", "The picture to turn into (scaled to fit)"),
  { type: 3, name: "type", description: "How the change happens (default: pixels fly across)", choices: [{ name: "Default", value: "default" }, { name: "In and out (both pictures get sorted)", value: "inout" }, { name: "In", value: "in" }, { name: "Out", value: "out" },
    { name: "Fade in and out", value: "fadeinout" }, { name: "Fade in", value: "fadein" }, { name: "Fade out", value: "fadeout" }, { name: "None", value: "none" }] },
    { type: 3, name: "fit", description: "How the second picture fits the first (default: fit inside)", choices: [{ name: "Fit inside", value: "contain" }, { name: "Stretch to fill", value: "fill" }, { name: "Fill and crop", value: "cover" }] },
  secs("duration", "Seconds the pixels take to move, max 10 (default 1.5)", 0.4)];
const animCmd = (name, description, options) => ({ name, description, ...where, options });
export const ANIM_COMMANDS = [
  animCmd("dvd", "Makes a media of yours bounce around the screen like the DVD logo, nostalgic.", [att("attachment", "The picture, gif or video to bounce around"), speedOpt,
    { type: 4, name: "spin", description: "Full turns it makes per lap (negative spins the other way, default 0)", min_value: -10, max_value: 10 },
    { type: 4, name: "size", description: "How big it is, as a % of its size (default 100)", min_value: 10, max_value: 300 }]),
  animCmd("infinity", "Makes a media of yours fly in an infinity symbol like a boss battle, epic.", infinityOptions),
  animCmd("boss", "Makes a media of yours fly in an infinity symbol like a boss battle, epic.", infinityOptions),
  animCmd("fly", "Makes a media of yours fly in an infinity symbol like a boss battle, epic.", infinityOptions),
  animCmd("jumpscare", "Makes a media of yours jumpscare you. Five nights.", [att("attachment", "The picture, gif or video that jumps out at you"),
    secs("zoomtime", "Seconds the lunge takes (default 0.25)", 0.05), { type: 10, name: "zoomsize", description: "How big it gets, as a multiplier (default 1)", min_value: 0.5, max_value: 4 },
    { type: 11, name: "sound", description: "A sound to send along with it (optional)" }]),
  animCmd("loophole", "Makes a media of yours zoom in forever, dizzying.", [att("attachment", "The picture, gif or video to fall into"), speedOpt]),
  animCmd("morph", "Rearranges the pixels of the first media into the second, unsettling.", morphOptions),
  animCmd("transform", "Rearranges the pixels of the first media into the second, unsettling.", morphOptions),
  animCmd("circle", "Makes a media of yours move around in a circle, simple.", [att("attachment", "The picture, gif or video to send around"),
    px("width", "How wide the circle is, in pixels"), px("height", "How tall the circle is, in pixels"), speedOpt]),
  animCmd("blob", "Makes a media of yours squishy like a blob, gross.", blobOptions),
  animCmd("slime", "Makes a media of yours squishy like a blob, gross.", blobOptions),
  animCmd("squishy2", "Makes a media of yours squishy like a blob, gross.", blobOptions),
];

// all the animation commands live under one command, /anim bounce, /anim spin, /anim morph ... (change the name here to rename it)
const ALIAS = { boss: "infinity", fly: "infinity", transform: "morph", slime: "blob", squishy2: "blob" };
export const ANIM_GROUP = "anim";
export const groupAnims = list => {
  const subs = list.filter(c => ANIMS.has(c.name)).map(c => ({ type: 1, name: c.name, description: c.description, options: c.options }));
  return [{ name: ANIM_GROUP, description: "Turn a picture, gif or video into an animation: bounce, spin, morph and more.", ...where, options: subs }, ...list.filter(c => !ANIMS.has(c.name))];
};
// a /anim interaction looks like { name: "anim", options: [{ name: "bounce", options: [...] }] }. this flattens it so the rest of the code sees { name: "bounce", options: [...] }
export const flattenAnim = i => {
  const sub = i.data.options?.[0];
  return { ...i, data: { ...i.data, name: sub.name, options: sub.options || [] } };
};
export const ANIMS = new Set(["bounce", "slide", "spin", "shake", "pulse", ...ANIM_COMMANDS.map(c => c.name)]);
// jumpscare as a real mp4 (with sound): ffmpeg lives in mp4-service/, the worker only asks it. returns null if it isn't set up or fails
async function jumpscareMp4(env, file, options, sound) {
  if (!env?.MP4_URL) return null;
  try {
    const url = new URL(file.proxy_url);
    url.searchParams.set("format", "png");
    const r = await fetch(env.MP4_URL.replace(/\/$/, "") + "/jumpscare", { method: "POST",
      headers: { "Content-Type": "application/json", ...(env.MP4_SECRET ? { Authorization: `Bearer ${env.MP4_SECRET}` } : {}) },
      body: JSON.stringify({ image: url.toString(), sound: sound?.url, zoomtime: options.zoomtime, zoomsize: options.zoomsize }),
      signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`mp4 service ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const blob = await r.blob();
    return blob.size <= ANIM_LIMIT ? new Blob([blob], { type: "video/mp4" }) : null;
  } catch (e) { console.log(e.stack); return null; }
}
export async function sendAnimation(i, env) {
  IMAGES = env?.IMAGES || null;
  const hook = `https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`;
  try {
    await Promise.race([(async () => {
    const name = ALIAS[i.data.name] || i.data.name, options = Object.fromEntries((i.data.options || []).map(o => [o.name, o.value]));
    const files = i.data.resolved.attachments;
    let gif;
    if (name === "jumpscare") {
      const snd = options.sound ? files[options.sound] : null;
      if (snd && !/^(audio|video)\//.test(String(snd.content_type))) throw nope("That sound isn't a sound. Give me an audio file.");
      const mp4 = await jumpscareMp4(env, files[options.attachment], options, snd);
      if (mp4) {
        const sent = await fetch(hook, { method: "PATCH", body: withFiles({}, [[mp4, "jumpscare.mp4"]]) });
        if (!sent.ok) throw new Error(`upload ${sent.status}`);
        return;
      }
    }
    // too big for Discord? first drop every other frame (the picture stays sharp), and only after that shrink it a little.
    // it never goes below 72% of its size, so it doesn't turn blurry
    // too big for Discord? first encode it again with every other frame (no redrawing, so it's quick and just as sharp),
    // and only then draw it a little smaller. never below 72%, so it doesn't turn blurry
    const fit = (draw, encode) => {
      let d = draw(1);
      for (const lite of [false, true]) { gif = encode(d, lite); if (gif.size <= ANIM_LIMIT) return; }
      for (const k of [0.85, 0.72]) { d = draw(k); gif = encode(d, true); if (gif.size <= ANIM_LIMIT) return; }
    };
    if (name === "morph") {
      const [a, b] = await Promise.all([loadAnimSource(files[options.attachment], env), loadAnimSource(files[options.attachment2], env)]);
      fit(k => drawMorph(a, b, options, k), encodeMorph);
    } else {
      const prep = prepareAnim(await loadAnimSource(files[options.attachment], env));
      fit(k => drawAnim(prep, name, options, k), encodeAnim);
    }
    if (gif.size > ANIM_LIMIT) throw nope("That came out too big for Discord, even squished. Try something smaller.");
    const uploads = [[gif, `${name}.gif`]];
    // a gif can't carry sound, so a sound for the jumpscare goes along as its own file
    const sound = name === "jumpscare" && options.sound ? files[options.sound] : null;
    if (sound) {
      if (!/^(audio|video)\//.test(String(sound.content_type))) throw nope("That sound isn't a sound. Give me an audio file.");
      const r = sound.size <= 6e6 ? await fetch(sound.url) : null;
      if (!r?.ok) throw nope("That sound is too big to carry along. Try one under 6 MB.");
      uploads.push([await r.blob(), sound.filename]);
    }
    const lines = [name === "morph" ? `-# type: ${MORPH_NAMES[MORPH_TYPES[options.type] ? options.type : "default"]}` : "",
      MP4_PROBLEM && String(files[options.attachment]?.content_type).startsWith("video/") ? `-# the video turned into a still picture: ${MP4_PROBLEM}` : ""].filter(Boolean), note = lines.join("\n") || undefined;
    const sent = await fetch(hook, { method: "PATCH", body: withFiles(note ? { content: note } : {}, uploads) });
    if (!sent.ok) throw new Error(`upload ${sent.status}`);
    })(), new Promise((_, no) => setTimeout(() => no(nope("That took too long. Try a smaller picture.")), 26000))]);
  } catch (e) {
    console.log(e.stack);
    await fetch(hook, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: e.asked ? e.message : oops(LINE_MUTE, 8) + `\n-# ${String(e.message || e).replace(/\s+/g, " ").slice(0, 250)}${MP4_PROBLEM ? ` | ${MP4_PROBLEM}` : ""}` }) });
  }
}
