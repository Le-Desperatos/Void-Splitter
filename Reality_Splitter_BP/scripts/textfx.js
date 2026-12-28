// ---------- insanity lettering: a corrupted font that shakes harder the further gone you are ----------
import { system } from "@minecraft/server";
import { artFor } from "./words.js";

// glyph pages in the resource pack (font/glyph_E2..E6.png): two frames per page make letters jitter
const PAGES = { 1: [0xe2], 2: [0xe3, 0xe4], 3: [0xe5, 0xe6] };
const running = new Map(); // player id -> interval

export const stageOf = (sanity) => (sanity > 0 ? 1 : sanity > -25 ? 2 : 3);

export function corruptFont(text, stage, frame = 0) {
  const page = PAGES[stage][frame % PAGES[stage].length] << 8;
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (text[i] === "\u00a7") { // keep colours, drop the scramble code
      if (text[i + 1] !== "k") out += text[i] + text[i + 1];
      i++;
    } else out += code > 32 && code < 127 ? String.fromCharCode(page | code) : text[i];
  }
  return out;
}

// small handwriting for cutscene chat (font/glyph_E8 early, glyph_E9 late); §f keeps its own colour
export const whisper = (text, late) => "\u00a7f" + [...text].map((ch) => {
  const code = ch.charCodeAt(0);
  return code > 32 && code < 127 ? String.fromCharCode((late ? 0xe900 : 0xe800) | code) : ch;
}).join("");

// sideways jolts, one per line
const jolt = (text, stage) => text.split("\n").map((l) => " ".repeat(Math.floor(Math.random() * stage)) + l).join("\n");

export function stopShake(player) {
  if (!running.has(player.id)) return;
  system.clearRun(running.get(player.id));
  running.delete(player.id);
}

// the small tilted lettering drawn by ui/hud_screen.json; false when a line has no art
export function artTitle(player, title, subtitle, { fadeIn = 2, stay = 30, fadeOut = 10 } = {}) {
  const art = artFor(title, subtitle);
  if (!art) return false;
  stopShake(player);
  try {
    player.onScreenDisplay.setTitle(art, { subtitle: " ", fadeInDuration: fadeIn, stayDuration: stay, fadeOutDuration: fadeOut });
  } catch {}
  return true;
}

export function shakyTitle(player, title, subtitle, stage, { fadeIn = 0, stay = 20, fadeOut = 8 } = {}) {
  if (artTitle(player, title, subtitle, { fadeIn: Math.min(fadeIn, 4), stay: Math.max(24, fadeIn + stay), fadeOut })) return;
  const id = player.id, step = stage === 3 ? 2 : stage === 2 ? 3 : 6, total = fadeIn + stay;
  if (running.has(id)) system.clearRun(running.get(id));
  let frame = 0;
  const draw = () => {
    try {
      // everything goes on the subtitle line: the title line is far too big for these letters
      // kanji has no corrupted glyph, so it keeps the huge title line
      const big = /[\u3040-\u9fff]/.test(title);
      const lines = [big ? "" : title, subtitle].filter((x) => x.trim()).join("\n");
      player.onScreenDisplay.setTitle(big ? title : " ", {
        subtitle: jolt(corruptFont(lines, stage, frame), stage),
        fadeInDuration: 0, stayDuration: step + 2, fadeOutDuration: fadeOut,
      });
    } catch {}
    frame++;
  };
  draw();
  const run = system.runInterval(() => {
    if (!player.isValid || frame * step >= total) {
      system.clearRun(run);
      running.delete(id);
    } else draw();
  }, step);
  running.set(id, run);
}
