import { quip } from "./quips.js";
import { voiceText } from "./vo.js";
// ---------- meditation, the talking blade, and the blade souring as sanity drops ----------
import { world, system } from "@minecraft/server";
import { holding, isSheathed, survival, add, rand, flat, particle, hushed } from "./config.js";
import { SANITY_MAX, getSanity, setSanity, drawHud, notify } from "./sanity.js";
import { executing } from "./insanity.js";
import { shakyTitle, stageOf } from "./textfx.js";
import { muted } from "./voice.js";

const MEDITATE_AFTER = 20, MEDITATE_GAIN = 3.5; // ticks of stillness, then sanity every second
export const meditating = new Set();
const still = new Map();  // player id -> { at, since }
const kills = new Map();  // player id -> kills by the blade
const quiet = new Map();  // player id -> { next, count } complaints from the saya

const AFTER_KILLS = ["more.", "that was a good one.", "did you feel it open?", "you are getting better at this.",
  "do not wipe the blade.", "again. again.", "we liked him."];
// each tier is needier than the last; it climbs for as long as the blade stays sheathed
const SHEATHED_LINES = [
  ["it is dark in here.", "you miss me.", "just one cut.", "why do you hide me?"],
  ["let me out.", "they are close. draw.", "i can hear your heart.", "you promised."],
  ["please. please draw me.", "do not leave me in here.", "LET ME OUT.", "i am so hungry. please."],
];
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const speak = (player, line) => {
  if (muted.has(player.id)) return; // not over the final ult
  hushed.set(player.id, Math.max(hushed.get(player.id) ?? 0, system.currentTick + 60)); // never cut another hush short
  voiceText(player, line);
  shakyTitle(player, "", "\u00a74" + line, stageOf(getSanity(player)), { fadeIn: 4, stay: 36, fadeOut: 12 });
};

export function breakFocus(id, now) {
  meditating.delete(id);
  still.set(id, { at: undefined, since: now + 60 });
}

system.runInterval(() => {
  const now = system.currentTick;
  for (const player of world.getAllPlayers()) {
    try {
      const id = player.id;
      if (executing.has(id) || !survival(player) || !holding(player)) { meditating.delete(id); still.delete(id); quiet.delete(id); continue; }
      const sheathed = isSheathed(player), p = player.location;

      // meditate: blade sheathed, crouched, not moving
      let s = still.get(id);
      const moved = s?.at && Math.hypot(p.x - s.at.x, p.y - s.at.y, p.z - s.at.z) > 0.1;
      if (!sheathed || !player.isSneaking) { meditating.delete(id); still.delete(id); s = undefined; }
      else if (!s || !s.at || moved) { still.set(id, { at: { ...p }, since: Math.max(now, s?.since ?? 0) }); meditating.delete(id); }
      else if (now - s.since >= MEDITATE_AFTER && getSanity(player) < SANITY_MAX) {
        meditating.add(id);
        if (now % 4 === 0) particle(player.dimension, "reality:infall", add(p, { x: 0, y: 0.8, z: 0 }));
        if (now % 20 === 0) {
          setSanity(player, getSanity(player) + MEDITATE_GAIN);
          drawHud(player);
          notify(player, "\u00a7b\u00a7oMeditating...", { soft: true });
          quip(player, "meditate");
          player.playSound("reality.chime", { volume: 0.4, pitch: 0.8 });
        }
      } else meditating.delete(id);

      // the blade talks when it has been put away too long
      if (!sheathed) quiet.delete(id);
      else if (!quiet.has(id)) quiet.set(id, { next: now + 900, count: 0 }); // first words after 45 s
      else if (now >= quiet.get(id).next && !meditating.has(id)) {
        const q = quiet.get(id), tier = Math.min(2, Math.floor(q.count / 2));
        speak(player, pick(SHEATHED_LINES[tier]));
        q.count++;
        // 30 s gaps shrinking to 8 s, shorter still at low sanity
        q.next = now + Math.max(160, 600 - (q.count - 1) * 100 - (SANITY_MAX - getSanity(player)) * 2);
      }
    } catch {}
  }
}, 1);

world.afterEvents.entityHurt.subscribe(({ hurtEntity }) => {
  if (hurtEntity.typeId === "minecraft:player" && still.has(hurtEntity.id)) breakFocus(hurtEntity.id, system.currentTick);
});
world.afterEvents.entityDie.subscribe(({ deadEntity, damageSource }) => {
  try {
    const p = damageSource.damagingEntity;
    let type;
    try { type = deadEntity.typeId; } catch {} // severed mobs are removed before this runs
    if (p?.typeId !== "minecraft:player" || type?.startsWith("reality:") || !survival(p) || !holding(p)) return;
    const n = (kills.get(p.id) ?? 0) + 1;
    kills.set(p.id, n);
    if (n % 5 === 0 && !executing.has(p.id)) speak(p, pick(AFTER_KILLS));
  } catch {}
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  meditating.delete(playerId); still.delete(playerId); kills.delete(playerId); quiet.delete(playerId); hushed.delete(playerId);
});
