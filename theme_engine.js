// ---- Glagglepedia theme engine ----
// Mirrors how Fandom's Theme Designer builds its --theme-* variables, so generated CSS
// behaves like a real wiki theme, and reads/converts CSS files people attach.

// ---------- colours ----------
const NAMED = { black: "#000000", white: "#FFFFFF", gray: "#808080", grey: "#808080", silver: "#C0C0C0",
  red: "#D32F2F", crimson: "#DC143C", maroon: "#800000", orange: "#F57C00", gold: "#FFC107", yellow: "#FFEB3B",
  lime: "#00E000", green: "#2E7D32", olive: "#808000", teal: "#008080", cyan: "#00BCD4", aqua: "#00BCD4",
  blue: "#1E4FD8", navy: "#0C168E", indigo: "#3F1D99", purple: "#7B1FA2", violet: "#8F5BD6", magenta: "#D500D5",
  pink: "#FF80AB", brown: "#795548", beige: "#F5F5DC", cream: "#FFF5D6", tan: "#D2B48C", lavender: "#B8A9E8" };

const two = c => Math.round(Math.max(0, Math.min(255, c))).toString(16).padStart(2, "0");
const rgbOf = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const hexOf = ([r, g, b]) => ("#" + two(r) + two(g) + two(b)).toLowerCase();

