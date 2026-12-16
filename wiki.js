import { LINE_MUTE, nope, oops, where, withFiles } from "./shared.js";
import { LOG_TYPES, logUrl, sendLogs, wikiBase } from "./logs.js";
// ---- /glagglepedia: look things up on the real Glagglepedia (Fandom) ----
//   log  -> the old /logs system
//   page -> asks the wiki for the page, then shows a screenshot of it with buttons (scroll, zoom, light/dark, screen)
//   file -> same for a File: page, and the file itself comes along as a second message
// the wiki is asked through MediaWiki's api.php, the screenshot comes from Cloudflare Browser Rendering (same CF_ACCOUNT_ID / CF_API_TOKEN as /theme)

const UA = "EnphosoBot (Discord bot for Glagglepedia)";
const SCREENS = { d: { name: "Desktop", w: 1280, h: 900, dsf: 1 }, t: { name: "Tablet", w: 820, h: 1100, dsf: 1 }, m: { name: "Mobile", w: 430, h: 900, dsf: 2, mobile: true } };
const MOBILE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]; // zoom 1 is index 2
const STEP = 240; // the pixels Up and Down start with in their popup (about 10 lines of text)
const FILE_LIMIT = 9e6; // biggest file we upload to Discord as is
// empty boxes where ads would go (they leave a big blank gap), the cookie banner and the footer: hidden.
// and the article is forced visible, in case the wiki's own scripts (which we don't wait for) would normally reveal it
const HIDE = "#onetrust-consent-sdk,#onetrust-banner-sdk,.top-ads-container,.bottom-ads-container,.notifications-placeholder,.global-footer__bottom,"
  + "[id^=top_leaderboard],[id^=top_boxad],[id^=incontent_],[id^=bottom_leaderboard],[id^=div-gpt-ad],[class*=ad-slot],[class*=ad_slot],.adsbygoogle,.ad-slot-placeholder,.sticky-ad,.fandom-ad,.ad-unit,.gpt-ad{display:none!important;min-height:0!important;margin:0!important}*{content-visibility:visible!important}"
  + "#mw-content-text,.page-content,.mw-parser-output,.page__main{visibility:visible!important;opacity:1!important}";

export const GLAGGLEPEDIA = { name: "glagglepedia", description: "Look something up on the real Glagglepedia: logs, pages or files.", ...where,
  options: [
    { type: 3, name: "type", description: "What to look up", required: true, choices: [
      { name: "Log (the latest Glagglepedia logs)", value: "log" }, { name: "Page (a preview of a page)", value: "page" }, { name: "File (a preview, and the file itself)", value: "file" }] }] };

