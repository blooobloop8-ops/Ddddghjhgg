// ---- CSS theme maker: templates, the popup, importing, converting, previews ----
const textOn = labelOn;
const paint = c => `rgb(${rgbOf(c).join(", ")})`;
const WIKI_BOX = { rows: "", text: "", radius: "0", font: "" };
const TEMPLATES = {
  enphosic: {
    title: "Enphosic",
    logo: "https://static.wikia.nocookie.net/glagglepedia/images/a/aa/Site-logophoso.webp/revision/latest/scale-to-width-down/601?cb=20241130215150",
    wallpaper: "https://static.wikia.nocookie.net/glagglepedia/images/0/08/Enphosianpyrbgla.png/revision/latest?cb=20231113062003",
    dark: { accent: "#808000", background: "#000000", page: "#1E1E1E", secondary: "#505050", text: "#FFFFFF", nav: "#1E1E1E", nav_text: "#FFFFFF" },
    light: { accent: "#808000", background: "#4B4B4B", page: "#555555", secondary: "#9C9C9C", text: "#FFFFFF", nav: "#808080", nav_text: "#FFFFFF" },
    font: "", google_font: "", header: "",
    box: { background: "#000000", rows: "#1F1F1F", headers: "#000000", header_text: "#FFFFFF", text: "#FFFFFF", border: "#FFFFFF", radius: "0", font: '"Kode Mono", monospace' }
  },
  frowntown: {
    title: "Frowntown",
    logo: "https://static.wikia.nocookie.net/glagglepedia/images/3/3c/Sosadlogo.png/revision/latest?cb=20261213133941",
    wallpaper: "https://static.wikia.nocookie.net/glagglepedia/images/2/2c/Bluesadballs.png/revision/latest?cb=20261213133436",
    dark: { accent: "#0C168E", background: "#000000", page: "#0C168E", secondary: "#6C91C4", text: "#FFFFFF", links: "#A9C8FF", nav: "#0C168E", nav_text: "#FFFFFF" },
    font: "monospace", google_font: "", header: "#A9C8FF",
    box: { background: "#0C168E", rows: "#6C91C4", headers: "#0C168E", header_text: "#FFFFFF", text: "#FFFFFF", border: "#0C168E", radius: "1", font: "" }
  },
  none: { title: "Wiki", logo: "", wallpaper: "", dark: {}, font: "", google_font: "", header: "", box: {} }
};