// accepts #abc, #aabbcc, #aabbccdd (alpha dropped), rgb(), hsl(), and plain names ("dark red")
function toHex(value) {
  const v = String(value).trim().toLowerCase().replace(/\s*!important$/, "");
  let m = v.match(/^#?([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})$/);
  if (m) {
    const s = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1].slice(0, 6);
    return "#" + s.toLowerCase();
  }
  m = v.match(/^rgba?\(\s*(\d{1,3})[ ,]+(\d{1,3})[ ,]+(\d{1,3})/);
  if (m && m.slice(1).every(n => n <= 255)) return hexOf(m.slice(1).map(Number));
  m = v.match(/^hsla?\(\s*([\d.]+)(?:deg)?[ ,]+([\d.]+)%[ ,]+([\d.]+)%/);
  if (m) return hexOf(hslToRgb(+m[1], +m[2], +m[3]));
  const words = v.split(/[\s-]+/), base = NAMED[words[words.length - 1]];
  if (!base) return null;
  const mix = words.includes("light") || words.includes("pale") ? [255, 0.45] : words.includes("dark") || words.includes("deep") ? [0, 0.45] : null;
  if (!mix) return base.toLowerCase();
  return hexOf(rgbOf(base).map(c => c + (mix[0] - c) * mix[1]));
}
const colourOf = v => {
  const h = toHex(v);
  if (!h) throw new Error(`I don't know the colour "${v}"`);
  return h;
};

function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s * 100, l * 100];
}
function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360; s /= 100; l /= 100;
  const f = (p, q, t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255];
}
const lum = c => { const [r, g, b] = rgbOf(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrastOf = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// the colour (black or white) that reads best on top of c
const labelOn = c => contrastOf(c, "#000000") >= contrastOf(c, "#ffffff") ? "#000000" : "#ffffff";
const mixHex = (a, b, k) => { const A = rgbOf(a), B = rgbOf(b); return hexOf(A.map((v, i) => v * k + B[i] * (1 - k))); };
// Fandom's hover colours: 20% lighter when dark, 20% darker when light (matches the wiki's own values)
const hoverOf = c => { const [h, s, l] = rgbToHsl(rgbOf(c)); return hexOf(hslToRgb(h, s, l > 45 ? Math.max(0, l - 20) : Math.min(100, l + 20))); };
const short = c => c.length === 7 && c[1] === c[2] && c[3] === c[4] && c[5] === c[6] ? "#" + c[1] + c[3] + c[5] : c;
const csv = c => rgbOf(c).join(",");

// ---------- the wiki as it is now ----------
const WIKI = { accent: "#ff3535", background: "#ac0000", page: "#800000", secondary: "#932626", text: "#e6e6e6",
  links: "#24d600", border: "#9a3a3a", nav: "#00571c", nav_text: "#ffffff", header: "#18fd00" };
const WIKI_BG = "https://static.wikia.nocookie.net/glagglepedia/images/b/b5/Site-background-light/revision/latest?cb=20261201185835";

// every colour key the forms understand, with the alias people may type
const ALIASES = { bg: "background", link: "links", link_colour: "links", link_color: "links", navigation: "nav",
  nav_background: "nav", nav_colour: "nav_text", nav_color: "nav_text", text_colour: "text", text_color: "text",
  page_background: "page", page_bg: "page", body: "background", accent_colour: "accent", accent_color: "accent",
  border_colour: "border", border_color: "border", header_text: "header", community_header: "header",
  secondary_background: "secondary", second: "secondary" };
const normKey = k => { const x = String(k).trim().toLowerCase().replace(/[\s-]+/g, "_"); return ALIASES[x] || x; };

// Fandom's theme designer: from the 10 colours to the full --theme-* set
function themeVars(c, image) {
  const t = { ...WIKI, ...c };
  const v = {};
  const put = (n, val) => { v[`--theme-${n}`] = val; };
  const dyn = (name, bg) => {
    const l = labelOn(bg), white = l === "#ffffff";
    put(`${name}-dynamic-color-1`, short(l)); put(`${name}-dynamic-color-1--rgb`, csv(l));
    const d2 = white ? "#e6e6e6" : "#3a3a3a";
    put(`${name}-dynamic-color-2`, d2); put(`${name}-dynamic-color-2--rgb`, csv(d2));
    return l;
  };
  dyn("body", t.background);
  const pageDyn = dyn("page", t.page);
  const inv = pageDyn === "#ffffff" ? "#000000" : "#ffffff";
  put("page-dynamic-color-1--inverted", short(inv)); put("page-dynamic-color-1--inverted--rgb", csv(inv));
  dyn("sticky-nav", t.nav); dyn("link", t.links); dyn("accent", t.accent);
  put("body-background-color", t.background); put("body-background-color--rgb", csv(t.background));
  const bodyText = labelOn(t.background);
  put("body-text-color", short(bodyText)); put("body-text-color--rgb", csv(bodyText)); put("body-text-color--hover", hoverOf(bodyText));
  put("sticky-nav-background-color", t.nav); put("sticky-nav-background-color--rgb", csv(t.nav));
  put("sticky-nav-text-color", t.nav_text); put("sticky-nav-text-color--hover", hoverOf(t.nav_text));
  put("page-background-color", t.page); put("page-background-color--rgb", csv(t.page));
  put("page-background-color--secondary", t.secondary); put("page-background-color--secondary--rgb", csv(t.secondary));
  put("page-text-color", t.text); put("page-text-color--rgb", csv(t.text)); put("page-text-color--hover", hoverOf(t.text));
  put("page-text-mix-color", mixHex(t.text, t.page, 0.5));
  put("page-text-mix-color-95", mixHex(t.text, t.page, 0.05));
  put("page-accent-mix-color", mixHex(t.accent, t.page, 0.5));
  put("link-color", t.links); put("link-color--rgb", csv(t.links)); put("link-color--hover", hoverOf(t.links));
  put("link-label-color", short(labelOn(t.links)));
  put("accent-color", t.accent); put("accent-color--rgb", csv(t.accent)); put("accent-color--hover", hoverOf(t.accent));
  put("accent-label-color", short(labelOn(t.accent)));
  put("border-color", t.border); put("border-color--rgb", csv(t.border));
  put("community-header-color", t.header); put("community-header-color--hover", hoverOf(t.header));
  if (image) { put("body-background-image", `url('${image}')`); put("body-background-image-full", `url('${image}')`);
    put("body-background-image-desktop", `url('${image}')`); put("body-background-image-large-desktop", `url('${image}')`); }
  return v;
}

// Only the colours that really differ from the wiki are written out, together with everything Fandom derives from
// them (labels, hover colours, mixes), so the page never ends up half-themed.
const GROUPS = { accent: ["accent", "page-accent-mix"], background: ["body"], page: ["page-background-color", "page-dynamic", "page-text-mix", "page-accent-mix"], secondary: ["page-background-color--secondary"],
  text: ["page-text"], links: ["link"], border: ["border"], nav: ["sticky-nav-background", "sticky-nav-dynamic"], nav_text: ["sticky-nav-text"], header: ["community-header"] };
function themeBlock(selector, c, image, extra = []) {
  const changed = Object.fromEntries(Object.entries(c).filter(([k, v]) => k in WIKI && v && v.toLowerCase() !== WIKI[k]));
  const base = themeVars({}, ""), vars = themeVars({ ...changed }, image);
  const force = [];
  for (const k of Object.keys(changed)) force.push(...GROUPS[k]);
  if (changed.accent || changed.page || changed.text) force.push("page-text-mix", "page-accent-mix");
  const lines = [];
  for (const [k, val] of Object.entries(vars)) {
    if (k.startsWith("--theme-body-background-image")) { if (image) lines.push(`    ${k}: ${val};`); continue; }
    const name = k.slice(8);
    if (val !== base[k] || force.some(f => name.startsWith(f))) lines.push(`    ${k}: ${val};`);
  }
  extra.forEach(([n, val]) => lines.push(`    ${n}: ${val};`));
  return lines.length ? `${selector} {\n${lines.join("\n")}\n}` : "";
}

// ---------- the infobox (uses Fandom's own variables, so the layout never changes) ----------
const BOX_KEYS = { background: "--pi-background", headers: "--pi-secondary-background", header_text: "--pi-secondary-background--label",
  border: "--pi-border-color" };
function infoboxCss(box) {
  const o = [];
  const vars = [];
  for (const [k, prop] of Object.entries(BOX_KEYS)) if (box[k]) vars.push(`    ${prop}: ${colourOf(box[k])};`);
  if (vars.length) o.push(`.portable-infobox {\n${vars.join("\n")}\n}`);
  if (box.text) {
    const t = colourOf(box.text);
    o.push(`.portable-infobox .pi-data-label,\n.portable-infobox .pi-data-value {\n    color: ${t};\n}\n.portable-infobox .pi-caption {\n    color: rgba(${csv(t)}, 0.6);\n}`);
  }
  if (box.rows) o.push(`.portable-infobox .pi-data {\n    background-color: ${colourOf(box.rows)};\n}`);
  const decl = [];
  if (box.radius && parseFloat(box.radius) > 0) decl.push(`    border-radius: ${Math.min(60, parseFloat(box.radius))}px;`, "    overflow: hidden;");
  if (box.font) decl.push(`    font-family: ${safeValue(box.font)};`);
  if (decl.length) o.push(`.portable-infobox {\n${decl.join("\n")}\n}`);
  return o.join("\n\n");
}

// ---------- safety ----------
const safeName = v => {
  if (!/^[\p{L}\p{N} ._:()-]+$/u.test(v)) throw new Error(`"${v}" has characters that can't be used`);
  return v.replace(/ /g, "_");
};
const safeValue = v => {
  if (/[{}<>@\\]/.test(v)) throw new Error(`"${v}" has characters that can't be used`);
  return v;
};

// ---------- fonts ----------
const GENERIC = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "inherit", "initial", "unset",
  "arial", "verdana", "helvetica", "times new roman", "georgia", "courier new", "tahoma", "trebuchet ms", "impact", "comic sans ms", "wds"]);
