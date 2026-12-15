import { LINE_MUTE, nope, oops } from "./shared.js";
// ---- /logs: Glagglepedia (Fandom) logs, newest first, optionally narrowed to one user ----
// uses MediaWiki's standard logevents api. set WIKI_URL in the worker's variables if the wiki lives somewhere else.
const WIKI_URL = "https://glagglepedia.fandom.com";
export const LOG_TYPES = [["Blocks", "block"], ["Deletions", "delete"], ["Moves", "move"], ["Protections", "protect"],
  ["Uploads", "upload"], ["New accounts", "newusers"], ["Rights changes", "rights"]];
const mdSafe = s => String(s ?? "").replace(/[\\*_`~|[\]<>]/g, c => "\\" + c).replace(/\s+/g, " ").trim();
export const wikiBase = env => (env?.WIKI_URL || WIKI_URL).replace(/\/$/, "");
export const logUrl = (wiki, title) => `${wiki}/wiki/${encodeURIComponent(String(title).replace(/ /g, "_")).replace(/%3A/gi, ":").replace(/%2F/gi, "/").replace(/\(/g, "%28").replace(/\)/g, "%29")}`;
function describeLog(e, wiki) {
  const p = e.params || {}, page = e.title ? `[${mdSafe(e.title)}](${logUrl(wiki, e.title)})` : "*(hidden)*";
  const who = e.userhidden ? "*(hidden)*" : `**${mdSafe(e.user)}**`;
  const what = {
    "block/block": `blocked ${page}${p.duration ? ` for ${mdSafe(p.duration)}` : ""}`,
    "block/reblock": `changed the block on ${page}${p.duration ? ` to ${mdSafe(p.duration)}` : ""}`,
    "block/unblock": `unblocked ${page}`,
    "delete/delete": `deleted ${page}`, "delete/restore": `restored ${page}`,
    "delete/event": "changed visibility of a log event", "delete/revision": `changed visibility of revisions on ${page}`,
    "move/move": `moved ${page}${p.target_title ? ` to [${mdSafe(p.target_title)}](${logUrl(wiki, p.target_title)})` : ""}`,
    "move/move_redir": `moved ${page}${p.target_title ? ` to [${mdSafe(p.target_title)}](${logUrl(wiki, p.target_title)})` : ""} over a redirect`,
    "protect/protect": `protected ${page}`, "protect/modify": `changed protection of ${page}`, "protect/unprotect": `unprotected ${page}`,
    "upload/upload": `uploaded ${page}`, "upload/overwrite": `uploaded a new version of ${page}`,
    "newusers/create": `created the account ${page}`, "newusers/create2": `created the account ${page}`, "newusers/autocreate": `account ${page} was created automatically`,
    "rights/rights": `changed the rights of ${page}${p.newgroups ? ` to ${p.newgroups.length ? mdSafe(p.newgroups.join(", ")) : "none"}` : ""}`
  }[`${e.type}/${e.action}`] || `${mdSafe(e.type)}/${mdSafe(e.action)} on ${page}`;
  const note = e.commenthidden || !e.comment ? "" : ` *(${mdSafe(e.comment).slice(0, 90)})*`;
  return `<t:${Math.floor(Date.parse(e.timestamp) / 1000)}:R> ${e.type === "newusers" ? what : `${who} ${what}`}${note}`;
}
export async function sendLogs(i, env) {
  const hook = `https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`;
  let data;
  try {
    const o = Object.fromEntries((i.data.options || []).map(x => [x.name, x.value])), wiki = (env.WIKI_URL || WIKI_URL).replace(/\/$/, "");
    const q = new URLSearchParams({ action: "query", list: "logevents", format: "json", formatversion: "2", lelimit: String(o.amount ?? 10),
      leprop: "title|type|user|timestamp|comment|details" });
    // wiki usernames use spaces and start with a capital letter
    const user = o.user?.trim().replace(/^@/, "").replace(/_/g, " ");
    if (user) q.set("leuser", user[0].toUpperCase() + user.slice(1));
    if (o.type) q.set("letype", o.type);
    if (o.page?.trim()) q.set("letitle", o.page.trim());
    const r = await fetch(`${wiki}/api.php?${q}`, { headers: { "User-Agent": "EnphosoBot (Discord bot for Glagglepedia)" } });
    if (!r.ok) throw new Error(`logs ${r.status}`);
    const j = await r.json();
    if (j.error) throw j.error.code === "baduser" || j.error.code === "invalidtitle" ? nope(`The wiki says no: ${j.error.info}`) : new Error(`${j.error.code}: ${j.error.info}`);
    const events = j.query?.logevents || [], what = LOG_TYPES.find(t => t[1] === o.type)?.[0];
    const title = user ? `Logs by ${user[0].toUpperCase() + user.slice(1)}${what ? ` · ${what}` : ""}` : `Recent logs${what ? ` · ${what}` : ""}`;
    data = { embeds: [{ title: title.slice(0, 256), url: `${wiki}/wiki/Special:Log${user ? "/" + encodeURIComponent(user.replace(/ /g, "_")) : ""}`, color: 16777215,
      description: (events.length ? events.map(e => describeLog(e, wiki)).join("\n") : "Nothing. Not a single log. Check the spelling, it's case-sensitive.").slice(0, 4000),
      footer: { text: "EnphosoBot • Glagglepedia logs" } }], allowed_mentions: { parse: [] } };
  } catch (e) {
    console.log(e.stack || e);
    data = { content: e.asked ? e.message : oops(LINE_MUTE, 9) };
  }
  await fetch(hook, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
}
