// ---------- the brothers' voices: Japanese, English or Korean ----------
import { world, system } from "@minecraft/server";
import { TICKS } from "./voice_lines.js";
import { QUIPS } from "./quip_lines.js";
import { getSanity, sourStage } from "./sanity.js";

const LANGS = ["ja", "en", "ko"];
const playing = new Map(); // player id -> the line last started

// a different tongue for every line, unless one is fixed with /scriptevent reality:voice ja|en|ko|random
const lastLang = new Map(); // player id -> the language of the line before
export function nextLang(player) {
  const set = world.getDynamicProperty("reality:voice_lang");
  if (LANGS.includes(set)) return set;
  const pool = LANGS.filter((l) => l !== lastLang.get(player.id));
  const lang = pool[Math.floor(Math.random() * pool.length)];
  lastLang.set(player.id, lang);
  return lang;
}

// speaks a line that is on screen. 0 is broken signal, 1 and 2 come through more clearly, 3 is whole
export function voiceText(player, text, { loud = false, overlap = false } = {}) {
  const entry = QUIPS[text];
  if (!entry) return false;
  const [clip, have] = entry, sanity = getSanity(player), stage = sourStage(sanity);
  const want = stage === 0 ? 0 : stage === 1 ? (sanity > 12 ? 1 : 2) : 3;
  const v = [...have].map(Number).reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
  const id = `reality.q.${nextLang(player)}.${clip}_${v}`;
  if (!overlap) stopLine(player);
  try {
    player.playSound(id, { volume: loud ? 4 : v === 0 ? 0.55 : 1 });
    playing.set(player.id, id);
  } catch {}
  return true;
}

// returns how long the line takes to say
export function sayLine(player, lang, line) {
  const id = `reality.vo.${lang}.${line}`;
  try { player.playSound(id); playing.set(player.id, id); } catch {}
  return TICKS[`${lang}.${line}`] ?? 0;
}

export function stopLine(player) {
  const id = playing.get(player.id);
  if (!id) return;
  playing.delete(player.id);
  try { player.runCommand(`stopsound @s ${id}`); } catch {}
}

system.afterEvents.scriptEventReceive.subscribe(({ id, message, sourceEntity }) => {
  if (id !== "reality:voice") return;
  const lang = message.trim().toLowerCase();
  if (lang !== "random" && !LANGS.includes(lang)) return;
  world.setDynamicProperty("reality:voice_lang", lang === "random" ? undefined : lang);
  sourceEntity?.sendMessage?.(`\u00a77Brothers' voices: ${lang}`);
});