const googleImport = name => `@import url('https://fonts.googleapis.com/css2?family=${safeName(name).replace(/_/g, "+")}&display=swap');`;
function fontNames(css) {
  const out = new Set();
  for (const m of css.matchAll(/font-family\s*:\s*([^;}]+)/gi))
    for (const f of m[1].replace(/!important/i, "").split(",")) {
      const n = f.trim().replace(/^['"]|['"]$/g, "");
      if (n && !GENERIC.has(n.toLowerCase()) && !n.startsWith("var(") && /^[\p{L}\p{N} ._-]+$/u.test(n)) out.add(n);
    }
  return [...out];
}
// every font a CSS text uses that has no @import yet gets one (Google Fonts; fonts that don't exist are simply ignored by the browser)
function ensureFonts(css, known = []) {
  const have = css.match(/@import[^;]+;/gi)?.join(" ").toLowerCase().replace(/\+/g, " ") ?? "";
  const faces = [...css.matchAll(/@font-face\s*{[^}]*font-family\s*:\s*['"]?([^;'"}]+)/gi)].map(m => m[1].trim().toLowerCase());
  const skip = new Set([...faces, ...known.map(s => s.toLowerCase())]);
  return fontNames(css).filter(n => !skip.has(n.toLowerCase()) && !have.includes(n.toLowerCase())).map(googleImport);
}

// ---------- reading CSS files ----------
// splits a CSS text into top-level pieces: {type: 'import'|'comment'|'at'|'rule', text, head}
function splitCss(css) {
  const out = [];
  let i = 0;
  const n = css.length;
  while (i < n) {
    if (/\s/.test(css[i])) { i++; continue; }
    if (css.startsWith("/*", i)) {
      const e = css.indexOf("*/", i + 2), end = e < 0 ? n : e + 2;
      out.push({ type: "comment", text: css.slice(i, end) }); i = end; continue;
    }
    const start = i;
    let depth = 0, q = null;
    for (; i < n; i++) {
      const ch = css[i];
      if (q) { if (ch === "\\") i++; else if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; continue; }
      if (css.startsWith("/*", i)) { const e = css.indexOf("*/", i + 2); i = e < 0 ? n : e + 1; continue; }
      if (ch === "{") depth++;
      else if (ch === "}") { depth--; if (depth <= 0) { i++; break; } }
      else if (ch === ";" && depth === 0) { i++; break; }
    }
    const text = css.slice(start, i).trim();
    if (!text) continue;
    const head = text.replace(/\/\*[\s\S]*?\*\//g, "").split("{")[0].trim();
    out.push({ type: /^@import/i.test(text) ? "import" : text.startsWith("@") ? "at" : "rule", text, head });
  }
  return out;
}
const declsOf = body => {
  const d = {};
  for (const m of body.matchAll(/(--?[a-z][\w-]*)\s*:\s*((?:[^;"']|"[^"]*"|'[^']*'|\([^)]*\))+?)\s*(?:;|$)/gi)) d[m[1].toLowerCase()] = m[2].trim();
  return d;
};
const ruleBody = text => text.slice(text.indexOf("{") + 1, text.lastIndexOf("}"));
const plain = v => (v || "").replace(/\s*!important/i, "").trim();
const asHex = v => { try { return v ? toHex(plain(v)) : null; } catch { return null; } };
const imageOf = v => (plain(v).match(/url\(\s*['"]?([^'")]+)['"]?\s*\)/i) || [])[1] || "";

// Reads an attached CSS file. Works for MediaWiki:*.css and personal common.css alike.
function readCssFile(css) {
  const pieces = splitCss(css);
  const info = { colours: { dark: {}, light: {} }, box: {}, props: {}, imports: [], fonts: [], logo: "", logo_size: "",
    wallpaper: "", font: "", header: "", notes: [], pieces };
  const modeOf = head => /theme-fandomdesktop-dark/.test(head) && !/theme-fandomdesktop-light/.test(head) ? ["dark"]
    : /theme-fandomdesktop-light/.test(head) && !/theme-fandomdesktop-dark/.test(head) ? ["light"] : ["dark", "light"];
  const map = { "--theme-accent-color": "accent", "--theme-body-background-color": "background", "--theme-page-background-color": "page",
    "--theme-page-background-color--secondary": "secondary", "--theme-page-text-color": "text", "--theme-link-color": "links",
    "--theme-border-color": "border", "--theme-sticky-nav-background-color": "nav", "--theme-sticky-nav-text-color": "nav_text",
    "--theme-community-header-color": "header" };
  for (const p of pieces) {
    if (p.type === "import") { info.imports.push(p.text); continue; }
    if (p.type !== "rule") continue;
    const d = declsOf(ruleBody(p.text));
    if (/^(:root|\.theme-fandomdesktop-(dark|light)|body)(\s*,\s*(:root|\.theme-fandomdesktop-(dark|light)|body))*$/.test(p.head.replace(/\s+/g, " "))) {
      for (const [k, v] of Object.entries(d)) {
        if (map[k]) for (const m of modeOf(p.head)) { const h = asHex(v); if (h) info.colours[m][map[k]] = h; }
        else if (k === "--theme-body-background-image" || k === "--theme-body-background-image-full") info.wallpaper = imageOf(v) || info.wallpaper;
        else if (k.startsWith("--theme-") || k.startsWith("--fandom-") || k.startsWith("--wds-")) info.props[k] = v;
      }
    }
    if (/(^|,)\s*\.portable-infobox\s*$/.test(p.head)) {
      for (const [k, v] of Object.entries(d)) {
        const key = Object.keys(BOX_KEYS).find(x => BOX_KEYS[x] === k);
        if (key) info.box[key] = asHex(v) || plain(v);
        else if (k === "border-radius") info.box.radius = parseFloat(v) ? String(parseFloat(v)) : "";
        else if (k === "font-family") info.box.font = plain(v);
      }
    }
    if (/fandom-community-header__image:before/.test(p.head)) {
      const u = imageOf(d.background || d["background-image"]);
      if (u) info.logo = u;
      const s = (d["background-size"] || "").match(/(\d+)px/); if (s) info.logo_size = s[1];
    }
    if (/^body(\s*,\s*body \*(:not\(\.wds-icon\))?)?$/.test(p.head.replace(/\s+/g, " ")) && d["font-family"]) info.font = plain(d["font-family"]);
    if (/community-name/.test(p.head) && d.color && !info.header) info.header = asHex(d.color) || "";
  }
  info.fonts = fontNames(css);
  return info;
}

// ---------- MediaWiki CSS  ->  personal CSS ----------
// Personal CSS (Special:MyPage/common.css) only applies to the person who has it, is loaded after the wiki's CSS
// and needs all @import lines first. Admin-only bits are dropped and selectors that need the wiki's own markup are kept.
function toPersonal(css, opts = {}) {
  const pieces = splitCss(css);
  const imports = [], rest = [];
  const seen = new Set();
  const keep = (list, t) => { const k = t.replace(/\s+/g, " "); if (!seen.has(k)) { seen.add(k); list.push(t); } };
  for (const p of pieces) {
    if (p.type === "import") {
      // the MediaWiki-only form  /load.php?...  works in personal CSS too, but must be absolute so it also works on other wikis
      keep(imports, p.text.replace(/@import\s+(["'])\/load\.php/i, '@import $1https://glagglepedia.fandom.com/load.php'));
    } else if (p.type === "comment" || p.type === "rule" || p.type === "at") {
      if (p.type === "comment" && /^\/\*\s*(Imports|Font Imports)\s*\*\/$/i.test(p.text.replace(/\s+/g, " ").trim())) continue;
      rest.push(p.text);
    }
  }
  const out = [];
  if (imports.length) out.push("/*= Imports =*/\n" + imports.join("\n"));
  const all = [...imports, ...rest].join("\n");
  const fonts = opts.fonts === false ? [] : ensureFonts(all, opts.known);
  if (fonts.length) out.push("/* Fonts */\n" + fonts.join("\n"));
  out.push(rest.join("\n\n"));
  const text = out.join("\n\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  // @import must come before every other rule; move any Google font imports that were in the middle of the file
  return hoistImports(text);
}
function hoistImports(css) {
  const pieces = splitCss(css), imp = [], body = [];
  // already fine (only comments before the last @import): leave the file exactly as it is
  const last = pieces.map(p => p.type).lastIndexOf("import");
  if (last < 0) return css;
  const dup = new Set(), ok = pieces.every((p, n) => (n > last || p.type === "import" || p.type === "comment") && (p.type !== "import" || !dup.has(p.text) && dup.add(p.text)));
  if (ok) return css;
  for (const p of pieces) (p.type === "import" ? imp : body).push(p.text);
  if (!imp.length) return css;
  const uniq = [...new Set(imp)];
  return uniq.join("\n") + "\n\n" + body.join("\n\n") + "\n";
}

// ---------- building the CSS ----------
const logoCss = (logo, size) => ["dark", "light"].map(mode => `.theme-fandomdesktop-${mode} .fandom-community-header__image img {
    opacity: 0;
}
.theme-fandomdesktop-${mode} .fandom-community-header__image:before {
    content: '';
    background: url('${logo}') no-repeat;
    height: 100%;
    width: 100%;
    background-size: ${size}px;
    position: absolute;
}`).join("\n\n");

const BOTH = ".theme-fandomdesktop-dark,\n.theme-fandomdesktop-light";
const headerCss = header => `.fandom-community-header__community-name,
.fandom-community-header__community-name:visited,
.fandom-community-header__local-navigation a,
.fandom-community-header__local-navigation .wds-dropdown__toggle,
.page-counter,
.page-counter * {
    color: ${header} !important;
    -webkit-text-fill-color: ${header} !important;
}
.fandom-community-header .wds-icon {
    color: ${header};
    fill: ${header};
}`;
const fontFamily = (font, google) => {
  const g = google ? `'${google.replace(/_/g, " ")}'` : "";
  return [g, font ? safeValue(font) : ""].filter(Boolean).join(", ") + (google && !font ? ", sans-serif" : "");
};
const fontRule = family => `body,\nbody *:not(.wds-icon):not([class*="fa-"]):not(.mw-editsection-divider) {\n    font-family: ${family};\n}`;

// The one function both modes use. s is the settings object, base is an optional existing CSS file
// (the person's attachment) whose rules are all kept; things in s replace the matching bits of it.
function buildCss(s, base = "") {
  const dark = {}, light = {};
  for (const [k, v] of Object.entries(s.dark || {})) if (v) dark[k] = colourOf(v);
  for (const [k, v] of Object.entries(s.light || {})) if (v) light[k] = colourOf(v);
  const props = [...(s.props || [])];
  const parts = [];
  const add = (title, css) => css && parts.push(`/* ${title} */\n${css}`);

  const imports = [];
  if (s.google_font) imports.push(googleImport(s.google_font));
  const family = fontFamily(s.font, s.google_font ? safeName(s.google_font) : "");

  if (s.logo) add("Logo", logoCss(s.logo, parseInt(s.logo_size) || 90));
  const hasLight = Object.keys(light).length > 0;
  const mode = hasLight
    ? [themeBlock(".theme-fandomdesktop-dark", dark, s.wallpaper), themeBlock(".theme-fandomdesktop-light", { ...dark, ...light }, s.wallpaper)].filter(Boolean).join("\n\n")
    : themeBlock(BOTH, dark, s.wallpaper, props);
  add("Theme", mode);
  if (hasLight && props.length) add("Other wiki properties", themeBlock(BOTH, {}, "", props));
  if (family && (s.font || s.google_font)) add("Font", fontRule(family));
  if (s.header) add("Community header", headerCss(colourOf(s.header)));
  const rules = { headings: [".page-header__title, .mw-parser-output h2, .mw-parser-output h3", "color"],
    buttons: [".wds-button", "border-color"], contents_box: ["#toc, .toc", "background"],
    table_headers: [".wikitable > * > tr > th", "background"], side_column: [".page__right-rail", "background"] };
  add("Headings and elements", Object.entries(s.elements || {}).filter(([k]) => rules[k])
    .map(([k, v]) => `${rules[k][0]} {\n    ${rules[k][1]}: ${colourOf(v)} !important;\n}`).join("\n"));
  add("Infobox", infoboxCss(s.box || {}));
  const extras = s.extra || [];
  extras.forEach(([title, css]) => add(title, css));
  let css = parts.join("\n\n");

  if (!base) {
    const all = [...imports, css].join("\n");
    const fonts = [...imports, ...ensureFonts(all, s.known)];
    return (fonts.length ? fonts.join("\n") + "\n\n" : "") + css + (css ? "\n" : "");
  }
  // an attached file is kept whole; our changes go on the end so they win, and its imports stay first
  const merged = [base.trimEnd(), css ? `\n\n/*= Changes =*/\n${css}` : ""].join("");
  const all = merged + "\n" + imports.join("\n");
  const fonts = [...imports, ...ensureFonts(all, s.known)];
  return hoistImports((fonts.length ? fonts.join("\n") + "\n\n" : "") + merged + "\n");
}

export { WIKI, WIKI_BG, colourOf, toHex, rgbOf, hexOf, labelOn, normKey, themeVars, themeBlock, infoboxCss, safeName, safeValue,
  googleImport, fontNames, ensureFonts, splitCss, readCssFile, toPersonal, hoistImports, buildCss, BOTH, logoCss, headerCss, fontRule };
