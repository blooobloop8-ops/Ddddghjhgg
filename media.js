import { LINE_MUTE, MEDIA, oops, withFiles } from "./shared.js";
// ---- broadcast images ----
const W = 480, H = 360, CLEAR = 1;
let ICON, FONT, ADV, FADE, OVER, BIG, SMALL, SPEECH, COMIC40, CADV40;
export async function loadAssets(env) {
  if (ICON) return;
  const r = await fetch(env.ASSETS_URL);
  if (!r.ok) throw new Error(`assets ${r.status}`);
  ({ ICON, FONT, ADV, FADE, OVER, BIG, SMALL, SPEECH, COMIC40, CADV40 } = await r.json());
  if (!SPEECH) { ICON = undefined; throw new Error("assets.json is out of date"); }
}
const CRC = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

export async function pipe(data, stream) {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());
}
export function chunk(type, data) {
  const out = new Uint8Array(data.length + 12), view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let c = 0xffffffff;
  for (let i = 4; i < data.length + 8; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
  view.setUint32(data.length + 8, (c ^ 0xffffffff) >>> 0);
  return out;
}
async function png(px) {
  const row = W / 2 + 1, raw = new Uint8Array(row * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x += 2)
      raw[y * row + 1 + x / 2] = (px[y * W + x] << 4) | px[y * W + x + 1];
  const head = new Uint8Array([0, 0, W >> 8, W & 255, 0, 0, H >> 8, H & 255, 4, 0, 0, 0, 0]);
  return new Blob([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head),
    chunk("IDAT", await pipe(raw, new CompressionStream("deflate"))), chunk("IEND", new Uint8Array(0))
  ], { type: "image/png" });
}
export const unpack = s => pipe(Uint8Array.from(atob(s), c => c.charCodeAt(0)), new DecompressionStream("deflate"));
function drawIcon(px, icon) {
  for (let y = 0; y < 174; y++)
    for (let x = 0; x < 174; x++) {
      const v = icon[y * 174 + x];
      if (v !== 255) px[(y + 93) * W + x + 153] = v === CLEAR ? 0 : v;
    }
}
function drawText(px, message, font) {
  const code = c => { const n = c.charCodeAt(0) - 32; return n >= 0 && n < ADV.length ? n : 31; };
  const width = s => [...s].reduce((n, c) => n + ADV[code(c)], 0);
  const lines = [""];
  for (const word of message.split(/\s+/).filter(Boolean)) {
    const last = lines.length - 1, joined = lines[last] ? lines[last] + " " + word : word;
    if (width(joined) <= 450) { lines[last] = joined; continue; }
    if (lines[last]) lines.push("");
    for (const c of word) {
      if (width(lines[lines.length - 1] + c) > 450) lines.push("");
      lines[lines.length - 1] += c;
    }
  }
  const shown = lines.slice(0, 3);
  shown.forEach((line, n) => {
    let x = (W - width(line)) >> 1;
    const top = 354 - (shown.length - n) * 32;
    for (const c of line) {
      const start = code(c) * 30 * 34;
      for (let y = 0; y < 34; y++)
        for (let dx = 0; dx < 30; dx++) {
          const a = font[start + y * 30 + dx], X = x + dx - 1, Y = top + y;
          if (a && X >= 0 && X < W && Y < H) {
            const p = Y * W + X;
            px[p] = Math.round(px[p] + (15 - px[p]) * a / 15);
          }
        }
      x += ADV[code(c)];
    }
  });
}
export async function broadcast(message) {
  const [icon, font] = await Promise.all([unpack(ICON), unpack(FONT)]);
  const noise = new Uint8Array(W * H), dim = new Uint8Array(W * H);
  for (let i = 0, seed = Date.now() | 1; i < noise.length; i++) {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    noise[i] = (seed >>> 8) & 15;
    dim[i] = noise[i] >> 2;
  }
  drawIcon(dim, icon);
  drawText(dim, message, font);
  return png(dim);
}

// ---- quote images ----
export const clean = s => {
  const lines = (s || "").split("\n");
  const stop = lines.findIndex(l => l.trimStart().startsWith(">>>"));
  return (stop < 0 ? lines : lines.slice(0, stop))
    .filter(l => !l.trimStart().startsWith(">")).join("\n").trim();
};