// what Fandom itself does to the infobox for a given set of colours (so only real changes are written out)
const boxDefaults = c => ({ background: c.page, headers: c.accent, header_text: labelOn(c.accent), border: mixHex(c.accent, c.page, 0.5) });
const upper = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : v]));
const list = o => Object.entries(o).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`).join("\n");

// the text shown in each popup box. imported = what readCssFile found in an attached file
function formDefaults(type, template, imported) {
  const t = TEMPLATES[template], info = imported || { colours: { dark: {}, light: {} }, box: {}, props: {} };
  const dark = upper({ ...WIKI, ...t.dark, ...info.colours.dark });
  const lightRaw = { ...(t.light || {}), ...info.colours.light };
  const colours = Object.fromEntries(Object.keys(WIKI).filter(k => k !== "header").map(k => [k, dark[k]]));
  const light = Object.entries(upper(lightRaw)).map(([k, v]) => `light ${k.replace(/_/g, " ")}: ${v}`).join("\n");
  const box = upper({ ...boxDefaults(dark), ...WIKI_BOX, ...(template === "none" ? {} : t.box), ...info.box });
  const logo = info.logo || (template === "none" ? "" : t.logo), wall = info.wallpaper || (template === "none" ? "" : t.wallpaper);
  const font = info.font || t.font, header = (info.header || t.header || "").toUpperCase();
  return {
    logo: `logo: ${logo}\nlogo size: ${info.logo_size || 90}\nbackground image: ${wall}`,
    main: list(colours) + (light ? "\n" + light : ""),
    header: `font: ${font}\ngoogle font: ${t.google_font || ""}\nheader text: ${header}`,
    elements: "headings: \nbuttons: \ncontents box: \ntable headers: \nside column: ",
    infobox: list({ background: box.background, rows: box.rows, headers: box.headers, header_text: box.header_text, text: box.text, border: box.border, radius: box.radius, font: box.font }),
    // MediaWiki CSS popup
    wmain: list(colours) + `\nlogo: ${logo}\nbackground image: ${wall}`,
    fonts: `google font: ${t.google_font || ""}\nfont: ${font}`
  };
}

function themeForm(type, view, template, mode, imported, ref) {
  const t = TEMPLATES[template], d = formDefaults(type, template, imported);
  const personal = type === "personal";
  const sections = personal ? [
    ["logo", "Logo and background", d.logo], ["main", "Main theme", d.main],
    ["header", "Font and community header", d.header], ["elements", "Headings and other elements", d.elements],
    ["infobox", "Infobox (Fandom's own variables)", d.infobox]
  ] : [
    ["main", "Theme colours and images", d.wmain], ["fonts", "Imports and fonts", d.fonts],
    ["users", "Coloured users (name: colour, colour)", ""], ["categories", "Categories (name: colour, colour)", ""],
    ["boxes", "Div boxes and disabled stuff", ""]
  ];
  const hints = { users: "SomeUser: red, gold", categories: "Stubs: orange, brown", boxes: "my-block: black, gold, white\nhide: .some-class" };
  return Response.json({ type: 9, data: {
    custom_id: `theme:${type}:${view}:${template}:${mode}:${ref || "-"}`,
    title: `${personal ? "Personal CSS" : "MediaWiki CSS"} - ${imported ? "Imported" : t.title}`,
    components: sections.map(([id, label, value]) => ({ type: 18, label, component: {
      type: 4, custom_id: id, style: 2, max_length: 4000, required: false,
      ...(value ? { value } : {}), ...(hints[id] ? { placeholder: hints[id] } : {}) } }))
  } });
}

// "key: value" lines; --theme-something lines are kept as wiki properties
function readLines(text, props) {
  const out = [];
  for (const line of (text || "").split(/\n|;(?=\s*[a-z-]+\s*:)/i)) {
    const custom = line.match(/^\s*(?:--)?((?:theme|fandom|wds|pi)-[a-z0-9-]+)\s*:\s*([^{}]+?)\s*$/i);
    if (custom) { props.push(["--" + custom[1].toLowerCase(), toHex(custom[2]) || custom[2]]); continue; }
    const m = line.match(/^\s*([^:]+?)\s*:\s*(.*?)\s*$/);
    if (m && m[2]) out.push([m[1], m[2]]);
  }
  return out;
}
const imageLink = (v, env) => {
  const url = /^https:\/\//.test(v) ? v : new URL(encodeURI(v), env.ASSETS_URL).toString();
  if (/[\s'"()\\<>]/.test(url)) throw new Error("Image links can't contain spaces, quotes or brackets");
  return url;
};

// popup answers  ->  one settings object (the same reader is used for the defaults, so "changed" is exact)
function readForm(type, fields, env) {
  const props = [];
  const s = { dark: {}, light: {}, elements: {}, box: {}, props, logo: "", logo_size: "", wallpaper: "", font: "", google_font: "", header: "",
    users: [], categories: [], boxes: [], hidden: [] };
  const lines = (id, raw) => readLines(fields[id], props).map(([k, v]) => [raw ? k.trim().toLowerCase().replace(/[\s-]+/g, "_") : normKey(k), v]);
  const colours = id => { for (const [k, v] of lines(id)) {
    if (k.startsWith("light_")) { if (normKey(k.slice(6)) in WIKI) s.light[normKey(k.slice(6))] = colourOf(v); }
    else if (k in WIKI && k !== "header") s.dark[k] = colourOf(v);
    else if (k === "logo") s.logo = v; else if (k === "logo_size") s.logo_size = v;
    else if (k === "background_image" || k === "wallpaper") s.wallpaper = v;
  } };
  if (type === "personal") {
    colours("logo"); colours("main");
    for (const [k, v] of lines("header")) {
      if (k === "font") s.font = v; else if (k === "google_font") s.google_font = v; else if (k === "header") s.header = colourOf(v);
    }
    for (const [k, v] of lines("elements")) s.elements[k] = colourOf(v);
    for (const [k, v] of lines("infobox", true)) {
      if (["background", "rows", "headers", "header_text", "border", "text"].includes(k)) s.box[k] = colourOf(v);
      else if (k === "radius") s.box.radius = v; else if (k === "font") s.box.font = v;
    }
  } else {
    colours("main");
    for (const [k, v] of lines("fonts")) { if (k === "google_font") s.google_font = v; else if (k === "font") s.font = v; }
    s.users = readLines(fields.users, props); s.categories = readLines(fields.categories, props);
    for (const [name, value] of readLines(fields.boxes, props)) (name.toLowerCase() === "hide" ? s.hidden : s.boxes).push([name, value]);
  }
  if (s.logo) s.logo = imageLink(s.logo, env);
  if (s.wallpaper) s.wallpaper = imageLink(s.wallpaper, env);
  return s;
}

// keeps only what the person changed compared with s0
function onlyChanged(s, s0) {
  const out = { ...s, dark: {}, light: {}, elements: {}, box: {}, props: [] };
  for (const g of ["dark", "light", "elements", "box"]) for (const [k, v] of Object.entries(s[g])) if (v !== s0[g][k]) out[g][k] = v;
  const had = new Set(s0.props.map(p => p.join("=")));
  out.props = s.props.filter(p => !had.has(p.join("=")));
  for (const k of ["logo", "logo_size", "wallpaper", "font", "google_font", "header"]) if (s[k] === s0[k]) out[k] = "";
  return out;
}

// drops infobox values that Fandom already derives from the colours
function trimBox(s) {
  const c = { ...WIKI, ...s.dark }, def = boxDefaults(c);
  const box = { ...s.box };
  for (const k of Object.keys(def)) if (box[k] && box[k].toLowerCase() === def[k].toLowerCase()) delete box[k];
  if (!box.radius || !parseFloat(box.radius)) delete box.radius;
  if (!box.font) delete box.font;
  if (!box.text || box.text.toLowerCase() === c.text.toLowerCase()) delete box.text;
  if (!box.rows) delete box.rows;
  return { ...s, box };
}

// ---- MediaWiki CSS: additions go in the matching sections of the file ----
function putInto(css, marker, text) {
  if (!text) return css;
  const at = css.indexOf(marker);
  return at < 0 ? `${css}\n${marker}\n${text}\n` : css.slice(0, at + marker.length) + `\n${text}` + css.slice(at + marker.length);
}
function mediawikiSections(css, s) {
  const gradient = (rows, prefix, direction) => rows.map(([name, stops]) => {
    const page = prefix + safeName(name), list = stops.split(",").map(colourOf);
    if (list.length === 1) list.push(list[0]);
    return `a[href$=":${page}"],a[href$="/${page}"] {
    background: linear-gradient(${direction}, ${list.join(", ")}) !important;
    -webkit-background-clip: text !important;
    -webkit-text-fill-color: transparent !important;
    font-weight: bold;
}`;
  }).join("\n\n");
  css = putInto(css, "/*= Colored users =*/", gradient(s.users, "", "to right"));
  css = putInto(css, "/*Categories/Template Design*/", gradient(s.categories, "Category:", "to bottom"));
  const boxes = s.boxes.map(([name, value]) => {
    const [bg = "black", edge = "white", text = "white"] = value.split(",").map(x => x.trim());
    return `.${safeName(name).replace(/[^\w-]/g, "-")} {
    padding: 1rem;
    margin: 0.5rem 0;
    position: relative;
    background-color: ${colourOf(bg)};
    border: solid 0.3rem ${colourOf(edge)};
    color: ${colourOf(text)};
    box-shadow: 0 0.2rem 0.3rem rgba(0, 0, 0, 0.5);
}`;
  });
  css = putInto(css, "/* Div boxes */", boxes.join("\n\n"));
  return putInto(css, "/* Disabling stuff that isn't needed */", s.hidden.map(([, v]) => `${safeValue(v)} {\n  display: none;\n}`).join("\n\n"));
}

// ---- a short-lived copy of an attached file, so the popup can use it when it is sent ----
async function stash(env, id, text) {
  if (env.THEMES) return env.THEMES.put(`css:${id}`, text, { expirationTtl: 3600 });
  await caches.default.put(new Request(`https://stash.invalid/${id}`), new Response(text, { headers: { "Cache-Control": "max-age=3600" } }));
}
async function unstash(env, id) {
  if (env.THEMES) return env.THEMES.get(`css:${id}`);
  const r = await caches.default.match(new Request(`https://stash.invalid/${id}`));
  return r ? r.text() : null;
}
async function readAttachment(att) {
  if (!att) return null;
  if (att.size > 1.5e6) throw new Error("That CSS file is bigger than 1.5 MB");
  const r = await fetch(att.url);
  if (!r.ok) throw new Error(`couldn't download the attachment (${r.status})`);
  const text = await r.text();
  if (!/[{}]/.test(text)) throw new Error("That file doesn't look like CSS");
  return text;
}

