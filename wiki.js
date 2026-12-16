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
const LINES = 10; // one press of Up or Down moves about this many lines of text (a line is ~24 px)
const FILE_LIMIT = 9e6; // biggest file we upload to Discord as is
// empty boxes where ads would go (they leave a big blank gap), the cookie banner and the footer: hidden.
// and the article is forced visible, in case the wiki's own scripts (which we don't wait for) would normally reveal it
const HIDE = "#onetrust-consent-sdk,#onetrust-banner-sdk,.top-ads-container,.bottom-ads-container,.notifications-placeholder,.global-footer__bottom,"
  + "[id^=top_leaderboard],[id^=top_boxad],[id^=incontent_],[id^=bottom_leaderboard],[class*=ad-slot],.adsbygoogle,.ad-slot-placeholder{display:none!important}"
  + "#mw-content-text,.page-content,.mw-parser-output,.page__main{visibility:visible!important;opacity:1!important}";

export const GLAGGLEPEDIA = { name: "glagglepedia", description: "Look something up on the real Glagglepedia: logs, pages or files.", ...where,
  options: [
    { type: 3, name: "type", description: "What to look up", required: true, choices: [
      { name: "Log (the latest Glagglepedia logs)", value: "log" }, { name: "Page (a preview of a page)", value: "page" }, { name: "File (a preview, and the file itself)", value: "file" }] },
    { type: 3, name: "name", description: "Page or file name to start with. For logs: only logs about this page", max_length: 200 },
    { type: 3, name: "user", description: "Logs only: show logs made by this user" },
    { type: 3, name: "filter", description: "Logs only: show one kind of log", choices: LOG_TYPES.map(([name, value]) => ({ name, value })) },
    { type: 4, name: "amount", description: "Logs only: how many logs to show, 1 to 15 (default 10)", min_value: 1, max_value: 15 }] };

const hook = i => `https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}`;
const api = async (env, params) => {
  const r = await fetch(`${wikiBase(env)}/api.php?${new URLSearchParams({ format: "json", formatversion: "2", ...params })}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`wiki ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(`${j.error.code}: ${j.error.info}`);
  return j;
};

// ---- the slash command itself ----
export function glagglepediaCommand(i, env, ctx) {
  const o = Object.fromEntries((i.data.options || []).map(x => [x.name, x.value]));
  if (o.type === "log") {
    // the old log system, fed the same options /logs takes
    const options = [["user", o.user], ["type", o.filter], ["page", o.name], ["amount", o.amount]].filter(([, v]) => v !== undefined).map(([name, value]) => ({ name, value }));
    ctx.waitUntil(sendLogs({ ...i, data: { ...i.data, options } }, env));
    return Response.json({ type: 5 });
  }
  return modal(o.type, o.name);
}
const select = (id, label, options) => ({ type: 18, label, component: { type: 3, custom_id: id, required: true, min_values: 1, max_values: 1, options } });
function modal(kind, name) {
  const file = kind === "file";
  return Response.json({ type: 9, data: {
    custom_id: `gp:${kind}`, title: file ? "Glagglepedia file" : "Glagglepedia page",
    components: [
      { type: 18, label: file ? "File name" : "Page name", component: { type: 4, custom_id: "name", style: 1, max_length: 200, required: true,
        placeholder: file ? "File:Giggler.webp" : "wiki/Giggler", ...(name ? { value: name } : {}) } },
      select("mode", "View mode", [{ label: "Light", value: "light", default: true }, { label: "Dark", value: "dark" }]),
      select("screen", "Screen", [{ label: "Desktop", value: "d", default: true }, { label: "Tablet", value: "t" }, { label: "Mobile", value: "m" }])
    ] } });
}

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
  const props = file ? { prop: "info|imageinfo", iiprop: "url|size|mime|mediatype", iiurlwidth: "1600" } : { prop: "info|extracts|pageimages", exintro: "1", explaintext: "1", exchars: "700", piprop: "original" };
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
async function shoot(env, url, st) {
  const { vw, vh, dsf, sc } = frame(st);
  const target = new URL(url);
  target.searchParams.set("usetheme", st.m);
  target.searchParams.set("useskin", sc.mobile ? "fandommobile" : "fandomdesktop");
  // fandom pages load dozens of ad and tracking scripts and never finish loading, so: don't wait for "load", and don't fetch the ad/tracker stuff at all
  const body = { url: target.toString(), viewport: { width: vw, height: vh, deviceScaleFactor: dsf, isMobile: !!sc.mobile, hasTouch: !!sc.mobile },
    ...(sc.mobile ? { userAgent: MOBILE_UA } : {}), gotoOptions: { waitUntil: "domcontentloaded", timeout: 15000 }, waitForTimeout: 2000, waitForSelector: { selector: "#mw-content-text .mw-parser-output", visible: true, timeout: 8000 }, addStyleTag: [{ content: HIDE }],
    rejectRequestPattern: BLOCK, rejectResourceTypes: ["media", "websocket"],
    screenshotOptions: { type: "jpeg", quality: 85, captureBeyondViewport: true, clip: { x: 0, y: st.y, width: vw, height: vh } } };
  const ok = r => r.ok && String(r.headers.get("content-type")).startsWith("image/");
  let res = await browser(env, "screenshot", body, 1, 22000);
  if (!ok(res)) {
    const why = `${res.status} ${(await res.text()).slice(0, 160)}`;
    console.log("screenshot failed:", why);
    // some option may have been refused: try again with only the basics
    const plain = await browser(env, "screenshot", { url: target.toString(), viewport: body.viewport, gotoOptions: body.gotoOptions, screenshotOptions: { type: "jpeg", quality: 85 } }, 1, 12000);
    if (!ok(plain)) throw Object.assign(new Error(`browser: ${why}`), { detail: `${plain.status} ${(await plain.text()).slice(0, 150)}`.replace(/\s+/g, " ") });
    res = plain;
  }
  return { blob: await res.blob(), total: null };
}

// discord only lets the bot work ~30s after answering, so a slow browser must never run past that: give up at 25s
const within = (p, ms = 25000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("browser too slow")), ms))]);