// reads the 8-bit, non-interlaced PNGs that Discord serves for avatars
export async function readPng(buffer) {
  const b = new Uint8Array(buffer), view = new DataView(buffer), parts = [];
  let w, h, type, palette, trans;
  for (let p = 8; p < b.length;) {
    const len = view.getUint32(p), name = String.fromCharCode(...b.subarray(p + 4, p + 8));
    const data = b.subarray(p + 8, p + 8 + len);
    if (name === "IHDR") {
      w = view.getUint32(p + 8); h = view.getUint32(p + 12); type = data[9];
      if (w * h > 4e6) throw new Error("PNG too big to read here"); // the caller moves on to a shrunk copy
      if (data[8] !== 8 || data[12]) throw new Error("unsupported PNG");
    }
    if (name === "PLTE") palette = data;
    if (name === "tRNS") trans = data;
    if (name === "IDAT") parts.push(data);
    p += len + 12;
  }
  const n = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], row = w * n;
  const raw = await pipe(new Blob(parts), new DecompressionStream("deflate"));
  const px = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const i = y * row + x;
      const a = x >= n ? px[i - n] : 0, u = y ? px[i - row] : 0, c = x >= n && y ? px[i - row - n] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = u;
      else if (filter === 3) add = (a + u) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(u - c), pb = Math.abs(a - c), pc = Math.abs(a + u - 2 * c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? u : c;
      }
      px[i] = raw[y * (row + 1) + 1 + x] + add;
    }
  }
  return { w, h, get(x, y) {
    const i = y * row + x * n;
    if (type === 6) return [px[i], px[i + 1], px[i + 2], px[i + 3]];
    if (type === 2) return [px[i], px[i + 1], px[i + 2], 255];
    if (type === 3) return [palette[px[i] * 3], palette[px[i] * 3 + 1], palette[px[i] * 3 + 2], trans?.[px[i]] ?? 255];
    return [px[i], px[i], px[i], type === 4 ? px[i + 1] : 255];
  } };
}

async function quoteImage(avatar, message, name) {
  const [over, big, small] = await Promise.all([unpack(OVER), unpack(BIG), unpack(SMALL)]);
  const TEXTURE = 0.32; // overlay strength behind the quote
  const H = 480; // square picture
  const rgb = new Uint8Array(W * H * 3);
  // the gradient pattern, flipped so it sits at the top and fades downwards
  for (let y = 0; y < 180; y++)
    for (let x = 0; x < W; x++) {
      const c = over[(179 - y) * W + x] * 17 * TEXTURE;
      rgb.fill(c, (y * W + x) * 3, (y * W + x) * 3 + 3);
    }
  if (avatar) {
    // circle in the middle with a circular gradient
    const cx = 243, cy = 283, r = 214;
    for (let y = cy - r; y < H; y++)
      for (let x = cx - r; x < cx + r; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d >= r) continue;
        const [R, G, B, A] = avatar.get(
          Math.floor((x - cx + r) * avatar.w / (2 * r)), Math.floor((y - cy + r) * avatar.h / (2 * r)));
        const t = Math.min(1, (r - d) / (r * 0.75));
        const m = t * t * (3 - 2 * t) * A / 255;
        const i = (y * W + x) * 3;
        rgb[i] = R * m + rgb[i] * (1 - m);
        rgb[i + 1] = G * m + rgb[i + 1] * (1 - m);
        rgb[i + 2] = B * m + rgb[i + 2] * (1 - m);
      }
  }
  // centred text, enlarged by a third with smooth sampling
  const write = (line, top, font, gw, gh, adv, shade, slant = 0) => {
    const k = 4 / 3, left = (W - line.length * adv * k) / 2;
    [...line].forEach((ch, index) => {
      let n = ch.charCodeAt(0) - 32;
      if (n < 0 || n > 94) n = 31;
      const at = (x, y) => x < 0 || y < 0 || x >= gw || y >= gh ? 0 : font[(n * gh + y) * gw + x] / 15;
      const x0 = Math.round(left + index * adv * k);
      for (let y = 0; y < gh * k; y++)
        for (let dx = 0; dx < gw * k; dx++) {
          const u = dx / k, v = y / k, iu = u | 0, iv = v | 0, fu = u - iu, fv = v - iv;
          const a = (at(iu, iv) * (1 - fu) + at(iu + 1, iv) * fu) * (1 - fv) +
            (at(iu, iv + 1) * (1 - fu) + at(iu + 1, iv + 1) * fu) * fv;
          const X = x0 + dx + Math.round((gh * k - y) * slant), Y = top + y;
          if (!a || X < 0 || X >= W || Y < 0 || Y >= H) continue;
          const i = (Y * W + X) * 3;
          for (let c = 0; c < 3; c++) rgb[i + c] += (shade - rgb[i + c]) * a;
        }
    });
  };
  const max = 23, lines = [""];
  for (let word of `"${message}"`.split(/\s+/).filter(Boolean)) {
    const last = lines.length - 1, joined = lines[last] ? lines[last] + " " + word : word;
    if (joined.length <= max) { lines[last] = joined; continue; }
    if (lines[last]) lines.push("");
    while (word.length > max) { lines[lines.length - 1] = word.slice(0, max); word = word.slice(max); lines.push(""); }
    lines[lines.length - 1] = word;
  }
  if (lines.length > 6) { lines.length = 6; lines[5] = lines[5].slice(0, max - 4) + '..."'; }
  lines.forEach((l, n) => write(l, 24 + n * 38, big, 15, 29, 14, 255, 0.2));
  write("@" + name, 24 + lines.length * 38 + 6, small, 9, 17, 8, 225);

  const row = W * 3 + 1, raw = new Uint8Array(row * H);
  for (let y = 0; y < H; y++) raw.set(rgb.subarray(y * W * 3, (y + 1) * W * 3), y * row + 1);
  const head = new Uint8Array([0, 0, W >> 8, W & 255, 0, 0, H >> 8, H & 255, 8, 2, 0, 0, 0]);
  return new Blob([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head),
    chunk("IDAT", await pipe(raw, new CompressionStream("deflate"))), chunk("IEND", new Uint8Array(0))
  ], { type: "image/png" });
}