// ---- previews ----
// 1) exact: the saved wiki page + the generated CSS, painted by a real browser (Cloudflare Browser Rendering)
async function realPreview(env, css, how, view, mode) {
  if (!env.CF_ACCOUNT_ID || !env.CF_API_TOKEN) return null;
  const file = view === "character" ? "snapshot_character.html" : "snapshot_main.html";
  const r = await fetch(new URL(file, env.ASSETS_URL).toString());
  if (!r.ok) throw new Error(`${file} ${r.status}`);
  let html = await r.text();
  const safe = css.replace(/<\/style/gi, "<\\/style");
  html = how === "site"
    ? html.replace(/(<style id="site-styles">)[\s\S]*?(<\/style>)/, (m, a, b) => a + safe + b)
    : html.replace("</head>", () => `<style id="preview-css">${safe}</style></head>`);
  if (mode === "dark") html = html.replace(/<body\b[^>]*>/, tag => tag.replace("theme-fandomdesktop-light", "theme-fandomdesktop-dark").replace('data-theme="light"', 'data-theme="dark"'));
  const shot = async extra => {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/browser-rendering/screenshot`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ html, viewport: { width: 1400, height: 900 }, gotoOptions: { waitUntil: "networkidle2", timeout: 30000 },
        screenshotOptions: { type: "jpeg", quality: 88 }, ...extra }) });
    if (!res.ok || !String(res.headers.get("content-type")).startsWith("image/")) throw new Error(`browser ${res.status} ${(await res.text()).slice(0, 120)}`);
    return res.blob();
  };
  const files = [[await shot({}), "preview.jpg"]];
  if (view === "character") await shot({ selector: "aside.portable-infobox" }).then(b => files.push([b, "infobox.jpg"])).catch(() => {});
  return files;
}

// 2) approximate: the pre-painted layers (preview*.json), used when no browser is set up
async function loadPicture(url, width, env) {
  const slot = { [WIKI_BG]: "wiki-background", [TEMPLATES.enphosic.wallpaper]: "enphosic-background", [TEMPLATES.enphosic.logo]: "enphosic-logo" }[url] ||
    decodeURIComponent(url.split("?")[0].split("/revision/")[0].split("/").pop()).toLowerCase();
  let picture = null;
  const listing = await fetch(new URL("images.json", env.ASSETS_URL).toString());
  if (listing.ok) {
    const stored = (await listing.json())[slot];
    if (stored) picture = await readPng(Uint8Array.from(atob(stored), c => c.charCodeAt(0)).buffer);
  }
  if (!picture) {
    const sources = [];
    if (url.startsWith("https://static.wikia.nocookie.net/")) {
      const original = new URL(url.replace(/\/scale-to-width-down\/\d+/, ""));
      original.searchParams.set("format", "original");
      const small = new URL(original);
      small.pathname = small.pathname.replace(/\/revision\/latest$/, `/revision/latest/scale-to-width-down/${Math.max(width, 80)}`);
      sources.push(small.toString(), original.toString());
    }
    sources.push(url, "https://images.weserv.nl/?" + new URLSearchParams({ url, output: "png", w: String(width), we: "" }));
    let problem;
    for (const source of sources) {
      try {
        const r = await fetch(source, { headers: { Accept: "image/png", "User-Agent": "Mozilla/5.0" } });
        if (!r.ok || !String(r.headers.get("content-type")).startsWith("image/png")) throw new Error(`picture ${r.status}`);
        picture = await readPng(await r.arrayBuffer());
        break;
      } catch (e) { problem = e; }
    }
    if (!picture) throw new Error(`${problem.message}`);
  }
  if (picture.w <= width) return picture;
  const k = picture.w / width;
  return { w: width, h: Math.floor(picture.h / k), get: (x, y) => picture.get(Math.floor(x * k), Math.floor(y * k)) };
}

async function themePreview(o, env, view, user) {
  const file = view !== "character" ? "preview.json" : o.template !== "none" ? "preview_page_enphosic.json" : "preview_page.json";
  const r = await fetch(new URL(file, env.ASSETS_URL).toString());
  if (!r.ok) throw new Error(`${file} ${r.status}`);
  const d = await r.json(), W = d.w, H = d.h;
  const base = await unpack(d.base), out = new Float32Array(base);
  const colour = name => rgbOf(o[name] || WIKI[name]);
  const roles = {
    bg: colour("background"), page: colour("page"), second: colour("secondary"), accent: colour("accent"),
    accenttext: rgbOf(textOn(o.accent || WIKI.accent)), text: colour("text"), link: colour("links"),
    border: colour("border"), header: colour("header"), nav: colour("nav"), navtext: colour("nav_text")
  };
  for (const [role, value] of Object.entries(o.box)) roles[role] = rgbOf(value);
  const notes = [];
  let wallpaper = null, logo = null;
  if (o.wallpaper) wallpaper = await loadPicture(o.wallpaper, W, env).catch(e => notes.push(`background: ${e.message}`) && null);
  if (o.logo) logo = await loadPicture(o.logo, 64, env).catch(e => notes.push(`logo: ${e.message}`) && null);
  for (const [role, c] of Object.entries(roles)) {
    if (!d.masks[role]) continue;
    const mask = await unpack(d.masks[role]);
    for (let p = 0; p < mask.length; p++) {
      if (!mask[p]) continue;
      const w = mask[p] / 15, i = p * 3;
      let [R, G, B] = c;
      if (role === "bg" && wallpaper) {
        const x = p % W, y = (p / W) | 0;
        if (y < wallpaper.h && x < wallpaper.w) {
          const [r2, g2, b2, a2] = wallpaper.get(x, y);
          const end = Math.min(wallpaper.h, 430), t = Math.min(1, Math.max(0, (y - end * 0.35) / (end * 0.65)));
          const a = a2 / 255 * (1 - t * t * (3 - 2 * t));
          [R, G, B] = [r2 * a + R * (1 - a), g2 * a + G * (1 - a), b2 * a + B * (1 - a)];
        }
      }
      out[i] += w * R; out[i + 1] += w * G; out[i + 2] += w * B;
    }
  }
  const stored = await unpack(d.logo.data);
  const lw = logo ? logo.w : d.logo.w, lh = logo ? logo.h : d.logo.h;
  const fit = logo ? Math.min(48 / lw, 48 / lh) * Math.min(1.2, (o.logo_size ?? 90) / 90) : 42 / lw;
  const left = Math.round(d.logo.x - lw * fit / 2), top = Math.round(d.logo.y - lh * fit / 2);
  for (let y = 0; y < Math.floor(lh * fit); y++)
    for (let x = 0; x < Math.floor(lw * fit); x++) {
      const sx = Math.floor(x / fit), sy = Math.floor(y / fit);
      const [R, G, B, A] = logo ? logo.get(sx, sy) : stored.subarray((sy * lw + sx) * 4, (sy * lw + sx) * 4 + 4);
      const i = ((top + y) * W + left + x) * 3, a = A / 255;
      out[i] += (R - out[i]) * a; out[i + 1] += (G - out[i + 1]) * a; out[i + 2] += (B - out[i + 2]) * a;
    }
  if (d.avatar) {
    const fallback = Number((BigInt(user.id) >> 22n) % 6n);
    const r = await fetch(user.avatar
      ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`
      : `https://cdn.discordapp.com/embed/avatars/${fallback}.png`);
    if (r.ok) {
      const face = await readPng(await r.arrayBuffer()), { x: cx, y: cy, r: size } = d.avatar;
      for (let y = -size; y < size; y++)
        for (let x = -size; x < size; x++) {
          if ((x + 0.5) ** 2 + (y + 0.5) ** 2 > size * size) continue;
          const c = face.get(Math.floor((x + size) * face.w / (2 * size)), Math.floor((y + size) * face.h / (2 * size)));
          const i = ((cy + y) * W + cx + x) * 3, a = c[3] / 255;
          for (let k = 0; k < 3; k++) out[i + k] += (c[k] - out[i + k]) * a;
        }
    }
  }
  const row = W * 3 + 1, raw = new Uint8Array(row * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W * 3; x++) raw[y * row + 1 + x] = Math.min(255, out[y * W * 3 + x]);
  const head = new Uint8Array([0, 0, W >> 8, W & 255, 0, 0, H >> 8, H & 255, 8, 2, 0, 0, 0]);
  const png = new Blob([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head),
    chunk("IDAT", await pipe(raw, new CompressionStream("deflate"))), chunk("IEND", new Uint8Array(0))
  ], { type: "image/png" });
  return { png, notes };
}

