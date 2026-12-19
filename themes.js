import { LINE_GONE, LINE_THEME, gone, nope, oops, stamp, withFiles } from "./shared.js";
import { chunk, pipe, readPng, unpack } from "./media.js";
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
  if (!h) throw nope(`I don't know the colour "${v}"`);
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
function themeBlock(selector, c, image, extra = [], navAlways = false) {
  const changed = Object.fromEntries(Object.entries(c).filter(([k, v]) => k in WIKI && v && v.toLowerCase() !== WIKI[k]));
  const base = themeVars({}, ""), vars = themeVars({ ...changed }, image);
  const force = [];
  for (const k of Object.keys(changed)) force.push(...GROUPS[k]);
  if (changed.accent || changed.page || changed.text) force.push("page-text-mix", "page-accent-mix");
  // the navigation bar (the strip along the top) is always written out, so it is never left to the wiki's own green by accident
  if (navAlways) force.push(...GROUPS.nav, ...GROUPS.nav_text);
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
  if (!/^[\p{L}\p{N} ._:()-]+$/u.test(v)) throw nope(`"${v}" has characters I will not allow`);
  return v.replace(/ /g, "_");
};
const safeValue = v => {
  if (/[{}<>@\\]/.test(v)) throw nope(`"${v}" has characters I will not allow`);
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
export function readCssFile(css) {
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

// The navigation bar: the wiki's own colour for it is green. When a theme has its own page colour but nobody picked a navigation colour,
// the bar now follows the page colour (and its text picks black or white to stay readable) instead of staying green.
const picked = v => v && v.toLowerCase() !== WIKI.nav;
function withNav(c, from = {}) {
  const o = { ...c }, page = o.page || from.page;
  if (!picked(o.nav) && page && page.toLowerCase() !== WIKI.page) { o.nav = page; if (!o.nav_text || o.nav_text.toLowerCase() === WIKI.nav_text) o.nav_text = labelOn(page); }
  return o;
}
const navCss = `.fandom-sticky-header {
    background-color: var(--theme-sticky-nav-background-color);
    color: var(--theme-sticky-nav-text-color);
}
.fandom-sticky-header .wds-icon {
    fill: var(--theme-sticky-nav-text-color);
}`;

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
  const darkN = withNav(dark), lightN = { ...darkN, ...light };
  if (light.page && !picked(light.nav)) { const n = withNav({ ...light, nav: "" }, dark); lightN.nav = n.nav; lightN.nav_text = picked(light.nav_text) ? light.nav_text : n.nav_text; }
  const mode = hasLight
    ? [themeBlock(".theme-fandomdesktop-dark", darkN, s.wallpaper, [], true), themeBlock(".theme-fandomdesktop-light", lightN, s.wallpaper, [], true)].filter(Boolean).join("\n\n")
    : themeBlock(BOTH, darkN, s.wallpaper, props, true);
  add("Theme", mode);
  add("Navigation bar", navCss);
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

export function themeForm(type, view, template, mode, imported, ref) {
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
  if (/[\s'"()\\<>]/.test(url)) throw nope("Image links cannot contain spaces, quotes or brackets. Keep them clean");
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
export async function readAttachment(att) {
  if (!att) return null;
  if (att.size > 1.5e6) throw new Error("That file is bigger than 1.5 MB. Too much even for me");
  const r = await fetch(att.url);
  if (!r.ok) throw new Error(`I could not download that attachment (${r.status})`);
  const text = await r.text();
  if (!/[{}]/.test(text)) throw new Error("That does not look like a stylesheet to me. Nice try");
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
  // ONE browser request per preview (the free Cloudflare plan only allows about 6 per minute).
  // Portrait and tall enough to include the whole infobox on a character page.
  const width = 1400, height = view === "character" ? 2400 : 1600;
  const send = () => fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/browser-rendering/screenshot`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ html, viewport: { width, height }, gotoOptions: { waitUntil: "networkidle2", timeout: 30000 },
      screenshotOptions: { type: "jpeg", quality: 85 } }) });
  let res = await send();
  if (res.status === 429) { // rate limited: wait as long as Cloudflare says (max 20 s), then try once more
    await new Promise(r => setTimeout(r, Math.min(20, Math.max(5, parseInt(res.headers.get("retry-after")) || 10)) * 1000));
    res = await send();
  }
  if (!res.ok || !String(res.headers.get("content-type")).startsWith("image/"))
    throw new Error(`browser ${res.status} ${(await res.text()).slice(0, 120)}`);
  return [[await res.blob(), "preview.jpg"]];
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
  const notes = [], codes = [];
  try {
    const exact = await realPreview(env, css, how, view, mode);
    if (exact) return { files: exact, notes, codes, exact: true };
  } catch (e) { console.log(e.stack); notes.push(`exact preview failed (${e.message})`); codes.push(2); }
  const c = { ...WIKI, ...s.dark, ...(mode === "light" ? s.light : {}), header: s.header || WIKI.header };
  const bd = boxDefaults(c), box = s.box || {};
  const { png, notes: more } = await themePreview({ ...c, logo: s.logo, wallpaper: s.wallpaper || WIKI_BG, logo_size: parseInt(s.logo_size) || 90, template,
    box: { ibg: box.background || bd.background, ipart: box.rows || box.background || bd.background, itext: box.text || c.text, iedge: box.border || bd.border } }, env, view, user);
  if (more.length) { console.log(more.join(", ")); codes.push(8); }
  return { files: [[png, "preview.png"]], notes: [...notes, ...more], codes, exact: false };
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
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: e.asked ? e.message : oops(e.line || LINE_THEME, e.code || 1) }) });
};

export async function sendTheme(i, env) {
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
    if (ref === "m") {
      importedText = await readAttachment(i.message?.attachments?.[0]);
      if (!importedText) throw gone("file missing");
      imported = readCssFile(importedText);
    } else if (ref !== "-") {
      importedText = await unstash(env, ref);
      if (!importedText) throw gone("file expired");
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
    css = stamp(css);
    let content = `${type === "personal" ? "Your Personal CSS" : "Your MediaWiki CSS"}, generated successfully by ME.\nYou should be thankful.`;
    if (unknown.length) content += `\nNot in properties.json, so I left them out: ${unknown.join(", ")}`;
    content += type === "personal" ? "\n-# Personal CSS: paste it into Special:MyPage/common.css, only you will see it. User CSS: save it as User:username/cssname.css."
      : "\n-# Goes into MediaWiki:FandomDesktop.css (needs admin). Keep a copy of the old one first.";
    const files = [[new Blob([css], { type: "text/css" }), type === "personal" ? "personal.css" : "mediawiki.css"]];
    const codes = [];
    try {
      const p = await makePreview(env, i.member?.user ?? i.user, css, how, view, mode, template, s);
      files.push(...p.files);
      codes.push(...p.codes);
    } catch (e) { console.log(e.stack); codes.push(8); }
    if (codes.length) content += `\n${oops(LINE_GONE, ...codes)}`;
    await reply(i, content, files);
  } catch (e) { await fail(i, e); }
}

// MediaWiki CSS in, personal CSS out (no popup)
async function sendConvert(i, env, text, view, mode) {
  try {
    const css = stamp(toPersonal(text));
    let content = "Your Personal CSS, converted successfully by ME.\nYou should be thankful.\n-# Personal CSS: paste it into Special:MyPage/common.css, only you will see it. User CSS: save it as User:username/cssname.css.";
    const files = [[new Blob([css], { type: "text/css" }), "personal.css"]];
    const codes = [];
    try {
      const p = await makePreview(env, i.member?.user ?? i.user, css, "append", view, mode, "none", { dark: {}, light: {}, box: {}, logo: "", wallpaper: "", header: "" });
      files.push(...p.files);
      codes.push(...p.codes);
    } catch (e) { console.log(e.stack); codes.push(8); }
    if (codes.length) content += `\n${oops(LINE_GONE, ...codes)}`;
    await reply(i, content, files);
  } catch (e) { await fail(i, e); }
}

// the /theme command itself: reads an attached file (if any), then opens the popup or converts
export async function themeCommand(i, env, ctx) {
  const chosen = Object.fromEntries(i.data.options.map(x => [x.name, x.value]));
  const view = chosen.page || "main", mode = chosen.mode || "light", template = chosen.theme_template || "none";
  let text = null;
  try { text = await readAttachment(chosen.css && i.data.resolved.attachments[chosen.css]); }
  catch (e) { return Response.json({ type: 4, data: { content: `I cannot use that file: ${e.message}`, flags: 64 } }); }
  if (chosen.type === "convert") {
    if (!text) return Response.json({ type: 4, data: { content: "Attach the file you want converted, or I have nothing to convert.", flags: 64 } });
    ctx.waitUntil(sendConvert(i, env, text, view, mode));
    return Response.json({ type: 5 });
  }
  if (text) {
    // The file is sent back as part of the reply. The button and the popup read it from that message,
    // so nothing has to be stored anywhere (no KV, and the cache doesn't work on workers.dev).
    const att = i.data.resolved.attachments[chosen.css];
    const name = String(att.filename || "theme.css").replace(/[^\w.-]/g, "_");
    return new Response(withFiles({ type: 4, data: { flags: 64,
      content: `Consumed ${name} (${text.length.toLocaleString("en-US")} characters). Click the button if you wish to confirm.`,
      attachments: [{ id: 0, filename: name }],
      components: [{ type: 1, components: [{ type: 2, style: 1, label: "Open editor",
        custom_id: `themego:${chosen.type}:${view}:${template}:${mode}` }] }] } },
      [[new Blob([text], { type: "text/css" }), name]]));
  }
  return themeForm(chosen.type, view, template, mode, null, "-");
}