export async function sendQuote(i, env) {
  const hook = `https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`;
  try {
    const m = i.data.resolved.messages[i.data.target_id];
    let message = clean(m.content).replace(/<a?(:\w+:)\d+>/g, "$1");
    for (const u of m.mentions || []) message = message.replace(new RegExp(`<@!?${u.id}>`, "g"), "@" + u.username);
    if (!message) message = "(attachment)";
    let avatar = null;
    if (m.author.avatar) {
      const r = await fetch(`https://cdn.discordapp.com/avatars/${m.author.id}/${m.author.avatar}.png?size=256`);
      if (r.ok) avatar = await readPng(await r.arrayBuffer());
    }
    await loadAssets(env);
    const image = await quoteImage(avatar, message, m.author.username);
    const sent = await fetch(hook, { method: "PATCH", body: withFiles({}, [[image, "quote.png"]]) });
    if (!sent.ok) throw new Error(`upload ${sent.status}`);
  } catch (e) {
    console.log(e.stack);
    await fetch(hook, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: oops(LINE_MUTE, 4) }) });
  }
}

// ---- speechbox ----
async function speechImage(message, picture) {
  const [base, font] = await Promise.all([unpack(SPEECH), unpack(COMIC40)]);
  const w = 616, h = 423, row = w * 3 + 1, raw = new Uint8Array(row * h);
  const paint = (x, y, r, g, b, a) => {
    const o = y * row + 1 + x * 3;
    raw[o] += (r - raw[o]) * a; raw[o + 1] += (g - raw[o + 1]) * a; raw[o + 2] += (b - raw[o + 2]) * a;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) raw.fill(base[y * w + x] * 17, y * row + 1 + x * 3, y * row + 4 + x * 3);

  const code = c => { const n = c.charCodeAt(0) - 32; return n >= 0 && n < 95 ? n : 31; };
  // safe area inside the bubble
  const CX = 466, CY = 180, BW = 216, BH = 248;
  const wrap = size => {
    const k = size / 40, width = t => [...t].reduce((n, c) => n + CADV40[code(c)], 0) * k;
    const lines = [""];
    let split = false;
    for (const word of message.split(/\s+/).filter(Boolean)) {
      const last = lines.length - 1, joined = lines[last] ? lines[last] + " " + word : word;
      if (width(joined) <= BW) { lines[last] = joined; continue; }
      if (lines[last]) lines.push("");
      for (const c of word) {
        if (width(lines[lines.length - 1] + c) > BW) { lines.push(""); split = true; }
        lines[lines.length - 1] += c;
      }
    }
    return { size, k, width, split, lines, step: Math.round(size * 1.18) };
  };
  // use the biggest text that fits without cutting words in half
  const room = picture ? 100 : BH;
  let text = null;
  if (message.trim()) {
    for (let size = 40; size >= 18; size -= 2) {
      text = wrap(size);
      if (!text.split && text.lines.length * text.step <= room) break;
    }
    text.lines.length = Math.min(text.lines.length, Math.floor(room / text.step));
  }
  const textHeight = text ? text.lines.length * text.step : 0;

  let pw = 0, ph = 0, scale = 1;
  if (picture) {
    scale = Math.min(190 / picture.w, (BH - textHeight - 8) / picture.h);
    pw = Math.floor(picture.w * scale); ph = Math.floor(picture.h * scale);
  }
  // centre the text and picture together
  const top = CY - ((textHeight + (picture ? ph + (text ? 8 : 0) : 0)) >> 1);

  if (text) text.lines.forEach((line, n) => {
    const { k, size } = text;
    let x = CX - text.width(line) / 2;
    for (const c of line) {
      const at = (u, v) => u < 0 || v < 0 || u >= 48 || v >= 60 ? 0 : font[(code(c) * 60 + v) * 48 + u] / 15;
      const x0 = Math.round(x - 2 * k), y0 = top + n * text.step;
      for (let y = 0; y < 60 * k; y++)
        for (let dx = 0; dx < 48 * k; dx++) {
          // average four samples so shrunken letters stay smooth
          let a = 0;
          for (const ox of [0.25, 0.75]) for (const oy of [0.25, 0.75]) a += at((dx + ox) / k | 0, (y + oy) / k | 0);
          if (a) paint(x0 + dx, y0 + y, 0, 0, 0, a / 4);
        }
      x += CADV40[code(c)] * k;
    }
  });

  if (picture) {
    const left = CX - (pw >> 1), from = top + textHeight + (text ? 8 : 0);
    for (let y = 0; y < ph; y++)
      for (let x = 0; x < pw; x++) {
        const [r, g, b, a] = picture.get(Math.floor(x / scale), Math.floor(y / scale));
        paint(left + x, from + y, r, g, b, a / 255);
      }
  }
  const head = new Uint8Array([0, 0, w >> 8, w & 255, 0, 0, h >> 8, h & 255, 8, 2, 0, 0, 0]);
  return new Blob([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head),
    chunk("IDAT", await pipe(raw, new CompressionStream("deflate"))), chunk("IEND", new Uint8Array(0))
  ], { type: "image/png" });
}