async function makePreview(env, user, css, how, view, mode, template, s) {
  const notes = [];
  try {
    const exact = await realPreview(env, css, how, view, mode);
    if (exact) return { files: exact, notes, exact: true };
  } catch (e) { console.log(e.stack); notes.push(`exact preview failed (${e.message})`); }
  const c = { ...WIKI, ...s.dark, ...(mode === "light" ? s.light : {}), header: s.header || WIKI.header };
  const bd = boxDefaults(c), box = s.box || {};
  const { png, notes: more } = await themePreview({ ...c, logo: s.logo, wallpaper: s.wallpaper || WIKI_BG, logo_size: parseInt(s.logo_size) || 90, template,
    box: { ibg: box.background || bd.background, ipart: box.rows || box.background || bd.background, itext: box.text || c.text, iedge: box.border || bd.border } }, env, view, user);
  return { files: [[png, "preview.png"]], notes: [...notes, ...more], exact: false };
}

// ---- delivering ----
async function reply(i, content, files) {
  const hook = `https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`;
  const sent = await fetch(hook, { method: "PATCH", body: withFiles({ content: content.slice(0, 2000) }, files) });
  if (!sent.ok) throw new Error(`upload ${sent.status}`);
}
const fail = async (i, e) => {
  console.log(e.stack);
  await fetch(`https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`, { method: "PATCH",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: `Couldn't make the theme. ${e.message}` }) });
};
const NOTE_EXACT = "Preview: the real wiki page painted with this exact CSS.";
const NOTE_APPROX = "Preview: approximate (add CF_ACCOUNT_ID and CF_API_TOKEN for the exact browser preview).";

