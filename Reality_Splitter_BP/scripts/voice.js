// ---------- voice lines: one at a time per swordsman ----------
import { world, system } from "@minecraft/server";
import { drawn, holding } from "./config.js";

// name: [priority, length in ticks, rest before it can repeat]
const LINES = {
  draw: [0, 31, 600],
  heavy: [1, 39, 120],
  kill: [1, 40, 160],
  parry: [2, 28, 120],
  flurry: [3, 64, 0],
  heaven: [3, 74, 0],
  ultimate: [3, 112, 0],
  rend: [3, 134, 0],
  rend1: [3, 24, 0],
  rend2: [3, 46, 0],
  rend3: [3, 33, 0],
  rend4: [3, 42, 0],
  broken: [4, 75, 0],
  dead: [5, 108, 0],
};
export const crying = (id) => system.currentTick < (speaking.get(id)?.until ?? 0); // a battle cry is sounding
export const muted = new Set(); // players whose kills go unremarked for now
const speaking = new Map(); // player id -> { name, priority, until }
const rested = new Map();   // player id + name -> tick it can repeat

// a line never talks over a more important one; it cuts off anything equal or lower
export function voice(player, name) {
  try {
    const [priority, length, rest] = LINES[name];
    const id = player.id, now = system.currentTick, cur = speaking.get(id);
    if (now < (rested.get(id + name) ?? 0)) return;
    const dim = player.dimension;
    if (cur && now < cur.until) {
      if (cur.priority > priority) return;
      dim.runCommand(`stopsound @a reality.voice.${cur.name}`);
    }
    speaking.set(id, { name, priority, until: now + length });
    rested.set(id + name, now + rest);
    dim.playSound(`reality.voice.${name}`, player.location, { volume: 3 });
  } catch (e) { console.warn(e); }
}

world.afterEvents.entityDie.subscribe(({ deadEntity, damageSource }) => {
  try {
    if (deadEntity.typeId === "minecraft:player" && drawn.has(deadEntity.id)) voice(deadEntity, "dead");
    const by = damageSource?.damagingEntity;
    if (by?.typeId === "minecraft:player" && by.id !== deadEntity.id && !deadEntity.typeId.startsWith("reality:") && holding(by) && !muted.has(by.id))
      voice(by, "kill");
  } catch {}
});
