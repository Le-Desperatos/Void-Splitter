import { swing as countSwing } from "./combo.js";
import { quip } from "./quips.js";
import { startCooldown } from "./cooldowns.js";
import { voice } from "./voice.js";
import { closeSky } from "./sky.js";
import { world, system, ItemStack } from "@minecraft/server";
import {
  BASE,
  ACTION_TICKS,
  SWORDS,
  SHEATHED,
  M1_COOLDOWN,
  FINISHER_COOLDOWN,
  charges,
  slashes,
  acting,
  busy,
  readyAt,
  hitAt,
  cutAt,
  taps,
  sheathedAt,
  add,
  rand,
  particle,
  sound,
  sfx,
  finisher,
  glass,
  shake,
  inventory,
  isSheathed,
  UP,
  skillDamage,
  holding,
} from "./config.js";
import { isStunned } from "./config.js";
import { hitbox, cone } from "./hitbox.js";
import { notify, spend } from "./sanity.js";
import {
  addSlash,
  crescent,
  fracture,
  hurt,
  emit,
  light,
  shatter,
} from "./effects.js";
import { releaseWisps } from "./combat_fx.js";

// ---------- sword variants (drive the first-person animations) ----------
function setSword(player, slot, id) {
  const container = inventory(player);
  const item = container?.getItem(slot);
  if (!item || !SWORDS.has(item.typeId) || item.typeId === id) return;
  const next = new ItemStack(id, 1);
  if (item.nameTag) next.nameTag = item.nameTag;
  container.setItem(slot, next);
}
function animate(player, name) {
  const slot = player.selectedSlotIndex;
  const stamp = system.currentTick;
  acting.set(player.id, stamp);
  setSword(player, slot, `${BASE}_${name}`);
  try { player.playAnimation("animation.reality." + name); } catch (e) { console.warn(e); }
  const finish = () => {
    if (!player.isValid || acting.get(player.id) !== stamp) return;
    if (charges.has(player.id)) return system.runTimeout(finish, 5); // don't interrupt a charge
    acting.delete(player.id);
    setSword(player, slot, `${BASE}_ready`);
  };
  system.runTimeout(finish, ACTION_TICKS[name]);
}
// M1 sword motion: each cut is its own item variant, so swapping to it starts its animation
const cutting = new Map(); // player id -> tick of the latest cut
function cutSword(player, n) {
  if (acting.has(player.id) || busy.has(player.id)) return; // don't interrupt a skill
  const slot = player.selectedSlotIndex, stamp = system.currentTick;
  cutting.set(player.id, stamp);
  setSword(player, slot, `${BASE}_cut${n + 1}`);
  const finish = () => {
    if (!player.isValid || cutting.get(player.id) !== stamp) return;
    if (charges.has(player.id)) return system.runTimeout(finish, 5);
    cutting.delete(player.id);
    if (/_cut\d$/.test(inventory(player)?.getItem(slot)?.typeId ?? "")) setSword(player, slot, `${BASE}_ready`);
  };
  system.runTimeout(finish, 30); // back to the idle sword once the combo window closes
}
function sheathe(player) {
  const container = inventory(player);
  if (!container) return;
  acting.delete(player.id);
  for (let i = 0; i < container.size; i++) setSword(player, i, BASE);
}
function unsheathe(player) {
  try { player.playAnimation("animation.reality.unsheathe"); } catch {}
  sound(player.dimension, "reality.draw", player.location);
  quip(player, "draw");
}

// ---------- noto: tap use to sheathe, attack or use to draw ----------
function noto(player, onSheathe) {
  if (busy.has(player.id) || acting.has(player.id) || isSheathed(player)) return;
  charges.delete(player.id);
  sheathedAt.set(player.id, system.currentTick);
  setSword(player, player.selectedSlotIndex, SHEATHED);
  releaseWisps(player);
  closeSky(player);
  try { player.playAnimation("animation.reality.noto"); } catch {}
  sound(player.dimension, "reality.sheathe", player.location);
  onSheathe?.(player);
  if (slashes.has(player.id)) shatter(player); // the click lands every frozen cut
  else notify(player, "§f§l納刀");
  quip(player, "sheathe");
}
function draw(player) {
  setSword(player, player.selectedSlotIndex, BASE);
  unsheathe(player);
  voice(player, "draw");
}