async function sendTheme(i, env) {
  try {
    const [, type, view, template, mode, ref] = i.data.custom_id.split(":");
    const fields = Object.fromEntries(i.data.components.map(r => { const f = r.component ?? r.components[0]; return [f.custom_id, f.value]; }));
    // wiki properties are only accepted when they appear in properties.json
    const known = await fetch(new URL("properties.json", env.ASSETS_URL).toString()).then(r => r.ok ? r.json() : null).catch(() => null);
    const unknown = [];
    const checked = Object.fromEntries(Object.entries(fields).map(([id, text]) => [id, (text || "").split(/\n/).filter(line => {
      const m = line.match(/^\s*(?:--)?((?:theme|fandom|wds)-[a-z0-9-]+)\s*:/i);
      if (!m || !known || "--" + m[1].toLowerCase() in known) return true;
      unknown.push(m[1]);
      return false;
    }).join("\n")]));

    let imported = null, importedText = null;
    if (ref !== "-") {
      importedText = await unstash(env, ref);
      if (!importedText) throw new Error("The CSS file you attached has expired. Run /theme again and re-attach it.");
      imported = readCssFile(importedText);
    }
    let s = readForm(type, checked, env);
    if (imported) s = onlyChanged(s, readForm(type, formDefaults(type, template, imported), env));
    s = trimBox(s);

    let css, how;
    s.known = [];
    if (type === "personal") {
      how = "append";
      const base = importedText ? toPersonal(importedText) : "";
      css = buildCss(s, base);
    } else {
      how = "site";
      let base = importedText;
      if (!base) {
        const r = await fetch(new URL("mediawiki.css", env.ASSETS_URL).toString());
        if (!r.ok) throw new Error(`mediawiki.css ${r.status}`);
        base = await r.text();
      }
      s.props = s.props.length ? s.props : [];
      css = buildCss(s, mediawikiSections(base, s));
    }
    let content = type === "personal"
      ? "Personal CSS: paste into Special:MyPage/common.css. Only you will see it."
      : "MediaWiki CSS: your whole wiki CSS with the changes added, for MediaWiki:FandomDesktop.css (needs admin). Keep a copy of the old one first.";
    if (imported) content += `\nBuilt on your attached file (${importedText.length} characters), nothing in it was removed.`;
    if (unknown.length) content += `\nNot in properties.json, so left out: ${unknown.join(", ")}`;
    const files = [[new Blob([css], { type: "text/css" }), type === "personal" ? "personal.css" : "mediawiki.css"]];
    try {
      const p = await makePreview(env, i.member?.user ?? i.user, css, how, view, mode, template, s);
      files.push(...p.files);
      content += `\n${p.exact ? NOTE_EXACT : NOTE_APPROX}`;
      if (p.notes.length) content += `\n${p.notes.join(", ")}`;
    } catch (e) { console.log(e.stack); content += `\nNo preview this time. Reason: ${e.message}`; }
    await reply(i, content, files);
  } catch (e) { await fail(i, e); }
}

