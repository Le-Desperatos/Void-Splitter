// ---------- /scriptevent reality:debug  (needs cheats): use any skill whenever you like ----------
// No cooldowns, no sanity cost, no stance break, no seals or sanity needed for the final ult,
// and the final ult does not take your life. Run it again to turn it off.
import { world, system } from "@minecraft/server";
import { debug, readyAt } from "./config.js";
import { clearCooldowns } from "./cooldowns.js";

const KEY = "reality:debug"; // saved on the player, so it survives a reload
const restore = (p) => { if (p.getDynamicProperty(KEY)) debug.add(p.id); };

system.afterEvents.scriptEventReceive.subscribe(({ id, sourceEntity: p }) => {
  if (id !== "reality:debug" || p?.typeId !== "minecraft:player") return;
  const on = !debug.has(p.id);
  if (on) { debug.add(p.id); clearCooldowns(p.id); readyAt.delete(p.id); }
  else debug.delete(p.id);
  p.setDynamicProperty(KEY, on || undefined);
  p.sendMessage(on ? "§dDebug on: no cooldowns, no costs, final ult unlocked and it won't kill you."
    : "§dDebug off: normal rules again.");
});
world.afterEvents.playerSpawn.subscribe(({ player }) => { try { restore(player); } catch {} });
system.run(() => { for (const p of world.getAllPlayers()) try { restore(p); } catch {} });