// ---------- M1 ----------
// per hit of the combo: crack size, shards
const CRACKS = [[0.75, 4], [0.95, 7], [1.3, 12], [1.9, 26]];
const SWINGS = [25, -25, 65, -65];
const combos = new Map(); // player id -> { n, last }
// the combo shockwave: one helper so the last M1 and the end of the flurry always match
function comboBurst(dim, pos) {
  particle(dim, "reality:m1_ring", pos);
  particle(dim, "reality:m1_sparks", pos);
  particle(dim, "reality:core", pos);
  system.runTimeout(() => particle(dim, "reality:m1_echo", pos), 3);
}
const M1_DAMAGE = 5;
const meleeHit = new Map(); // player id -> { id, tick } of whatever the game's own melee just hit
function m1Box(player, finisherCut) {
  if (!player.isValid || !holding(player)) return;
  const dim = player.dimension, eye = player.getHeadLocation(), last = meleeHit.get(player.id);
  // the one you aimed at already took the melee hit
  const done = new Set(last && system.currentTick - last.tick < 12 ? [last.id] : []);
  const shape = cone(eye, player.getViewDirection(), finisherCut ? 6 : 4.5, finisherCut ? 65 : 50);
  for (const { at } of hitbox(player, dim, shape, M1_DAMAGE, done, { full: true, sight: eye })) {
    particle(dim, "reality:flash", at);
    particle(dim, "reality:shard", at);
  }
}
function swing(player, drew, strikes = true) {
  if (system.currentTick < (readyAt.get(player.id) ?? 0)) return;
  const prev = combos.get(player.id), now = system.currentTick;
  const n = prev && now - prev.last < 30 ? (prev.n + 1) % 4 : 0;
  combos.set(player.id, { n, last: now });
  const wait = n === 3 ? FINISHER_COOLDOWN : M1_COOLDOWN;
  readyAt.set(player.id, now + wait);
  startCooldown(player.id, n === 3 ? "finisher" : "slash", wait);
  if (spend(player, "slash")) return;
  try { player.playAnimation(`animation.reality.m1_${n + 1}`, { blendOutTime: 0.1 }); } catch {}
  if (!drew) cutSword(player, n); // the draw keeps its own unsheathe motion
  const dim = player.dimension, f = player.getViewDirection(), aim = player.getRotation();
  const at = add(player.getHeadLocation(), f, 3.6), roll = SWINGS[n];
  const face = { yaw: aim.y, pitch: aim.x };
  addSlash(player, at, { ...face, roll, size: 2.9, variant: roll < 0 ? 4 : 0 });
  try { dim.playSound("reality.slash", at, { pitch: 0.97 + Math.random() * 0.06 }); } catch {}
  countSwing(player, n);
  if (strikes) system.runTimeout(() => m1Box(player, n === 3), n < 3 ? 3 : 8);
  // the fracture opens where the cut comes to rest
  const rest = add(at, f, 2.2), [size, shards] = CRACKS[n];
  system.runTimeout(() => {
    fracture(dim, rest, size, roll, shards);
    if (n === 2) glass(dim, rest, 1.7, 0.35);
    if (n < 3) return;
    for (let i = 0; i < 3; i++) fracture(dim, add(rest, { x: rand(2), y: rand(1.4), z: rand(2) }, 1), 0.8, rand(90), 4);
    glass(dim, rest, 0.65, 0.8);
  }, n < 3 ? 3 : 9);
  if (n < 3) return;
  // finisher: a giant cross cut
  system.runTimeout(() => {
    for (const r of [45, -45]) addSlash(player, at, { ...face, roll: r, size: 4.5, variant: r < 0 ? 4 : 0 }, f);
    comboBurst(dim, at);
    finisher(dim, at);
    if (player.isValid) shake(player, 0.4, 0.3);
  }, 6); // lands with the downward chop
}
// spam-clicking deals no extra melee damage either
world.beforeEvents.entityHurt?.subscribe((ev) => {
  const p = ev.damageSource.damagingEntity;
  if (skillDamage || ev.damageSource.cause !== "entityAttack" || p?.typeId !== "minecraft:player" || !holding(p)) return;
  if (system.currentTick - (hitAt.get(p.id) ?? -99) < M1_COOLDOWN) ev.cancel = true;
  else {
    hitAt.set(p.id, system.currentTick);
    meleeHit.set(p.id, { id: ev.hurtEntity.id, tick: system.currentTick });
  }
});
world.afterEvents.entityHitEntity.subscribe(({ damagingEntity: p, hitEntity: target }) => {
  try {
    if (p.typeId !== "minecraft:player" || isStunned(p) || !holding(p) || (target.typeId.startsWith("reality:") && target.typeId !== "reality:primordial")) return;
    if (system.currentTick - (cutAt.get(p.id) ?? -99) < M1_COOLDOWN) return;
    cutAt.set(p.id, system.currentTick);
    const c = UP(target.location, 1), aim = p.getRotation();
    for (const roll of [40, -40]) crescent(p.dimension, c, { yaw: aim.y, pitch: aim.x, roll, size: 2.4, variant: 3, face: 1 }, 7);
    particle(p.dimension, "reality:flash", c);
    fracture(p.dimension, c, 0.6, rand(60), 6);
    particle(p.dimension, "reality:shard", c);
    sfx(p.dimension, c, 1.35);
    shake(p, 0.15, 0.15);
  } catch {}
});

export {
  setSword,
  animate,
  cutting,
  cutSword,
  sheathe,
  unsheathe,
  noto,
  draw,
  combos,
  comboBurst,
  swing,
};