// ---- the message and its buttons ----
// every button carries the view it leads to, so nothing has to be stored: gv:<button>:<y>:<zoom>:<mode>:<screen>
const id = (b, st) => `gv:${b}:${Math.round(st.y)}:${st.z}:${st.m === "dark" ? "d" : "l"}:${st.s}`;
function buttons(st, total) {
  const { vh } = frame(st), step = LINES * 24, jump = Math.round(vh * 0.8), last = total ? Math.max(0, total - vh) : Infinity;
  const at = (y, z = st.z) => ({ ...st, y: Math.max(0, Math.min(last, Math.round(y))), z });
  const zoomTo = z => { const r = ZOOMS[z] / ZOOMS[st.z]; return at(st.y * r, z); }; // stays on roughly the same spot
  const b = (label, key, to, style = 2, off = false) => ({ type: 2, style, label, custom_id: id(key, to), disabled: off });
  const modeTo = { ...st, m: st.m === "dark" ? "light" : "dark" }, nextScreen = { ...st, y: 0, s: { d: "t", t: "m", m: "d" }[st.s] };
  return [
    { type: 1, components: [b("⏫ Top", "top", at(0), 2, st.y <= 0), b("⬆ Up", "up", at(st.y - step), 1, st.y <= 0), b("⬇ Down", "down", at(st.y + step), 1, st.y >= last), b("⏬ Bottom", "bottom", at(last === Infinity ? st.y + jump * 5 : last), 2, st.y >= last)] },
    { type: 1, components: [b("➖ Zoom out", "zout", zoomTo(Math.max(0, st.z - 1)), 2, st.z <= 0), b("➕ Zoom in", "zin", zoomTo(Math.min(ZOOMS.length - 1, st.z + 1)), 2, st.z >= ZOOMS.length - 1),
      b("🔄 Reset", "reset", { ...st, y: 0, z: 2 }), b(st.m === "dark" ? "☀ Light" : "🌙 Dark", "mode", modeTo), b(`📱 ${SCREENS[nextScreen.s].name}`, "screen", nextScreen)] }
  ];
}
function message(found, st, total, shot) {
  const e = { title: found.page.title.slice(0, 256), url: found.url, color: 16777215, footer: { text: `${SCREENS[st.s].name} · ${st.m === "dark" ? "Dark" : "Light"} · zoom ${Math.round(ZOOMS[st.z] * 100)}% · scrolled ${Math.round(st.y)}px${total ? ` of ${total}` : ""} • Glagglepedia` } };
  if (shot) e.image = { url: "attachment://preview.jpg" };
  else { // no browser available: the wiki's own summary and picture
    const text = found.page.extract, img = found.page.original?.source || found.page.imageinfo?.[0]?.thumburl;
    if (text) e.description = text.slice(0, 900);
    if (img) e.image = { url: img };
  }
  return { content: found.guessed ? `-# I couldn't find that exactly, so this is the closest match.` : "", embeds: [e], allowed_mentions: { parse: [] },
    components: shot ? buttons(st, total) : [], ...(shot ? { attachments: [{ id: 0, filename: "preview.jpg" }] } : {}) };
}
const patch = (i, payload, files = []) => fetch(`${hook(i)}/messages/@original`, { method: "PATCH", body: withFiles(payload, files) });