// MediaWiki CSS in, personal CSS out (no popup)
async function sendConvert(i, env, text, view, mode) {
  try {
    const css = toPersonal(text);
    let content = "Converted to personal CSS: paste into Special:MyPage/common.css. @imports are first and absolute, repeats are removed, missing fonts are imported.";
    const files = [[new Blob([css], { type: "text/css" }), "personal.css"]];
    try {
      const p = await makePreview(env, i.member?.user ?? i.user, css, "append", view, mode, "none", { dark: {}, light: {}, box: {}, logo: "", wallpaper: "", header: "" });
      files.push(...p.files);
      content += `\n${p.exact ? NOTE_EXACT : NOTE_APPROX}`;
    } catch (e) { console.log(e.stack); content += `\nNo preview this time. Reason: ${e.message}`; }
    await reply(i, content, files);
  } catch (e) { await fail(i, e); }
}

// the /theme command itself: reads an attached file (if any), then opens the popup or converts
async function themeCommand(i, env, ctx) {
  const chosen = Object.fromEntries(i.data.options.map(x => [x.name, x.value]));
  const view = chosen.page || "main", mode = chosen.mode || "light", template = chosen.theme_template || "none";
  let text = null;
  try { text = await readAttachment(chosen.css && i.data.resolved.attachments[chosen.css]); }
  catch (e) { return Response.json({ type: 4, data: { content: `Couldn't use the CSS file: ${e.message}`, flags: 64 } }); }
  if (chosen.type === "convert") {
    if (!text) return Response.json({ type: 4, data: { content: "Attach the MediaWiki CSS file in the css option to convert it.", flags: 64 } });
    ctx.waitUntil(sendConvert(i, env, text, view, mode));
    return Response.json({ type: 5 });
  }
  let ref = "-", imported = null;
  if (text) { await stash(env, i.id, text); ref = i.id; imported = readCssFile(text); }
  return themeForm(chosen.type, view, template, mode, imported, ref);
}