export async function sendSpeech(i, env) {
  const hook = `https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`;
  try {
    const options = Object.fromEntries((i.data.options || []).map(o => [o.name, o.value]));
    let picture = null;
    if (options.attachment) {
      const file = i.data.resolved.attachments[options.attachment];
      if (!file.width) throw new Error("not a picture");
      // Discord's media proxy converts JPG, WEBP and GIF to a small PNG
      const scale = Math.min(1, 256 / Math.max(file.width, file.height));
      const url = new URL(file.proxy_url);
      url.searchParams.set("format", "png");
      url.searchParams.set("width", Math.max(1, Math.round(file.width * scale)));
      url.searchParams.set("height", Math.max(1, Math.round(file.height * scale)));
      // try the converted copy first, then the original file if it is already a PNG
      const sources = [url.toString()];
      if (file.content_type === "image/png" && file.width * file.height <= 2.5e6 && file.size <= 6e6) sources.push(file.url); // the untouched original only if small
      // backup converter: images.weserv.nl, a free service run by someone else
      sources.push("https://images.weserv.nl/?" + new URLSearchParams(
        // videos: convert Discord's thumbnail of the video, since weserv cannot open video files
        { url: String(file.content_type).startsWith("video/") ? url.toString() : file.url, output: "png", w: "256", h: "256", fit: "inside", we: "" }));
      let problem;
      for (const source of sources) {
        try {
          const r = await fetch(source, { headers: { "User-Agent": "DiscordBot (https://discord.com, 1.0)" }, signal: AbortSignal.timeout(15000) });
          const type = r.headers.get("content-type");
          if (!r.ok || !String(type).startsWith("image/png")) throw new Error(`download ${r.status} from ${new URL(source).hostname} (${file.content_type})`);
          picture = await readPng(await r.arrayBuffer());
          break;
        } catch (e) { problem = e; }
      }
      if (!picture) throw problem;
    }
    await loadAssets(env);
    const image = await speechImage(options.text || "", picture);
    const sent = await fetch(hook, { method: "PATCH", body: withFiles({}, [[image, "speechbox.png"]]) });
    if (!sent.ok) throw new Error(`upload ${sent.status}`);
  } catch (e) {
    console.log(e.stack);
    await fetch(hook, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: oops(LINE_MUTE, 5) }) });
  }
}

export async function sendFact(i, env) {
  const hook = `https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`;
  let data;
  try {
    const r = await fetch(new URL("facts.json", env.ASSETS_URL).toString());
    if (!r.ok) throw new Error(`facts.json ${r.status}`);
    const entry = (await r.json())[i.data.options[0].value];
    data = { embeds: [{
      title: entry.title, color: 16777215,
      description: entry.facts[Math.floor(Math.random() * entry.facts.length)],
      image: { url: new URL(entry.image, env.ASSETS_URL).toString() }
    }] };
  } catch (e) {
    console.log(e.stack);
    data = { content: oops(LINE_MUTE, 6) };
  }
  await fetch(hook, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
}

export async function sendMedia(i) {
  const url = MEDIA[Math.floor(Math.random() * MEDIA.length)];
  const hook = `https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error();
    const blob = await r.blob();
    const ext = blob.type.split("/")[1];
    if (!ext || blob.size > 9e6) throw new Error();
    const sent = await fetch(hook, { method: "PATCH", body: withFiles({}, [[blob, `glaggle.${ext}`]]) });
    if (!sent.ok) throw new Error();
  } catch {
    await fetch(hook, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: url }) });
  }
}
