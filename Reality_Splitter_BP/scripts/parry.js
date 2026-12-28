import { quip } from "./quips.js";
// ---------- auto parry: a phantom meets each blow from the side it comes from; five stance ----------
import { voice } from "./voice.js";
import { world, system, MolangVariableMap } from "@minecraft/server";
import { SWORDS, holding, sfx, flat, yawOf, add, particle, glass, shake, stance, STANCE_MAX, skillDamage, stunned, STUN_TICKS } from "./config.js";
import { canParry, breakStance } from "./stagger.js";
import { spawnFx, remove } from "./effects.js";
import { notify, drawHud } from "./sanity.js";
import { executing } from "./insanity.js";
import { getSanity, setSanity } from "./sanity.js";
import { hurt } from "./effects.js";
import { meditating, breakFocus } from "./features.js";

const REGEN_TICKS = 200; // one point every 10 s
const SAME_BLOW = 8;     // hits this close together are caught by the same parry
const CAUSES = new Set(["entityAttack", "projectile", "entityExplosion"]);
const parried = new Map(); // player id -> tick of the last parry
const PERFECT_WINDOW = 8, PERFECT_REST = 15, PERFECT_DAMAGE = 6, PERFECT_GAIN = 8;
const guard = new Map(); // player id -> { at, clean }
export const parriedSince = (id, tick) => (parried.get(id) ?? -99) >= tick;

// tap sneak just before a blow lands for a perfect parry (mashing doesn't count).
// sneak and jump are the only keys a script can hear
world.afterEvents.playerButtonInput.subscribe(({ player, button, newButtonState }) => {
  if (button !== "Sneak" || newButtonState !== "Pressed" || !holding(player) || executing.has(player.id)) return;
  const id = player.id, now = system.currentTick;
  guard.set(id, { at: now, clean: now - (guard.get(id)?.at ?? -99) >= PERFECT_REST });
});
world.afterEvents.itemStartUse.subscribe(({ source, itemStack }) => {
  if (!SWORDS.has(itemStack.typeId) || executing.has(source.id)) return;
  if (meditating.has(source.id)) breakFocus(source.id, system.currentTick); // using the sword ends the meditation
});

function counter(player, by, from, source) {
  show(player, source, false);
  voice(player, "parry");
  const dim = player.dimension, at = add(from, { x: 0, y: 1, z: 0 }, 1);
  for (let i = 0; i < 3; i++) particle(dim, "reality:parry_line", at);
  sfx(dim, at, 0.95);
  shake(player, 0.5, 0.2);
  if (by.isValid) hurt(player, dim, at, 2.5, PERFECT_DAMAGE);
  if (getSanity(player) < 100) setSanity(player, getSanity(player) + PERFECT_GAIN);
  notify(player, "\u00a7f\u00a7lPERFECT");
  quip(player, "parry");
  drawHud(player);
}
const regenAt = new Map(); // player id -> tick the next point returns

// a phantom steps out beside you and takes the blow on its blade
const SIDE = 1.0, FORWARD = 1.65; // blocks; its animation slides out from your body by the same amounts
const LIFE = 12;                  // ticks
const lastSide = new Map();       // player id -> side the last level blow was caught on (1 right, -1 left)

