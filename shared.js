export const hex = h => new Uint8Array(h.match(/../g).map(b => parseInt(b, 16)));
// what the bot says when something breaks, with an error code underneath (details go to the logs)
export const LINE_THEME = "The theme.. um. Hey, let's not talk about it.";
export const LINE_GONE = "Wow, it evaporated.. Not my fault.";
export const LINE_MUTE = "I don't have the capability to express anything at the current moment.";
export const oops = (line, ...codes) => `${line}\n-# errorcode ${[...new Set(codes)].join(", ")}`;
// errors the person can fix themselves say what is wrong; a lost file gets code 3
export const nope = m => Object.assign(new Error(m), { asked: true });
export const gone = m => Object.assign(new Error(m), { line: LINE_GONE, code: 3 });
const STAMP = "/* this css was made by enphosobot in dc ok */";
export const stamp = css => STAMP + "\n\n" + css.replace(/\/\* this css was made by enphosobot in dc ok \*\/\s*/g, "");
export const where = { integration_types: [0, 1], contexts: [0, 1, 2] }; // 0 = added to a server like a normal bot, 1 = installed on a user
export const text = name => [{ type: 3, name, description: "What I should broadcast to the Enphosoweb", required: true, max_length: 200 }];
export const sayOptions = [
  { type: 3, name: "message", description: "The words I will speak for you", max_length: 2000 },
  { type: 11, name: "file", description: "Something for me to deliver" }
];
export const input = (id, label, max, value, required = true) => ({
  type: 18, label, component: { type: 4, custom_id: id, style: 2, max_length: max, value, required }
});
export const HELP = {
  "title": "Help",
  "description": "## ***\"THE BEST ENPHOTIC DEVICE YOU'LL EVER NEED!\"***\n-# *Enphosoweb, Enphosobot comercial.*\n\nBegging for help with an ENPHOTIC DEVICE? How pathetic. \nWell, ALL GLORY TO ENPHOSO!\n\n-# Enphosobot was created inside the Enphosian Pyramidian around Lastofthember 2026.\n## **COMMANDS**\nHere are the commands you can use:\n**/say**\n-# Force me to speak, this is really fun.\n**/broadcast**\n-# Broadcast a text on the Enphosoweb.\n**/glagglelandmassacre**\n-# Sends a randomized set of medias related to the Glaggleland Massacre, good times.\n**/speechbox**\n-# Express how you feel, using texts, images, gifs or even videos.\n**/funfact**\n-# Gives you a fun fact about us, you probably know that already.\n**/theme**\n-# Creates a .css theme for Glagglepedia, our technology is advanced! Of course.\n**/logs**\n-# Shows the latest Glagglepedia logs, or search the logs of one user.\n**/glagglepedia**\n-# Looks something up on the real Glagglepedia: logs, a page preview or a file, with buttons to scroll and zoom.\n**/anim bounce**\n-# Makes a media of yours bounce up and down, entertaining.\n**/anim slide**\n-# Makes a media of yours slide past, funny.\n**/anim spin**\n-# Makes a media of yours spin round and round, dizzying.\n**/anim shake**\n-# Makes a media of yours shake like it's terrified, hilarious.\n**/anim pulse**\n-# Makes a media of yours pulse like a heartbeat, unsettling.\n**/anim dvd**\n-# Makes a media of yours bounce around the screen like the DVD logo, nostalgic.\n**/anim infinity** (also /anim boss, /anim fly)\n-# Makes a media of yours fly in an infinity symbol like a boss battle, epic.\n**/anim jumpscare**\n-# Makes a media of yours jumpscare you. Five nights.\n**/anim loophole**\n-# Makes a media of yours zoom in forever, dizzying.\n**/anim morph** (also /anim transform)\n-# Rearranges the pixels of the first media into the second, unsettling.\n**/anim circle**\n-# Makes a media of yours move around in a circle, simple.\n**/anim blob** (also /anim slime, /anim squishy2)\n-# Makes a media of yours squishy like a blob, gross.\n## **MESSAGE ACTIONS**\nHere are the message actions you can use:\n**Reply**\n-# A counterpart for /say, force me to speak but also reply to someone.\n**Quote**\n-# Quoting a message, this can be used for any type of message.",
  "color": 16777215,
  "author": {
    "name": "EnphosoBot"
  },
  "footer": {
    "text": "EnphosoBot • Created by Enphocher"
  }
};
export const HELP_IMAGE = "https://cdn.discordapp.com/attachments/1577817389968523334/1581969655734468718/Enphosianpyrbgla.webp?ex=6b210b8d&is=6b1fba0d&hm=ef811af86dac3af17b97936054b5a0d2e7dba41fec1ba4c4cc06d58ba01f22e7&";
export const MEDIA = [
  "https://static.wikia.nocookie.net/glagglepedia/images/9/9d/Oh_noo.gif/revision/latest?cb=20240522220332",
  "https://static.wikia.nocookie.net/glagglepedia/images/1/12/GM_SC2.png/revision/latest/scale-to-width-down/1000?cb=20230705071346",
  "https://static.wikia.nocookie.net/glagglepedia/images/c/c4/IdlerTire.mp4/revision/latest?cb=20261029144102&format=original",
  "https://static.wikia.nocookie.net/glagglepedia/images/a/ad/GM_SC1.png/revision/latest/scale-to-width-down/1000?cb=20240522220023",
  "https://static.wikia.nocookie.net/glagglepedia/images/2/29/Blinkomobonkle_explosion.png/revision/latest?cb=20231125152332"
];

export function withFiles(payload, files) {
  const form = new FormData();
  form.append("payload_json", JSON.stringify(payload));
  files.forEach(([blob, name], n) => form.append(`files[${n}]`, blob, name));
  return form;
}

// posts a message along with any files the user attached
export async function deliver(i, content, users, files) {
  const hook = `https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`;
  const allowed_mentions = { parse: [], users };
  try {
    const uploads = [], links = [];
    let total = 0;
    for (const f of files) {
      total += f.size;
      const r = total <= 9e6 ? await fetch(f.url) : null;
      if (r?.ok) uploads.push([await r.blob(), f.filename]);
      else links.push(f.url);
    }
    const sent = await fetch(hook, { method: "PATCH", body: withFiles(
      { content: [content, ...links].filter(Boolean).join("\n").slice(0, 2000), allowed_mentions }, uploads) });
    if (!sent.ok) throw new Error(`upload ${sent.status}`);
  } catch (e) {
    console.log(e.stack);
    await fetch(hook, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: oops(LINE_MUTE, 7) }) });
  }
}
