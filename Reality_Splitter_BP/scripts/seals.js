// ---------- the three seals: what must be done before the Final Severance answers ----------
import { world, system } from "@minecraft/server";
import { busy, holding, isSheathed } from "./config.js";
import { getSanity, setSanity, drawHud, notify } from "./sanity.js";

export const FINAL_SANITY = -40; // sanity must be this or lower
export const SEALS = { heaven: "Great Split", rend: "Rend Space", ultimate: "Eclipse" };
const KEY = "reality:seals"; // saved on the player, so leaving keeps them

const load = (p) => String(p.getDynamicProperty(KEY) ?? "").split(",").filter((s) => s in SEALS);
export const missingSeals = (p) => Object.keys(SEALS).filter((s) => !load(p).includes(s));
export const clearSeals = (p) => p.setDynamicProperty(KEY, undefined);
export const finalReady = (p) => getSanity(p) <= FINAL_SANITY && !missingSeals(p).length;

const queued = new Map();  // player id -> message waiting for the current cutscene to end
const was = new Map();     // player id -> was it ready last check
const told = new Map();    // player id -> tick of the last "it answers"

export function breakSeal(player, name) {
  const have = load(player);
  if (have.includes(name)) return;
  have.push(name);
  player.setDynamicProperty(KEY, have.join());
  queued.set(player.id, `§5Seal broken: §d${SEALS[name]} §7(${have.length}/3)`);
}

system.runInterval(() => {
  const now = system.currentTick;
  for (const player of world.getAllPlayers()) {
    try {
      const id = player.id;
      if (busy.has(id) || !holding(player)) continue;
      const ready = finalReady(player) && !isSheathed(player);
      if (ready && !was.get(id) && now - (told.get(id) ?? -999) > 200) {
        told.set(id, now);
        queued.delete(id);
        notify(player, "§4§lThe Final Severance answers §r§7(sneak + skill 2)");
        player.playSound("mob.warden.heartbeat", { volume: 1, pitch: 0.6 });
      } else if (queued.has(id)) {
        notify(player, queued.get(id));
        queued.delete(id);
      }
      was.set(id, ready);
    } catch {}
  }
}, 10);

// /scriptevent reality:finalsever  (needs cheats): all three seals and -48 sanity, for testing
system.afterEvents.scriptEventReceive.subscribe(({ id, sourceEntity: p }) => {
  if (id !== "reality:finalsever" || p?.typeId !== "minecraft:player") return;
  p.setDynamicProperty(KEY, Object.keys(SEALS).join());
  setSanity(p, -48);
  drawHud(p);
  p.sendMessage("§dAll seals broken, sanity set to -48. Draw, then sneak + skill 2.");
});

world.afterEvents.entityDie.subscribe(({ deadEntity }) => {
  try { if (deadEntity.typeId === "minecraft:player") { clearSeals(deadEntity); queued.delete(deadEntity.id); was.delete(deadEntity.id); } } catch {}
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => { queued.delete(playerId); was.delete(playerId); told.delete(playerId); });
