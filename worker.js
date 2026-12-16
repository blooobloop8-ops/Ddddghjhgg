import { HELP, HELP_IMAGE, LINE_GONE, deliver, hex, input, oops, sayOptions, text, where, withFiles } from "./shared.js";
import { LOG_TYPES, sendLogs } from "./logs.js";
import { broadcast, clean, loadAssets, sendFact, sendMedia, sendQuote, sendSpeech } from "./media.js";
import { readAttachment, readCssFile, sendTheme, themeCommand, themeForm } from "./themes.js";
import { GLAGGLEPEDIA, glagglepediaCommand, moveWiki, pxModal, sendWiki } from "./wiki.js";
import { ANIM_COMMANDS, ANIM_GROUP, flattenAnim, groupAnims, sendAnimation } from "./anim.js";
export default {
  async fetch(req, env, ctx) {
    if (new URL(req.url).pathname === "/register") {
      const r = await fetch(`https://discord.com/api/v10/applications/${env.APP_ID}/commands`, {
        method: "PUT",
        headers: { Authorization: `Bot ${env.BOT_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify(groupAnims([
          { name: "say", description: "Force me to speak, this is really fun.", ...where, options: sayOptions },
          { name: "Reply", type: 3, ...where },
          { name: "Quote", type: 3, ...where },
          { name: "glagglelandmassacre", description: "Sends a randomized set of medias related to the Glaggleland Massacre, good times.", ...where },
          { name: "speechbox", description: "Express how you feel, using texts, images, gifs or even videos.", ...where,
            options: [{ type: 3, name: "text", description: "What the speechbox will say", max_length: 200 },
              { type: 11, name: "attachment", description: "A picture, gif or video to put in the speechbox" }] },
          { name: "bounce", description: "Makes a media of yours bounce up and down, entertaining.", ...where,
            options: [{ type: 11, name: "attachment", description: "The picture, gif or video to bounce", required: true },
              { type: 4, name: "height", description: "How high it bounces, as a % of its height (default 33)", min_value: 1, max_value: 100 },
              { type: 5, name: "spin", description: "Make it spin while it bounces" }, { type: 4, name: "speed", description: "How fast it goes, 1 to 10 (default 5)", min_value: 1, max_value: 10 },
              { type: 4, name: "squish", description: "Squash it flat when it lands, 1 to 10 (off by default)", min_value: 1, max_value: 10 }] },
          { name: "slide", description: "Makes a media of yours slide past, funny.", ...where,
            options: [{ type: 11, name: "attachment", description: "The picture, gif or video to slide", required: true }, { type: 4, name: "speed", description: "How fast it goes, 1 to 10 (default 5)", min_value: 1, max_value: 10 },
              { type: 5, name: "spin", description: "Make it roll along like a wheel" }] },
          { name: "spin", description: "Makes a media of yours spin round and round, dizzying.", ...where,
            options: [{ type: 11, name: "attachment", description: "The picture, gif or video to spin", required: true }, { type: 4, name: "speed", description: "How fast it goes, 1 to 10 (default 5)", min_value: 1, max_value: 10 },
              { type: 3, name: "direction", description: "Which way it spins (default clockwise)", choices: [{ name: "Clockwise", value: "cw" }, { name: "Counterclockwise", value: "ccw" }] }] },
          { name: "shake", description: "Makes a media of yours shake like it's terrified, hilarious.", ...where,
            options: [{ type: 11, name: "attachment", description: "The picture, gif or video to shake", required: true },
              { type: 4, name: "intensity", description: "How violently it shakes, 1 to 10 (default 5)", min_value: 1, max_value: 10 }, { type: 4, name: "speed", description: "How fast it goes, 1 to 10 (default 5)", min_value: 1, max_value: 10 }] },
          { name: "pulse", description: "Makes a media of yours pulse like a heartbeat, unsettling.", ...where,
            options: [{ type: 11, name: "attachment", description: "The picture, gif or video to pulse", required: true },
              { type: 4, name: "strength", description: "How hard it throbs, 1 to 10 (default 5)", min_value: 1, max_value: 10 }, { type: 4, name: "speed", description: "How fast it goes, 1 to 10 (default 5)", min_value: 1, max_value: 10 }] },
          ...ANIM_COMMANDS,
          { name: "logs", description: "Shows the latest Glagglepedia logs, or search the logs of one user.", ...where,
            options: [{ type: 3, name: "user", description: "Only show logs made by this user" },
              { type: 3, name: "type", description: "Only show one kind of log", choices: LOG_TYPES.map(([name, value]) => ({ name, value })) },
              { type: 3, name: "page", description: "Only show logs about this page", max_length: 200 },
              { type: 4, name: "amount", description: "How many logs to show, 1 to 15 (default 10)", min_value: 1, max_value: 15 }] },
          GLAGGLEPEDIA,
          { name: "help", description: "Begging for help? How pathetic.", ...where },
          { name: "funfact", description: "Gives you a fun fact about us, you probably know that already.", ...where,
            options: [{ type: 3, name: "name", description: "Which of us you wish to hear about", required: true,
              choices: [{"name": "Enphosian", "value": "enphosian"}, {"name": "Risio", "value": "risio"}, {"name": "Mimic", "value": "mimic"}, {"name": "Damillions", "value": "damillions"}, {"name": "Enphoso", "value": "enphoso"}] }] },
          { name: "theme", description: "Creates a .css theme for Glagglepedia, our technology is advanced! Of course.", ...where,
            options: [
              { type: 3, name: "type", description: "Where your theme will go", required: true, choices: [
                { name: "Personal CSS", value: "personal" }, { name: "MediaWiki CSS", value: "mediawiki" },
                { name: "Convert MediaWiki CSS to Personal CSS", value: "convert" }] },
              { type: 11, name: "css", description: "Feed me a file of your own. I keep every last bit of it, fonts included" },
              { type: 3, name: "page", description: "Which page I should show off", choices: [{ name: "Main page", value: "main" }, { name: "Character or species page", value: "character" }] },
              { type: 3, name: "mode", description: "Light or dark, you choose how it looks", choices: [{ name: "Light", value: "light" }, { name: "Dark", value: "dark" }] },
              { type: 3, name: "theme_template", description: "Start from one of our theme templates", choices: [{ name: "Enphosic Theme", value: "enphosic" }, { name: "Frowntown", value: "frowntown" }] }] },
          { name: "broadcast", description: "Broadcast a text on the Enphosoweb.", ...where, options: text("text") }
        ]))
      });
      return new Response(await r.text(), { status: r.status });
    }
    if (req.method !== "POST") return new Response("OK");

    const body = await req.text();
    const sig = req.headers.get("x-signature-ed25519");
    const time = req.headers.get("x-signature-timestamp");
    const key = await crypto.subtle.importKey("raw", hex(env.PUBLIC_KEY), { name: "Ed25519" }, false, ["verify"]);
    const valid = sig && time && await crypto.subtle.verify("Ed25519", key, hex(sig), new TextEncoder().encode(time + body));
    if (!valid) return new Response("Bad signature", { status: 401 });

    const i = JSON.parse(body);
    if (i.type === 1) return Response.json({ type: 1 });
    const send = (content, users = []) =>
      Response.json({ type: 4, data: { content, allowed_mentions: { parse: [], users } } });

    const user = i.member?.user ?? i.user;
    if (user.id !== env.OWNER_ID)
      return Response.json({ type: 4, data: { content: "Do you think we wouldn't know that you're a glaggle? Helpless.", flags: 64 } });

    if (i.type === 2 && i.data.name === "Reply") {
      const m = i.data.resolved.messages[i.data.target_id];
      return Response.json({ type: 9, data: {
        custom_id: `r:${i.guild_id ?? "@me"}:${i.channel_id}:${m.id}:${m.author.id}`,
        title: "Reply",
        components: [
          input("quote", "Quoted message", 150, (clean(m.content) || "(attachment)").slice(0, 150)),
          input("text", "Your reply", 1500, undefined, false),
          { type: 18, label: "Attachments", component: { type: 19, custom_id: "files", min_values: 0, max_values: 5, required: false } }
        ]
      }});
    }
    if (i.type === 3 && i.data.custom_id.startsWith("gv:")) {
      const [, key, ...rest] = i.data.custom_id.split(":");
      if (key === "up" || key === "down") return pxModal(key, rest.join(":")); // asks how many pixels first
      ctx.waitUntil(moveWiki(i, env));
      return Response.json({ type: 6 });
    }
    if (i.type === 5 && i.data.custom_id.startsWith("gs:")) {
      ctx.waitUntil(moveWiki(i, env));
      return Response.json({ type: 6 });
    }
    if (i.type === 5 && i.data.custom_id.startsWith("gp:")) {
      ctx.waitUntil(sendWiki(i, env));
      return Response.json({ type: 5 });
    }
    if (i.type === 2 && i.data.name === "glagglepedia") return glagglepediaCommand(i, env, ctx);
    if (i.type === 3 && i.data.custom_id.startsWith("themego:")) {
      const [, type, view, template, mode] = i.data.custom_id.split(":");
      try {
        const text = await readAttachment(i.message?.attachments?.[0]);
        if (!text) throw new Error("your file is missing from that message");
        return themeForm(type, view, template, mode, readCssFile(text), "m");
      } catch (e) {
        return Response.json({ type: 4, data: { content: oops(LINE_GONE, 3), flags: 64 } });
      }
    }
    if (i.type === 5 && i.data.custom_id.startsWith("theme:")) {
      ctx.waitUntil(sendTheme(i, env));
      return Response.json({ type: 5 });
    }
    if (i.type === 5) {
      const [, g, c, m, u] = i.data.custom_id.split(":");
      const v = Object.fromEntries(i.data.components.map(r => {
        const field = r.component ?? r.components[0];
        return [field.custom_id, field.value ?? field.values];
      }));
      const files = (v.files || []).map(id => i.data.resolved.attachments[id]);
      const quoted = (clean(v.quote.replace(/^\s*(>+\s*)+/gm, "")) || "(attachment)").split("\n").map(l => `> ${l}`).join("\n");
      const reply = `> [Reply to](<https://discord.com/channels/${g}/${c}/${m}>): <@${u}>\n${quoted}\n${v.text || ""}`;
      if (!files.length) return send(reply, [u]);
      ctx.waitUntil(deliver(i, reply, [u], files));
      return Response.json({ type: 5 });
    }
    if (i.type === 2 && i.data.name === "Quote") {
      ctx.waitUntil(sendQuote(i, env));
      return Response.json({ type: 5 });
    }
    if (i.data.name === "funfact") {
      ctx.waitUntil(sendFact(i, env));
      return Response.json({ type: 5 });
    }
    if (i.data.name === "theme") return themeCommand(i, env, ctx);
    if (i.data.name === "help") {
      return Response.json({ type: 4, data: {
        embeds: [{ ...HELP, image: { url: env.HELP_IMAGE || HELP_IMAGE } }], allowed_mentions: { parse: [] } } });
    }
    if (i.data.name === "logs") {
      ctx.waitUntil(sendLogs(i, env));
      return Response.json({ type: 5 });
    }
    if (i.data.name === ANIM_GROUP && i.data.options?.[0]) {
      ctx.waitUntil(sendAnimation(flattenAnim(i), env));
      return Response.json({ type: 5 });
    }
    if (i.data.name === "speechbox") {
      ctx.waitUntil(sendSpeech(i, env));
      return Response.json({ type: 5 });
    }
    if (i.data.name === "glagglelandmassacre") {
      ctx.waitUntil(sendMedia(i));
      return Response.json({ type: 5 });
    }
    if (i.data.name === "broadcast") {
      await loadAssets(env);
      const image = await broadcast(i.data.options[0].value);
      return new Response(withFiles({ type: 4, data: { allowed_mentions: { parse: [] } } },
        [[image, "broadcast.png"]]));
    }
    const options = Object.fromEntries((i.data.options || []).map(o => [o.name, o.value]));
    if (options.file) {
      ctx.waitUntil(deliver(i, options.message, [], [i.data.resolved.attachments[options.file]]));
      return Response.json({ type: 5 });
    }
    return options.message ? send(options.message) :
      Response.json({ type: 4, data: { content: "You summoned me for NOTHING? Give me a message or a file to say.", flags: 64 } });
  }
};