function show(player, from, broken) {
  const at = player.location, dim = player.dimension;
  const to = flat({ x: from.x - at.x, z: from.z - at.z });
  const right = { x: -to.z, y: 0, z: to.x }; // your right when you face the blow
  const height = from.y - at.y;
  // poses: 0 sweeps in from the right, 1 from the left, 2 high guard, 3 low guard (2 and 3 stand on the right)
  let pose = height > 0.9 ? 2 : height < -0.7 ? 3 : -1, side = 1;
  if (pose < 0) {
    const view = flat(player.getViewDirection());
    // a blow from your side: stand where you can see it; otherwise take turns left and right
    if (Math.abs(view.x * to.x + view.z * to.z) < 0.7) side = right.x * view.x + right.z * view.z >= 0 ? 1 : -1;
    else side = -(lastSide.get(player.id) ?? -1);
    lastSide.set(player.id, side);
    pose = side > 0 ? 0 : 1;
  }
  const lift = Math.max(-0.4, Math.min(0.5, height * 0.5));
  const spot = add(add({ x: at.x, y: at.y + lift, z: at.z }, to, FORWARD), right, SIDE * side);
  const phantom = spawnFx("reality:parry", dim, spot, { yaw: yawOf(to), pose, life: LIFE / 20, broken });
  if (phantom) system.runTimeout(() => remove(phantom), LIFE);
  // the clash lands where the blade crosses in front of you, a beat after the phantom appears
  const contact = add(add({ x: at.x, y: at.y + [1.45, 1.45, 2.0, 0.7][pose], z: at.z }, to, 1.55), right, 0.2 * side);
  system.runTimeout(() => {
    particle(dim, "reality:flash", contact);
    particle(dim, "reality:parry_line", contact);
    system.runTimeout(() => particle(dim, "reality:parry_line", contact), 2);
    particle(dim, "reality:clash_ring", contact);
    const away = new MolangVariableMap();
    away.setFloat("variable.dx", to.x);
    away.setFloat("variable.dz", to.z);
    try { dim.spawnParticle("reality:clash_spark", contact, away); } catch {}
    try { dim.playSound("reality.clash", contact, { pitch: 0.94 + Math.random() * 0.12 }); } catch {}
    if (broken) {
      particle(dim, "reality:shard", contact);
      particle(dim, "reality:m1_sparks", contact);
      glass(dim, contact, 0.7, 1);
    }
    if (player.isValid) shake(player, broken ? 0.45 : 0.2, broken ? 0.3 : 0.12);
  }, 2);
}

world.beforeEvents.entityHurt?.subscribe((ev) => {
  const player = ev.hurtEntity, source = ev.damageSource;
  if (ev.cancel || skillDamage || player.typeId !== "minecraft:player" || !CAUSES.has(source.cause)) return;
  const by = source.damagingProjectile ?? source.damagingEntity;
  if (!by || by.id === player.id || source.damagingEntity?.id === player.id || executing.has(player.id) || !holding(player) || !canParry(player)) return;
  const id = player.id, now = system.currentTick;
  if (now - (parried.get(id) ?? -99) < SAME_BLOW) { ev.cancel = true; return; }
  if (meditating.has(id)) return; // wide open
  const left = stance.get(id) ?? STANCE_MAX;
  if (left <= 0) return; // no stance left: the hit lands, perfect timing or not
  const block = guard.get(id);
  if (block?.clean && now - block.at <= PERFECT_WINDOW) { // costs no stance
    ev.cancel = true;
    parried.set(id, now);
    guard.delete(id);
    let at, from;
    try { at = { ...by.location }; } catch { at = add(player.location, player.getViewDirection()); }
    // the phantom faces the shooter; the counter strike still lands where it did before
    try { from = { ...(source.damagingEntity ?? by).location }; } catch { from = at; }
    system.run(() => { if (player.isValid) counter(player, by, at, from); });
    return;
  }
  ev.cancel = true;
  parried.set(id, now);
  stance.set(id, left - 1);
  if (left === STANCE_MAX) regenAt.set(id, now + REGEN_TICKS);
  if (left === 1) stunned.set(id, now + STUN_TICKS); // broken from this tick on
  let from;
  // judge the direction by the shooter, not by an arrow that is already touching you
  try { from = { ...(source.damagingEntity ?? by).location }; } catch { from = add(player.location, player.getViewDirection()); }
  system.run(() => { // effects can't run inside a before event
    if (!player.isValid) return;
    show(player, from, left === 1);
    if (left === 1) {
      breakStance(player);
      try { player.dimension.playSound("reality.stance_break", player.location, { volume: 2 }); } catch {}
      notify(player, "§c§lStance broken");
      voice(player, "broken");
    }
    drawHud(player);
  });
});

system.runInterval(() => {
  const now = system.currentTick;
  for (const player of world.getAllPlayers()) {
    const id = player.id, left = stance.get(id) ?? STANCE_MAX;
    if (left >= STANCE_MAX || now < (regenAt.get(id) ?? 0)) continue;
    stance.set(id, left + 1);
    regenAt.set(id, now + REGEN_TICKS);
    drawHud(player);
  }
}, 10);

const reset = (id) => { stance.delete(id); parried.delete(id); regenAt.delete(id); guard.delete(id); lastSide.delete(id); };
world.afterEvents.entityDie.subscribe(({ deadEntity }) => {
  try { if (deadEntity.typeId === "minecraft:player") reset(deadEntity.id); } catch {}
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => reset(playerId));
