import { world, system, ItemStack, EquipmentSlot } from "@minecraft/server";
import {
  SWORDS,
  SHEATHED,
  SAYA_FULL,
  SAYA_EMPTY,
  SAYAS,
  SAYA_SOUR,
  survival,
  sheathedAt,
  inventory,
  holding,
  isSheathed,
  sound,
  bladePreview,
} from "./config.js";
import { getSanity, sourStage } from "./sanity.js";


// ---------- offhand lock: no offhand item while any Reality Splitter sword is in the hotbar ----------
function hasSwordInHotbar(player) {
  const inv = inventory(player);
  if (!inv) return false;
  for (let slot = 0; slot < 9; slot++) {
    if (SWORDS.has(inv.getItem(slot)?.typeId)) return true;
  }
  return false;
}

// Enforce once per tick so an item moved into the offhand is returned immediately.
// If the inventory is full, drop the displaced item rather than deleting it.
system.runInterval(() => {
  for (const player of world.getAllPlayers()) {
    try {
      if (!hasSwordInHotbar(player)) continue;
      const inv = inventory(player);
      const equippable = player.getComponent("minecraft:equippable");
      const offhand = equippable?.getEquipment(EquipmentSlot.Offhand);
      if (!offhand || SAYAS.has(offhand.typeId) || !inv || !equippable.setEquipment(EquipmentSlot.Offhand, undefined)) continue;

      let leftover;
      try {
        leftover = inv.addItem(offhand);
      } catch {
        // If inventory insertion fails, restore the item to avoid losing it.
        try { equippable.setEquipment(EquipmentSlot.Offhand, offhand); } catch {}
        continue;
      }

      if (leftover) {
        try {
          player.dimension.spawnItem(leftover, player.location);
        } catch {
          // If dropping is unavailable, put the remainder back instead.
          try { equippable.setEquipment(EquipmentSlot.Offhand, leftover); } catch {}
        }
      }
    } catch {}
  }
}, 1);

// ---------- hip scabbard: an off-hand item whose model is worn on the body ----------
function hipScabbard(player) {
  const gear = player.getComponent("minecraft:equippable"), container = inventory(player);
  if (!gear || !container) return;
  let carried = false;
  for (let i = 0; i < container.size; i++) {
    const id = container.getItem(i)?.typeId;
    if (id === undefined) continue;
    if (SAYAS.has(id)) container.setItem(i, undefined); // it only ever lives in the off hand
    else if (i < 9 && SWORDS.has(id)) carried = true;
  }
  const off = gear.getEquipment("Offhand");
  if (off && !SAYAS.has(off.typeId)) return; // a shield or totem keeps the slot
  // during a sheathe the blade is still on its way to the hip
  const drawnNow = holding(player) && (!isSheathed(player) || system.currentTick - (sheathedAt.get(player.id) ?? -99) < 18);
  const stage = drawnNow ? bladePreview.get(player.id) ?? (survival(player) ? sourStage(getSanity(player)) : 0) : 0;
  const want = drawnNow ? SAYA_SOUR[stage] : carried ? SAYA_FULL : undefined;
  if (off?.typeId === want) return;
  let next;
  if (want) { next = new ItemStack(want, 1); next.keepOnDeath = true; }
  gear.setEquipment("Offhand", next);
}
/** Switched to another slot with the sword out: the arm returns it to the hip. */
function stow(player) {
  const container = inventory(player);
  for (let i = 0; i < 9; i++) {
    const id = container?.getItem(i)?.typeId;
    if (!id || !SWORDS.has(id) || id === SHEATHED) continue;
    try { player.playAnimation("animation.reality.noto"); } catch {}
    sound(player.dimension, "reality.sheathe", player.location);
    return;
  }
}
world.afterEvents.entitySpawn.subscribe(({ entity }) => { // a dropped scabbard just vanishes
  try {
    if (entity.typeId === "minecraft:item" && SAYAS.has(entity.getComponent("minecraft:item")?.itemStack.typeId)) entity.remove();
  } catch {}
});

export { hasSwordInHotbar, hipScabbard, stow };
