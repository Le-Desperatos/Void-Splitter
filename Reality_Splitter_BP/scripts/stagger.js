import { quip } from "./quips.js";
// ---------- stance break: 5 s rooted and helpless, taking double; and who the auto parry answers for ----------
import { debug } from "./config.js";
import { world, system, InputPermissionCategory } from "@minecraft/server";
import { HIDDEN, STUN_DAMAGE, stunned, isStunned, skillDamage, inventory } from "./config.js";
import { notify, inCutscene } from "./sanity.js";

const FLAG = "reality:staggered"; // survives a reload, so movement is always handed back
const slots = new Map();           // player id -> hotbar slot held when the stance broke
const rooted = new Set();          // players something has locked in place (scenes, executions, this)

const setMove = (p, on) => { try { p.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, on); } catch {} };

// no phantom for anyone who isn't free: broken, mid-scene, locked in place, asleep, or blade hidden
export function canParry(p) {
  return !isStunned(p) && !inCutscene(p) && !rooted.has(p.id) && !p.isSleeping
    && inventory(p)?.getItem(p.selectedSlotIndex)?.typeId !== HIDDEN;
}

export function breakStance(p) {
  if (!p.isValid) return;
  if (debug.has(p.id)) return stunned.delete(p.id);
  slots.set(p.id, p.selectedSlotIndex);
  p.setDynamicProperty(FLAG, true);
  setMove(p, false);
  rooted.add(p.id);
  try { p.playAnimation("animation.reality.stagger", { blendOutTime: 0.3 }); } catch {}
}

function release(p) {
  stunned.delete(p.id);
  slots.delete(p.id);
  if (p.getDynamicProperty(FLAG) === undefined) return;
  p.setDynamicProperty(FLAG, undefined);
  if (!inCutscene(p)) setMove(p, true); // a running scene hands movement back itself
}

world.beforeEvents.entityHurt?.subscribe((ev) => {
  if (ev.cancel) return;
  const by = ev.damageSource.damagingEntity, cause = ev.damageSource.cause;
  // a broken fighter can't strike back (skills already in the air still land)
  if (!skillDamage && isStunned(by) && (cause === "entityAttack" || cause === "projectile")) { ev.cancel = true; return; }
  if (isStunned(ev.hurtEntity)) ev.damage *= STUN_DAMAGE;
});
for (const name of ["itemUse", "playerBreakBlock", "playerInteractWithBlock", "playerInteractWithEntity"])
  world.beforeEvents[name]?.subscribe((ev) => { if (isStunned(ev.source ?? ev.player)) ev.cancel = true; });

system.runInterval(() => {
  const now = system.currentTick;
  for (const p of world.getAllPlayers()) {
    try {
      const until = stunned.get(p.id);
      if (until !== undefined && now >= until) { release(p); notify(p, "\u00a77You can move again"); quip(p, "recover"); }
      else if (until !== undefined) {
        setMove(p, false); // something else may have handed movement back
        const slot = slots.get(p.id);
        if (slot !== undefined && p.selectedSlotIndex !== slot) p.selectedSlotIndex = slot;
        if ((until - now) % 20 === 19) notify(p, `\u00a7c\u00a7lStance broken \u00a77(${Math.ceil((until - now) / 20)}s)`);
      }
      // read here because it can't be read inside the damage event
      if (p.inputPermissions.isPermissionCategoryEnabled(InputPermissionCategory.Movement)) rooted.delete(p.id);
      else rooted.add(p.id);
    } catch {}
  }
}, 1);

world.afterEvents.entityDie.subscribe(({ deadEntity }) => {
  try { if (deadEntity.typeId === "minecraft:player") release(deadEntity); } catch {}
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => { stunned.delete(playerId); slots.delete(playerId); rooted.delete(playerId); });
// rejoined or reloaded while broken: hand movement back
world.afterEvents.playerSpawn.subscribe(({ player }) => { try { if (!isStunned(player)) release(player); } catch {} });
system.run(() => { for (const p of world.getAllPlayers()) try { release(p); } catch {} });
