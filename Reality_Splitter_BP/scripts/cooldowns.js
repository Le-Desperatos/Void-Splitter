// ---------- attack cooldowns: the icons above the gap between the stance and sanity bars ----------
import { debug } from "./config.js";
import { system } from "@minecraft/server";

// code and steps must match ui/hud_screen.json. The drain animation there is timed to the
// current cooldown lengths, so retime it too if you change one
const KINDS = {
  slash: { code: "0", steps: 4 },
  finisher: { code: "1", steps: 6 },
  heavy: { code: "2", steps: 10 },
  ties: { code: "3", steps: 20 },
  rend: { code: "4", steps: 20 },
  fold: { code: "7", steps: 20 },
  flurry: { code: "5", steps: 20 },
  heaven: { code: "6", steps: 20 },
  blink: { code: "b", steps: 8 },
  rift: { code: "c", steps: 20 },
  ultimate: { code: "d", steps: 28 },
};
const BLADE = ["slash", "finisher", "heavy"]; // one timer on the blade, so one icon at a time
const running = new Map(); // player id -> Map(kind -> { end, total })

export function startCooldown(id, kind, ticks) {
  if (debug.has(id)) return;
  let mine = running.get(id);
  if (!mine) running.set(id, (mine = new Map()));
  if (BLADE.includes(kind)) for (const other of BLADE) mine.delete(other);
  mine.set(kind, { end: system.currentTick + ticks, total: ticks });
}
// a held cooldown stays full until it is released, then drains from the start
const HELD = 28; // bar code for "held", above any kind's steps
export const holdCooldown = (id, kind) => startCooldown(id, kind, Infinity);
export function releaseCooldown(id, kind, ticks) {
  if (running.get(id)?.get(kind)?.end === Infinity) startCooldown(id, kind, ticks);
}
function live(id) {
  const mine = running.get(id), out = [];
  for (const [kind, c] of mine ?? []) {
    if (system.currentTick >= c.end) mine.delete(kind);
    else out.push([kind, c]);
  }
  return out;
}
export const clearCooldowns = (id) => running.delete(id);
export const isReady = (id, kind) => debug.has(id) || system.currentTick >= (running.get(id)?.get(kind)?.end ?? 0);
export const isCooling = (id) => live(id).length > 0;
// changes only when a cooldown starts or ends, never while one is draining
export const cooldownKey = (id) => live(id).map(([kind, c]) => `${kind}:${c.end}`).join();
// two base-7 digits as colour codes, so no other HUD code can match
const pair = (n) => `§${Math.floor(n / 7)}§${n % 7}`;
// invisible codes: how many icons (so the row stays centred), then how full each bar is right now
export function cooldownCodes(id) {
  const list = live(id);
  if (!list.length) return "";
  let text = `§a§e${pair(list.length)}§e`;
  for (const [kind, c] of list) {
    const { code, steps } = KINDS[kind];
    text += `§a§${code}${pair(c.end === Infinity ? HELD : Math.ceil((c.end - system.currentTick) / c.total * steps))}§e`;
  }
  return text;
}
export const clearCooldown = (id, kind) => running.get(id)?.delete(kind);