const hook = i => `https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}`;
const api = async (env, params) => {
  const r = await fetch(`${wikiBase(env)}/api.php?${new URLSearchParams({ format: "json", formatversion: "2", ...params })}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`wiki ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(`${j.error.code}: ${j.error.info}`);
  return j;
};

// ---- the slash command itself: every type asks for its details in a popup ----
export function glagglepediaCommand(i) {
  const o = Object.fromEntries((i.data.options || []).map(x => [x.name, x.value]));
  return modal(o.type);
}
const select = (id, label, options) => ({ type: 18, label, component: { type: 3, custom_id: id, required: true, min_values: 1, max_values: 1, options } });
const text = (id, label, extra = {}) => ({ type: 18, label, component: { type: 4, custom_id: id, style: 1, max_length: 200, ...extra } });
function modal(kind) {
  if (kind === "log") return Response.json({ type: 9, data: { custom_id: "gp:log", title: "Glagglepedia logs", components: [
    text("user", "User (optional)", { required: false, placeholder: "Only logs made by this user" }),
    select("kind", "Kind of log", [{ label: "All kinds", value: "all", default: true }, ...LOG_TYPES.map(([label, value]) => ({ label, value }))]),
    text("page", "Page (optional)", { required: false, placeholder: "Only logs about this page" }),
    select("amount", "How many", [{ label: "5", value: "5" }, { label: "10", value: "10", default: true }, { label: "15", value: "15" }])
  ] } });
  const file = kind === "file";
  return Response.json({ type: 9, data: {
    custom_id: `gp:${kind}`, title: file ? "Glagglepedia file" : "Glagglepedia page",
    components: [
      text("name", file ? "File name" : "Page name", { required: true, placeholder: file ? "File:Giggler.webp" : "wiki/Giggler" }),
      select("mode", "View mode", [{ label: "Light", value: "light", default: true }, { label: "Dark", value: "dark" }]),
      select("screen", "Screen", [{ label: "Desktop", value: "d", default: true }, { label: "Tablet", value: "t" }, { label: "Mobile", value: "m" }])
    ] } });
}
// the popup that asks how far to scroll
const pxModal = (dir, rest) => Response.json({ type: 9, data: { custom_id: `gs:${dir}:${rest}`, title: dir === "up" ? "Scroll up" : "Scroll down",
  components: [text("px", "How many pixels?", { required: true, value: String(STEP), placeholder: "1 to 5000", max_length: 4 })] } });

// ---- finding the page on the wiki ----
// "wiki/Giggler", "Giggler", "File:Giggler.webp" or a full link all work
export function cleanName(input, file) {
  let t = String(input || "").trim();
  try { const u = new URL(t); if (/\/wiki\//.test(u.pathname)) t = decodeURIComponent(u.pathname.split("/wiki/")[1]); } catch {}
  t = t.replace(/^\/?wiki\//i, "").replace(/_/g, " ").replace(/[#?].*$/, "").trim();
  if (file) t = "File:" + t.replace(/^(file|image):/i, "");
  return t;
}
async function lookup(env, input, file) {
  const title = cleanName(input, file);
  if (!title || title === "File:") throw nope(file ? "Tell me which file. Something like File:Giggler.webp." : "Tell me which page. Something like wiki/Giggler.");
  const props = file ? { prop: "info|imageinfo", iiprop: "url|size|mime|mediatype", iiurlwidth: "1600" } : { prop: "info|extracts|pageimages|revisions", exintro: "1", explaintext: "1", exchars: "700", piprop: "original", rvprop: "content", rvslots: "main", rvsection: "0" };
  const ask = t => api(env, { action: "query", titles: t, redirects: "1", inprop: "url", ...props });
  let page = (await ask(title)).query?.pages?.[0], guessed = false;
  if (!page || page.missing || page.invalid) {
    // not there: take the closest match the wiki's own search finds
    const found = (await api(env, { action: "query", list: "search", srsearch: title.replace(/^File:/i, ""), srlimit: "1", srnamespace: file ? "6" : "0" })).query?.search?.[0];
    if (!found) throw nope(`The wiki has no ${file ? "file" : "page"} called "${title}", and its search found nothing close either. Check the spelling.`);
    page = (await ask(found.title)).query?.pages?.[0];
    guessed = true;
    if (!page || page.missing) throw nope(`The wiki has no ${file ? "file" : "page"} called "${title}".`);
  }
  return { page, url: page.fullurl || logUrl(wikiBase(env), page.title), guessed, file };
}

// ---- the screenshot ----
// state: y = how far down (in page pixels at the current zoom), z = index in ZOOMS, m = "light" | "dark", s = screen key
// zoom works by making the browser window narrower and the pixel density higher, so the picture stays the same size but bigger and still sharp
const frame = st => { const sc = SCREENS[st.s], z = ZOOMS[st.z]; return { vw: Math.round(sc.w / z), vh: Math.round(sc.h / z), dsf: sc.dsf * z, sc }; };
async function browser(env, path, body, tries = 1, timeout = 18000) {
  let res;
  for (let n = 0; n < tries; n++) {
    res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/browser-rendering/${path}`, {
      method: "POST", headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
    if (res.status !== 429) break;
    // rate limited: wait as long as Cloudflare says (at most 15 s), then try again
    await new Promise(r => setTimeout(r, Math.min(15, Math.max(4, parseInt(res.headers.get("retry-after")) || 8)) * 1000));
  }
  return res;
}
const BLOCK = ["/doubleclick|googlesyndication|googletagservices|adservice|amazon-adsystem|criteo|taboola|outbrain|scorecardresearch|quantserve|moatads|pubmatic|rubiconproject|adnxs|casalemedia/i"];
const ok = r => r.ok && String(r.headers.get("content-type")).startsWith("image/");
const pageUrl = (url, st) => {
  const t = new URL(url), sc = SCREENS[st.s];
  t.searchParams.set("usetheme", st.m);
  t.searchParams.set("useskin", sc.mobile ? "fandommobile" : "fandomdesktop");
  return t.toString();
};
// the common part of every browser request. fandom pages load dozens of ad scripts and never finish loading, so we don't wait for "load",
// we don't fetch the ad/tracker stuff, and we wait for the article text itself instead
const request = (url, st) => {
  const { vw, vh, dsf, sc } = frame(st);
  return { url: pageUrl(url, st), viewport: { width: vw, height: vh, deviceScaleFactor: dsf, isMobile: !!sc.mobile, hasTouch: !!sc.mobile },
    ...(sc.mobile ? { userAgent: MOBILE_UA } : {}), gotoOptions: { waitUntil: "domcontentloaded", timeout: 15000 }, waitForTimeout: 3500,
    waitForSelector: { selector: "#mw-content-text .mw-parser-output", visible: true, timeout: 8000 }, addStyleTag: [{ content: HIDE + "html{scroll-behavior:auto!important}" }],
    // fandom loads pictures and boxes only when they scroll into view, which left blank gaps. so the browser first walks down the whole page (quickly),
    // turns every lazy picture on, and then goes back to the spot we want. if that spot is past the end it simply stops at the bottom
    addScriptTag: [{ content: `(async()=>{
      document.querySelectorAll('img[data-src]').forEach(i=>{i.src=i.dataset.src;i.removeAttribute('data-src');i.classList.remove('lazyload')});
      document.querySelectorAll('img[loading=lazy]').forEach(i=>{i.loading='eager'});
      const H=Math.min(document.documentElement.scrollHeight,14000);
      for(let p=0;p<H;p+=700){window.scrollTo(0,p);await new Promise(r=>setTimeout(r,70));}
      window.scrollTo(0,${Math.round(st.y)});
    })();` }],
    rejectRequestPattern: BLOCK, rejectResourceTypes: ["media", "websocket"] };
};
// the picture of the page at st.y. (measure: also ask how tall the whole page is, so scrolling can stop at the bottom)
async function shoot(env, url, st, measure) {
  const { vw, vh } = frame(st), base = request(url, st);
  const height = measure ? browser(env, "scrape", { ...request(url, { ...st, y: 0 }), elements: [{ selector: "body" }] }, 1, 20000)
    .then(async r => (r.ok ? (await r.json()).result?.[0]?.results?.[0]?.height : null)).catch(() => null) : Promise.resolve(null);
  // 1st try: scroll the browser and take what is on screen
  let res = await browser(env, "screenshot", { ...base, screenshotOptions: { type: "jpeg", quality: 85 } }, 1, 15000).catch(e => e);
  if (!(res instanceof Response) || !ok(res)) {
    const why = res instanceof Response ? `${res.status} ${(await res.text()).slice(0, 160)}` : String(res.message || res);
    console.log("screenshot failed:", why);
    // 2nd try: only the basics, cutting the spot out of the whole page instead
    const plain = await browser(env, "screenshot", { url: base.url, viewport: base.viewport, gotoOptions: base.gotoOptions,
      screenshotOptions: { type: "jpeg", quality: 85, captureBeyondViewport: true, ...(st.y ? { clip: { x: 0, y: st.y, width: vw, height: vh } } : {}) } }, 1, 10000).catch(e => e);
    if (!(plain instanceof Response) || !ok(plain)) throw Object.assign(new Error(`browser: ${why}`), { detail: (plain instanceof Response ? `${plain.status} ${(await plain.text()).slice(0, 150)}` : String(plain.message || plain)).replace(/\s+/g, " ") });
    res = plain;
  }
  const h = await height;
  return { blob: await res.blob(), total: Number.isFinite(h) && h > 0 ? Math.round(h) : 0 };
}
// just the infobox, as its own picture (null when the page has none or it can't be found)
async function infobox(env, url, st) {
  try {
    const { sc } = frame(st), base = request(url, { ...st, z: 2 });
    const res = await browser(env, "screenshot", { ...base, viewport: { ...base.viewport, deviceScaleFactor: sc.dsf * 1.5 }, selector: "aside.portable-infobox",
      waitForSelector: { selector: "aside.portable-infobox", visible: true, timeout: 8000 }, screenshotOptions: { type: "jpeg", quality: 88 } }, 1, 22000);
    return ok(res) ? await res.blob() : null;
  } catch (e) { console.log("infobox:", e.message); return null; }
}
const hasInfobox = page => /\{\{\s*infobox|<infobox/i.test(page.revisions?.[0]?.slots?.main?.content || "");

// discord only lets the bot work ~30s after answering, so a slow browser must never run past that: give up at 25s
const within = (p, ms = 25000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("browser too slow")), ms))]);

// ---- the message and its buttons ----
// every button carries the view it leads to, so nothing has to be stored: gv:<button>:<y>:<zoom>:<mode>:<screen>:<page height, 0 = not measured yet>
const idRest = st => `${Math.round(st.y)}:${st.z}:${st.m === "dark" ? "d" : "l"}:${st.s}:${st.h || 0}`;
const id = (b, st) => `gv:${b}:${idRest(st)}`;
function buttons(st) {
  const { vh } = frame(st), jump = Math.round(vh * 0.8), last = st.h ? Math.max(0, st.h - vh) : Infinity;
  const at = (y, z = st.z) => ({ ...st, y: Math.max(0, Math.min(last, Math.round(y))), z });
  const zoomTo = z => ({ ...at(st.y * ZOOMS[z] / ZOOMS[st.z], z), h: 0 }); // stays on roughly the same spot; the page may get taller or shorter, so it is measured again
  const b = (label, key, to, style = 2, off = false) => ({ type: 2, style, label, custom_id: id(key, to), disabled: off });
  const nextScreen = { ...st, y: 0, h: 0, s: { d: "t", t: "m", m: "d" }[st.s] };
  return [
    { type: 1, components: [b("Top", "top", at(0), 2, st.y <= 0), b("Up", "up", st, 1, st.y <= 0), b("Down", "down", st, 1, st.y >= last), b("Bottom", "bottom", at(last === Infinity ? st.y + jump * 5 : last), 2, st.y >= last)] },
    { type: 1, components: [b("Zoom out", "zout", zoomTo(Math.max(0, st.z - 1)), 2, st.z <= 0), b("Zoom in", "zin", zoomTo(Math.min(ZOOMS.length - 1, st.z + 1)), 2, st.z >= ZOOMS.length - 1),
      b("Reset", "reset", { ...st, y: 0, z: 2, h: 0 }), b(SCREENS[nextScreen.s].name, "screen", nextScreen)] }
  ];
}
// found: the page. shot: the picture (or null). info: "new" (a new infobox picture comes with this message), an existing attachment's id to keep, or null
function message(found, st, shot, file, info) {
  const e = { title: found.page.title.slice(0, 256), url: found.url, color: 16777215, footer: { text: `${SCREENS[st.s].name} · ${st.m === "dark" ? "Dark" : "Light"} · zoom ${Math.round(ZOOMS[st.z] * 100)}% · scrolled ${Math.round(st.y)}px${st.h ? ` of ${st.h}` : ""} • Glagglepedia` } };
  const embeds = [e], attachments = [];
  if (info) { // an existing attachment is kept by its id, a new one is numbered by its position in the upload
    attachments.push({ id: info === "new" ? 1 : info, ...(info === "new" ? { filename: "infobox.jpg" } : {}) });
    embeds.push({ url: found.url, image: { url: "attachment://infobox.jpg" } }); // embeds with the same link are shown together
  }
  if (shot) { e.image = { url: `attachment://${file}` }; attachments.unshift({ id: 0, filename: file }); }
  else { // no browser available: the wiki's own summary and picture
    const text = found.page.extract, img = found.page.original?.source || found.page.imageinfo?.[0]?.thumburl;
    if (text) e.description = text.slice(0, 900);
    if (img) e.image = { url: img };
  }
  return { content: found.guessed ? `-# I couldn't find that exactly, so this is the closest match.` : "", embeds, allowed_mentions: { parse: [] },
    components: shot ? buttons(st) : [], attachments };
}
const patch = (i, payload, files = []) => fetch(`${hook(i)}/messages/@original`, { method: "PATCH", body: withFiles(payload, files) });
const fileName = () => `preview-${Math.random().toString(36).slice(2, 8)}.jpg`; // a new name every time, so discord never shows the old picture

// submitted a popup: logs, or find the page, show it, and (files) send the file itself
export async function sendWiki(i, env) {
  const kind = i.data.custom_id.split(":")[1], file = kind === "file";
  try {
    const f = Object.fromEntries(i.data.components.map(r => { const c = r.component ?? r.components[0]; return [c.custom_id, c.value ?? c.values?.[0]]; }));
    if (kind === "log") { // the old log system, fed the options it always takes
      const options = [["user", f.user?.trim()], ["type", f.kind === "all" ? "" : f.kind], ["page", f.page?.trim()], ["amount", parseInt(f.amount) || 10]].filter(([, v]) => v).map(([name, value]) => ({ name, value }));
      return await sendLogs({ ...i, data: { ...i.data, options } }, env);
    }
    const found = await lookup(env, f.name, file);
    if (file && !found.page.imageinfo?.[0]?.url) throw nope(`${found.page.title} exists, but it isn't an uploaded file.`);
    const st = { y: 0, z: 2, m: f.mode === "dark" ? "dark" : "light", s: SCREENS[f.screen] ? f.screen : "d", h: 0 };
    let shot = null, info = null, code = null, detail = "";
    if (env.CF_ACCOUNT_ID && env.CF_API_TOKEN) {
      try {
        const wantInfo = !file && hasInfobox(found.page);
        const [main, box] = await within(Promise.all([shoot(env, found.url, st, true), wantInfo ? infobox(env, found.url, st) : null]));
        shot = main.blob; st.h = main.total; info = box; snap(st);
      } catch (e) { console.log(e.stack || e); code = 10; detail = e.detail || e.message; }
    } else code = 11;
    const name = fileName(), payload = message(found, st, shot, name, info ? "new" : null);
    if (code) payload.content = [payload.content, oops("The screenshot didn't work out, so here is what the wiki itself says.", code) + (detail ? `\n-# ${String(detail).replace(/\s+/g, " ").slice(0, 200)}` : "")].filter(Boolean).join("\n");
    const files = shot ? [[shot, name], ...(info ? [[info, "infobox.jpg"]] : [])] : [];
    const sent = await patch(i, payload, files);
    if (!sent.ok) throw new Error(`upload ${sent.status} ${(await sent.text()).slice(0, 150)}`);
    if (file) await sendFile(i, found);
  } catch (e) { await fail(i, e, kind === "log" ? 6 : file ? 12 : 9); }
}

// snap: a view that is too far down (or zoomed beyond the limits) is pulled back to the nearest place that exists
const snap = st => {
  st.z = Math.max(0, Math.min(ZOOMS.length - 1, st.z));
  if (st.h) st.y = Math.max(0, Math.min(st.y, st.h - frame(st).vh));
  st.y = Math.max(0, st.y);
};

// the file itself, as its own message. too big? ask the wiki for a big, sharp copy instead of a blurry one, else just link it
async function sendFile(i, found) {
  const info = found.page.imageinfo[0], name = String(found.page.title).replace(/^File:/i, "").replace(/[^\w.\- ]/g, "_");
  const tries = info.size <= FILE_LIMIT ? [[info.url, name]] : [];
  if (info.thumburl && /image\//.test(info.mime) && info.mime !== "image/gif" && info.mime !== "image/svg+xml") {
    const ext = name.replace(/\.[^.]*$/, "");
    for (const w of [3000, 2400, 1800, 1400]) tries.push([info.thumburl.replace(/scale-to-width-down\/\d+/, `scale-to-width-down/${w}`).replace(/\/\d+px-/, `/${w}px-`), `${ext}.${info.mime === "image/png" ? "png" : "jpg"}`]);
  }
  for (const [url, filename] of tries) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) continue;
      const blob = await r.blob();
      if (blob.size > FILE_LIMIT) continue;
      const sent = await fetch(hook(i), { method: "POST", body: withFiles({ content: `-# ${found.page.title}${info.size > FILE_LIMIT ? " (shrunk a little to fit in Discord)" : ""}`, allowed_mentions: { parse: [] } }, [[blob, filename]]) });
      if (sent.ok) return;
    } catch (e) { console.log(e.stack || e); }
  }
  await fetch(hook(i), { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: `That file is too big to send here, so here is the link: ${info.url}`, allowed_mentions: { parse: [] } }) });
}