// submitted the popup: find the page, show it, and (files) send the file itself
export async function sendWiki(i, env) {
  const kind = i.data.custom_id.split(":")[1], file = kind === "file";
  try {
    const f = Object.fromEntries(i.data.components.map(r => { const c = r.component ?? r.components[0]; return [c.custom_id, c.value ?? c.values?.[0]]; }));
    const found = await lookup(env, f.name, file);
    if (file && !found.page.imageinfo?.[0]?.url) throw nope(`${found.page.title} exists, but it isn't an uploaded file.`);
    const st = { y: 0, z: 2, m: f.mode === "dark" ? "dark" : "light", s: SCREENS[f.screen] ? f.screen : "d" };
    let shot = null, total = null, code = null, detail = "";
    if (env.CF_ACCOUNT_ID && env.CF_API_TOKEN) {
      try { ({ blob: shot, total } = await within(shoot(env, found.url, st))); } catch (e) { console.log(e.stack || e); code = 10; detail = e.detail || e.message; }
    } else code = 11;
    const payload = message(found, st, total, shot);
    if (code) payload.content = [payload.content, oops("The screenshot didn't work out, so here is what the wiki itself says.", code) + (detail ? `\n-# ${String(detail).replace(/\s+/g, " ").slice(0, 200)}` : "")].filter(Boolean).join("\n");
    const sent = await patch(i, payload, shot ? [[shot, "preview.jpg"]] : []);
    if (!sent.ok) throw new Error(`upload ${sent.status} ${(await sent.text()).slice(0, 150)}`);
    if (file) await sendFile(i, found);
  } catch (e) { await fail(i, e, file ? 12 : 9); }
}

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

// pressed a button: same page, new view
export async function moveWiki(i, env) {
  try {
    const [, , y, z, m, s] = i.data.custom_id.split(":"), e = i.message?.embeds?.[0];
    if (!e?.url) throw nope("I lost track of which page this was. Run the command again.");
    const st = { y: +y || 0, z: ZOOMS[+z] ? +z : 2, m: m === "d" ? "dark" : "light", s: SCREENS[s] ? s : "d" };
    const { blob, total } = await within(shoot(env, e.url, st));
    const found = { page: { title: e.title }, url: e.url, guessed: false };
    const payload = message(found, st, total, blob);
    payload.content = "";
    const sent = await patch(i, payload, [[blob, "preview.jpg"]]);
    if (!sent.ok) throw new Error(`upload ${sent.status} ${(await sent.text()).slice(0, 150)}`);
  } catch (e) {
    // keep the message as it is and say what went wrong in the channel, where everyone can see it
    console.log(e.stack || e);
    await fetch(hook(i), { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: e.asked ? e.message : oops("The browser fell asleep on me. Try the button again in a moment.", 13) }) });
  }
}

async function fail(i, e, code) {
  console.log(e.stack || e);
  await fetch(`${hook(i)}/messages/@original`, { method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: e.asked ? e.message : oops(LINE_MUTE, code), embeds: [], components: [], attachments: [] }) });
}
