// ---------- the style counter: hits, rank and M1 step on the right of the screen ----------
// Landed hits build the rank. Changing attacks builds it faster; getting hit knocks it down.
import { world, system } from "@minecraft/server";
import { holding, severed } from "./config.js";

const WINDOW = 80;     // ticks without a hit before the combo drops (ui/hud_screen.json drains over this)
const STEP_SHOWN = 30; // ticks the M1 numeral stays up
const RANKS = [0, 8, 20, 36, 56, 80, 110]; // style points for 鈍 鋭 猛 淵 断 裂 神
const BARS = 8;        // levels of the drain bar
const POP = 4;         // a redraw this soon replays the pop instead of cutting it off
const REWARD = 15;     // sanity back for each new rank. the god isn't that generous:
                       // a rank pays once per combo, so losing it and climbing back earns nothing

const combos = new Map(); // player id -> the running combo
const dirty = new Set();  // player ids waiting for a redraw
let redraw = () => {}, hidden = () => false, restore = () => {};
export const hookCombo = (draw, inCutscene, giveSanity) => { redraw = draw; hidden = inCutscene; restore = giveSanity; };

const fresh = () => ({ hits: 0, points: 0, rank: 0, paid: 0, until: 0, step: 0, stepUntil: 0, move: "slash", last: "", popHit: -99, popRank: -99 });
const get = (id) => { let c = combos.get(id); if (!c) combos.set(id, (c = fresh())); return c; };
const running = (c) => c.hits > 0 && system.currentTick < c.until;
const stepping = (c) => system.currentTick < c.stepUntil;
const rankOf = (points) => RANKS.findLastIndex((at) => points >= at);

export const comboActive = (id) => { const c = combos.get(id); return !!c && (running(c) || stepping(c)); };
// changes only when the counter does, never while the bar is draining
export const comboKey = (id) => {
  const c = combos.get(id);
  return c && comboActive(id) ? `${running(c) ? `${c.hits},${c.rank},${c.until}` : ""}|${stepping(c) ? c.step : ""}` : "";
};
// invisible colour codes, one per part: §d§d, the part, its value
export function comboCodes(id) {
  const c = combos.get(id), now = system.currentTick;
  if (!c || !comboActive(id)) return "";
  const code = (part, value) => `§d§d§${part}§${value}§d`;
  let text = stepping(c) ? code(4, c.step) : "";
  if (running(c)) {
    text += code(0, c.rank);
    if (c.hits >= 100) text += code(1, Math.floor(c.hits / 100) % 10);
    if (c.hits >= 10) text += code(2, Math.floor(c.hits / 10) % 10);
    text += code(3, c.hits % 10);
    text += code(5, Math.min(BARS, Math.ceil((c.until - now) / WINDOW * BARS)));
    if (now - c.popRank < POP) text += code(6, 2);
    if (now - c.popHit < POP) text += code(6, 1);
  }
  return text;
}

// which attack is being used, for the variety bonus
export const style = (player, action) => { if (action !== "kill") get(player.id).move = action; };
// an M1 swing: show its numeral even when it cuts nothing
export function swing(player, n) {
  const c = get(player.id);
  c.step = n;
  c.stepUntil = system.currentTick + STEP_SHOWN;
  dirty.add(player.id);
}

function score(player, points, isHit) {
  const c = get(player.id), now = system.currentTick;
  if (!running(c)) Object.assign(c, { hits: 0, points: 0, rank: 0, paid: 0, last: "" });
  if (isHit) { c.hits++; c.popHit = now; }
  c.points += points + (c.move !== c.last ? 2 : 0);
  c.last = c.move;
  const rank = rankOf(c.points);
  if (rank > c.rank) {
    c.popRank = now;
    try { player.playSound("reality.chime", { volume: 0.35, pitch: 0.8 + rank * 0.12 }); } catch {}
  }
  c.rank = rank;
  if (rank > c.paid) {
    restore(player, (rank - c.paid) * REWARD);
    c.paid = rank;
  }
  c.until = now + WINDOW;
  dirty.add(player.id);
}

world.afterEvents.entityHurt.subscribe(({ hurtEntity, damageSource, damage }) => {
  try { // taking a hit costs two ranks
    if (hurtEntity.typeId === "minecraft:player" && damage > 0) {
      const c = combos.get(hurtEntity.id);
      if (c && running(c)) {
        c.rank = Math.max(0, c.rank - 2);
        c.points = RANKS[c.rank];
        dirty.add(hurtEntity.id);
      }
    }
  } catch {}
  try {
    const by = damageSource.damagingEntity;
    if (by?.typeId !== "minecraft:player" || by.id === hurtEntity.id) return;
    // the blade's own hits: in hand, or a sheathe cut that damaged it just now
    if (!holding(by) && system.currentTick - (severed.get(hurtEntity.id) ?? -99) > 2) return;
    let type;
    try { type = hurtEntity.typeId; } catch {}
    if (type === "reality:primordial" || !type?.startsWith("reality:")) score(by, 1, true);
  } catch {}
});

system.runInterval(() => {
  const now = system.currentTick;
  for (const player of world.getAllPlayers()) {
    try {
      const c = combos.get(player.id);
      if (!c) continue;
      if (hidden(player)) { if (c.hits) c.until = Math.max(c.until, now + WINDOW); continue; } // cutscenes don't use up the clock
      if (c.hits && now >= c.until) { c.hits = c.points = c.rank = 0; dirty.add(player.id); }
      if (c.stepUntil && now >= c.stepUntil) { c.stepUntil = 0; dirty.add(player.id); }
      if (dirty.delete(player.id)) redraw(player);
    } catch {}
  }
}, 3); // several hits in one swing redraw the HUD once
world.afterEvents.entityDie.subscribe(({ deadEntity }) => {
  try { if (deadEntity.typeId === "minecraft:player") combos.delete(deadEntity.id); } catch {}
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => { combos.delete(playerId); dirty.delete(playerId); });