// pressed a button (or sent the scroll popup): same page, new view
export async function moveWiki(i, env) {
  try {
    const parts = i.data.custom_id.split(":"), e = i.message?.embeds?.[0];
    if (!e?.url) throw nope("I lost track of which page this was. Run the command again.");
    const [key, y, z, m, s, h] = parts.slice(1), scroll = parts[0] === "gs";
    const st = { y: +y || 0, z: ZOOMS[+z] ? +z : 2, m: m === "d" ? "dark" : "light", s: SCREENS[s] ? s : "d", h: +h || 0 };
    if (scroll) { // the popup said how many pixels
      const px = Math.max(1, Math.min(5000, parseInt(i.data.components?.[0]?.component?.value ?? i.data.components?.[0]?.components?.[0]?.value) || STEP));
      const last = st.h ? Math.max(0, st.h - frame(st).vh) : Infinity;
      st.y = Math.max(0, Math.min(last, st.y + (key === "up" ? -px : px)));
    }
    // the infobox picture is made again only when the screen size changes. otherwise the one already on the message stays
    const old = i.message.attachments?.find(a => /^infobox/.test(a.filename)), redo = key === "screen" && old;
    const [main, box] = await within(Promise.all([shoot(env, e.url, st, !st.h), redo ? infobox(env, e.url, st) : null]));
    st.h = main.total || st.h;
    snap(st); // went too far? the browser already stopped at the bottom, now the buttons agree with it
    const found = { page: { title: e.title }, url: e.url, guessed: false };
    const name = fileName(), payload = message(found, st, main.blob, name, box ? "new" : old ? old.id : null);
    payload.content = "";
    const sent = await patch(i, payload, [[main.blob, name], ...(box ? [[box, "infobox.jpg"]] : [])]);
    if (!sent.ok) throw new Error(`upload ${sent.status} ${(await sent.text()).slice(0, 150)}`);
  } catch (e) {
    // the message stays as it is, and only the person who pressed sees what went wrong
    console.log(e.stack || e);
    await fetch(hook(i), { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ flags: 64, content: e.asked ? e.message : oops("The browser fell asleep on me. Try the button again in a moment.", 13) }) });
  }
}
export { pxModal };

async function fail(i, e, code) {
  console.log(e.stack || e);
  await fetch(`${hook(i)}/messages/@original`, { method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: e.asked ? e.message : oops(LINE_MUTE, code), embeds: [], components: [], attachments: [] }) });
}
