import { quip } from "./quips.js";
import { voice } from "./voice.js";
import { debug } from "./config.js";
import { startCooldown, holdCooldown, isReady } from "./cooldowns.js";
import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { ACTION_TICKS, SKILL_COOLDOWN, charges, lensHeld, acting, busy, readyAt, rifts, add, rand, flat, UP, yawOf, particle, sound, sfx, glass, shake, finisher, holding, isSheathed } from "./config.js";
import { hitbox, cylinder, lane, fair } from "./hitbox.js";
import { notify, spend } from "./sanity.js";
import { spawnFx, remove, dissolve, crescent, ground, omen, light, emit, fracture, facing, lightning, voidfall, addSlash, sourAt, CUT_ANGLES } from "./effects.js";
import {
  animate,
  draw,
  cutting,
  combos,
  comboBurst,
} from "./sword.js";
import {
  startWisps,
  addWisp,
  releaseWisps,
  echo,
  echoCut,
  wisps,
} from "./combat_fx.js";

import { openSky } from "./sky.js";
import { splitWindup, splitFall } from "./split_fx.js";
import { executing } from "./insanity.js";
import { breakSeal } from "./seals.js";

// ---------- skill 1 ----------
function flurry(player) {
  if (!isReady(player.id, "flurry")) return; // its icon shows the wait
  startCooldown(player.id, "flurry", SKILL_COOLDOWN.flurry);
  if (spend(player, "flurry")) return;
  quip(player, "flurry");
  animate(player, "flurry");
  voice(player, "flurry");
  startWisps(player);
  voidfall(player, 76);
  omen(player, "§5§l乱れ斬り", "§dFlurry");
  sound(player.dimension, "mob.warden.heartbeat", player.location);
  const camera = (args) => { if (player.isValid && !busy.has(player.id)) lens(player, args); };

  // ignition: the ground marks him, and whatever stands close is lifted into the storm
  const start = player.dimension, feet = player.location;
  emit(start, "reality:rend_sigil", UP(feet, 0.1), { size: 4.5, life: 1.2 });
  emit(start, "reality:rend_wave", UP(feet, 0.15), { size: 7 });
  emit(start, "reality:rend_gather", UP(feet, 1.1), { radius: 4, count: 40 });
  emit(start, "reality:rend_flare", UP(player.getHeadLocation(), -0.4), { size: 5 });
  const lifted = [];
  try {
    for (const e of start.getEntities({ location: feet, maxDistance: 7,
      excludeTypes: ["minecraft:player", "minecraft:item", "minecraft:xp_orb"], excludeFamilies: ["reality_fx", "inanimate"] })) {
      if (e.typeId === "reality:primordial") continue; // it is not lifted
      try { e.addEffect("levitation", 66, { amplifier: 0, showParticles: false }); lifted.push(e); } catch {}
    }
  } catch {}
  camera("fov_set 92");
  system.runTimeout(() => camera("fov_set 84 2.6 linear"), 4);

  const wounds = []; // where space has cracked, to give way together at the end
  let n = 0;
  const run = system.runInterval(() => {
    if (!player.isValid) return system.clearRun(run);
    const dim = player.dimension;
    if (n++ >= 30) {
      system.clearRun(run);
      // one held breath, then everything gives way
      emit(dim, "reality:rend_gather", UP(player.location, 1.1), { radius: 5, count: 50 });
      sound(dim, "reality.windup", player.location);
      system.runTimeout(() => flurryFinale(player, wounds, lifted), 6);
      return;
    }
    const ball = wisps.get(player.id); // the ball forms around you, then stays put
    if (ball && !ball.end) ball.center = player.location;
    const angle = Math.random() * Math.PI * 2;
    const rise = Math.random() * 1.15 - 0.15, level = Math.sqrt(1 - rise * rise);
    const out = { x: Math.cos(angle) * level, y: rise, z: Math.sin(angle) * level };
    const at = add(add(player.location, { x: 0, y: 1.2, z: 0 }), out, 2.5 + Math.random() * 3.5);
    addSlash(player, at, { yaw: Math.atan2(-out.x, out.z) * 180 / Math.PI, pitch: -Math.asin(rise) * 180 / Math.PI,
      roll: rand(180), size: 2.2 + Math.random() * 2, variant: Math.random() < 0.5 ? 1 : 5 }, out);
    echoCut(player, at, n);
    if (n % 4 === 1) addWisp(player, at); // eight wisps slip out of the cuts
    if (n % 3 === 0) { // every third cut leaves a wound in place of the flash
      const wound = add(at, out, 1.6);
      wounds.push(wound);
      fracture(dim, wound, 0.8 + Math.random() * 0.6, rand(180), 4);
      emit(dim, "reality:rend_glass", wound, { spread: 0.3, power: 1.3, count: 7 });
    } else particle(dim, "reality:flash", at);
    emit(dim, "reality:rend_flare", at, { size: 1.6 + n * 0.07 });

    // the cyclone: blade arcs wheeling round him, faster and wider as it builds
    if (n % 2 === 0) {
      const turn = n % 4 === 0 ? 1 : -1;
      emit(dim, "reality:flurry_swirl", UP(player.location, 0.25 + (n % 6) * 0.2), { size: 2.6 + n * 0.08, spin: turn * (500 + n * 18) });
      particle(dim, "reality:vortex", UP(player.location, 0.2));
    }
    const a = n * 0.75, rim = { x: Math.cos(a) * 3.2, y: 0.4 + (n % 5) * 0.4, z: Math.sin(a) * 3.2 };
    emit(dim, "reality:rend_streak", add(player.location, rim), { dx: -Math.sin(a), dy: 0.15, dz: Math.cos(a) });
    if (n % 6 === 0) emit(dim, "reality:rend_ember", player.location, { spread: 3.5, count: 18 });
    if (n > 20) { // the last third doubles its cuts
      const mirror = add(player.location, { x: -out.x * 3, y: 1.2 + rise, z: -out.z * 3 });
      crescent(dim, mirror, { yaw: rand(180), pitch: rand(40), roll: rand(180), size: 3, variant: 3 }, 7);
      sfx(dim, mirror, 0.7 + (n - 20) * 0.03);
    }
    sfx(dim, at, 0.9 + Math.random() * 0.1);
    shake(player, 0.05 + n * 0.006, 0.15);
    if (n % 5 === 0) cleave(player, dim, cylinder(player.location, 6, 1, 6), 2, new Set());
  }, 2);
}
const FLURRY_FINAL = 5;
function flurryFinale(player, wounds, lifted) {
  if (!player.isValid) return;
  const dim = player.dimension, feet = player.location, forward = flat(player.getViewDirection());
  const camera = (args) => { if (player.isValid && !busy.has(player.id)) lens(player, args); };
  camera("fov_set 104");
  system.runTimeout(() => lens(player, "fov_clear 0.7 out_cubic"), 3);
  comboBurst(dim, UP(feet, 0.2));
  for (const w of wounds) emit(dim, "reality:void_shard", w, { size: 1.3, count: 9 });
  // the last cut goes all the way round: tears snap open one after another into a level ring about him
  const TEARS = 10, RADIUS = 4.5, turned = yawOf(forward) * Math.PI / 180;
  for (let i = 0; i < TEARS; i++) {
    // starts at his right hand and sweeps across the front
    const a = turned + Math.PI + i / TEARS * Math.PI * 2, o = { x: Math.cos(a), y: 0, z: Math.sin(a) };
    system.runTimeout(() => {
      const at = add(UP(feet, 1.2), o, RADIUS);
      emit(dim, "reality:rend_rift_flat", at, { len: 1.6, width: 0.55, life: 1.1 });
      emit(dim, "reality:rend_glass", at, { spread: 0.6, power: 2, count: 6 });
      if (i % 2 === 0) fracture(dim, add(UP(feet, 1.2), o, RADIUS - 0.5), 1.2, 0, 4);
    }, Math.floor(i / 2));
  }
  // six of him hold the finished cut, backs to the middle
  for (let i = 0; i < 6; i++) {
    const b = i / 6 * Math.PI * 2 + 0.5, q = { x: Math.cos(b), y: 0, z: Math.sin(b) };
    echo(dim, add(feet, q, 3.6), yawOf(q), 4, 22);
  }
  // one wide level slash straight ahead
  const eye = player.getHeadLocation(), mid = add(eye, forward, 4.5);
  crescent(dim, mid, { ...facing(eye, mid), roll: 0, size: 9, variant: 3 }, 14);
  emit(dim, "reality:rend_flare", mid, { size: 15 });
  emit(dim, "reality:rend_wave", UP(feet, 0.15), { size: 11 });
  emit(dim, "reality:rend_petal", UP(feet, 3), { spread: 4.5, count: 55 });
  // something on the other side looks through, once
  emit(dim, "reality:void_eye", add(UP(eye, 1.1), forward, 7), { size: 2.1 });
  finisher(dim, mid, 0.9);
  glass(dim, feet, 0.55, 2);
  sound(dim, "mob.warden.heartbeat", feet);
  shake(player, 1.1, 0.5);
  for (const e of lifted) try { if (e.isValid) e.removeEffect("levitation"); } catch {} // and drops them
  cleave(player, dim, cylinder(feet, 7, 1, 6), FLURRY_FINAL, new Set());
}

// ---------- skill 2 ----------
function heavenly(player) {
  if (!isReady(player.id, "heaven")) return; // its icon shows the wait
  startCooldown(player.id, "heaven", SKILL_COOLDOWN.heaven);
  if (spend(player, "heaven")) return;
  holdCooldown(player.id, "heaven"); // the wait only begins once the giant rift is gone
  quip(player, "heaven");
  breakSeal(player, "heaven");
  animate(player, "heaven");
  voice(player, "heaven");
  omen(player, "§d§lGreat Split", "§dVertical Severance Of Space");
  const forward = flat(player.getViewDirection());
  const yaw = player.getRotation().y;
  const start = add(player.location, forward, 4);
  const dim = player.dimension;
  splitWindup(player, start, forward);
  system.runTimeout(() => {
    if (!player.isValid || executing.has(player.id)) // no rift will open, so don't leave it locked
      return startCooldown(player.id, "heaven", SKILL_COOLDOWN.heaven);
    // A colossal rectangular cut: the client geometry is deliberately oversized
    // so the plane reads as a horizon-to-heavens dimensional incision.
    const blade = spawnFx("reality:line", dim, add(start, forward, 6), { yaw });
    particle(dim, "reality:ring", UP(start, 0.2));
    try { dim.playSound("reality.unsheath", start, { pitch: 0.6, volume: 3 }); } catch {}
    try { dim.playSound("reality.break", start, { pitch: 0.55, volume: 3 }); } catch {}
    // the hitbox is the wall the cut draws: 64 long, 4 wide, 34 tall
    const struck = hitbox(player, dim, lane(UP(start, 15), UP(add(start, forward, 64), 15), 2, 17), 10, new Set());
    for (let d = 4; d <= 64; d += 8) {
      const base = add(start, forward, d);
      // A sparse pressure ripple follows the single colossal cut; no extra mini-slashes.
      particle(dim, "reality:implode", UP(base, 2));
    }
    splitFall(player, start, forward, struck.map((h) => h.at));
    // the line holds while the sky tears along it, then the crack is all that is left
    openSky(player, forward, yaw);
    sound(dim, "reality.windup", player.location);
    system.runTimeout(() => remove(blade), 16); // out of the way before something looks through
    system.runTimeout(() => { if (player.isValid) sound(dim, "reality.gate", player.location); }, 34);
    if (player.isValid) try { player.runCommand("camerashake add @s 0.55 1.2 positional"); } catch {}
  }, 12);
}

// ---------- safe movement ----------
const PASSABLE = new Set(["minecraft:light_block_10", "minecraft:light_block_15", "minecraft:water", "minecraft:flowing_water", "minecraft:short_grass", "minecraft:tall_grass",
  "minecraft:fern", "minecraft:large_fern", "minecraft:snow_layer", "minecraft:torch", "minecraft:poppy",
  "minecraft:dandelion", "minecraft:vine", "minecraft:deadbush", "minecraft:seagrass", "minecraft:tall_seagrass", "minecraft:kelp"]);
/** Is there room for a player's whole body at pos? strict also checks right at the feet. */
function fits(dim, pos, strict = true) {
  for (const h of strict ? [0.05, 1, 1.79] : [0.6, 1.2, 1.79])
    for (const dx of [-0.29, 0.29])
      for (const dz of [-0.29, 0.29]) {
        try {
          const block = dim.getBlock({ x: Math.floor(pos.x + dx), y: Math.floor(pos.y + h), z: Math.floor(pos.z + dz) });
          if (!block || !(block.isAir || PASSABLE.has(block.typeId))) return false;
        } catch { return false; }
      }
  return true;
}

// where the blink would put you: walks the view line a step at a time and stops at the first wall
const BLINK_RANGE = 28;
function aimBlink(player) {
  const dim = player.dimension;
  const start = player.location;
  const step = add({ x: 0, y: 0, z: 0 }, player.getViewDirection(), 0.35);
  let at = start;
  for (let i = 0; i < BLINK_RANGE / 0.35; i++) {
    let next = add(at, step, 1);
    if (!fits(dim, next, next.y < start.y)) next = { x: next.x, y: at.y, z: next.z };
    if (!fits(dim, next, next.y < start.y)) break;
    at = next;
  }
  if (at.y < start.y && start.y - at.y < 0.1) at = { x: at.x, y: start.y, z: at.z };
  return Math.hypot(at.x - start.x, at.y - start.y, at.z - start.z) < 1 ? undefined : at;
}
// only the swordsman sees the landing marker
function showAim(player) {
  const at = aimBlink(player);
  if (!at) return;
  try {
    player.spawnParticle("reality:aim_ring", UP(at, 0.08));
    player.spawnParticle("reality:aim_mark", UP(at, 0.45));
  } catch {}
}

// a 3D glitch clone: it builds itself out of slices, stutters, then breaks apart
function glitchClone(dim, pos, yaw, pose, ticks = 20) {
  const e = spawnFx("reality:phantom", dim, pos, { yaw, pose, life: ticks / 20 });
  if (e) system.runTimeout(() => remove(e), ticks);
  particle(dim, "reality:glitch", UP(pos, 1));
}

const BLINK_DELAY = 4; // long enough to see your clones run ahead, short enough to still feel instant
const BLINK_BREAK = 18; // the beat of stillness ends here
function blink(player) {
  const dim = player.dimension;
  const start = player.location;
  if (!isReady(player.id, "blink")) return; // its icon shows the wait
  const at = aimBlink(player);
  if (!at) return notify(player, "§cSomething is in the way");
  startCooldown(player.id, "blink", SKILL_COOLDOWN.blink);
  if (spend(player, "blink")) return;
  quip(player, "blink");
  animate(player, "rift");
  const path = { x: at.x - start.x, y: at.y - start.y, z: at.z - start.z };
  const distance = Math.hypot(path.x, path.y, path.z);
  const forward = flat(path), side = { x: -forward.z, y: 0, z: forward.x }, yaw = yawOf(forward);
  // clones stay short of both ends and to alternating sides, so none of them fills the camera
  const count = Math.max(1, Math.min(5, Math.floor(distance / 3.5)));
  const first = Math.min(2.5, distance / 2), last = Math.max(first, distance - 3);
  const spots = []; // where the stillness will break
  for (let i = 0; i < count; i++) {
    const d = count === 1 ? first : first + (last - first) * (i / (count - 1));
    const ghost = add(add(start, path, d / distance), side, (i % 2 ? -1 : 1) * 0.8);
    const wait = Math.floor(i * BLINK_DELAY / count);
    spots.push(UP(ghost, 1.1));
    system.runTimeout(() => glitchClone(dim, ghost, yaw, i % 5, BLINK_BREAK - wait), wait);
  }
  for (let d = 1; d < distance; d += 1.5)
    system.runTimeout(() => particle(dim, "reality:glitch", UP(add(start, path, d / distance), 0.9)), Math.floor(d / 6));
  sound(dim, "reality.warp_out", start);
  system.runTimeout(() => {
    if (!player.isValid || player.dimension.id !== dim.id) return;
    player.teleport(at);
    particle(dim, "reality:glitch", UP(at, 0.2));
    particle(dim, "reality:ring", UP(at, 0.2));
    sound(dim, "reality.warp_in", at);
    glass(dim, at, 1.9, 0.5);
    shake(player, 0.12, 0.15);
    // everything goes still: mobs on the path freeze and cuts hang where the clones stand
    const mid = UP(add(start, path, 0.5), 1);
    for (const e of dim.getEntities({ location: mid, maxDistance: distance / 2 + 3, excludeTypes: ["minecraft:player", "minecraft:item", "minecraft:xp_orb"], excludeFamilies: ["reality_fx"] }))
      try { if (fair(e, player)) e.addEffect("slowness", BLINK_BREAK - BLINK_DELAY, { amplifier: 10, showParticles: false }); } catch {}
    for (const n of [-1, 1]) spots.push(add(UP(at, 1.2), add(forward, side, n * 0.6), 2.8));
    spots.forEach((p, i) => crescent(dim, p, { ...facing(player.getHeadLocation(), p), roll: CUT_ANGLES[i % CUT_ANGLES.length], size: 2.4, variant: 3 }, BLINK_BREAK - BLINK_DELAY));
    try { dim.playSound("reality.ready", at, { pitch: 1.15, volume: 2 }); } catch {}
  }, BLINK_DELAY);
  system.runTimeout(() => { // and shatters at once
    for (const p of spots) {
      fracture(dim, p, 1.6, rand(90), 10);
      emit(dim, "reality:rend_glass", p, { spread: 0.5, power: 2.2, count: 10 });
      particle(dim, "reality:flash", p);
    }
    try { dim.playSound("reality.break", at, { pitch: 1.4, volume: 3 }); } catch {}
    if (player.isValid) shake(player, 0.45, 0.25);
  }, BLINK_BREAK);
}

// ---------- reality rift ----------
// the sword draws a line in the air, and the world peels open along it
function cutGate(dim, at, yaw) {
  crescent(dim, UP(at, 2.2), { yaw, roll: 90, size: 3.4, variant: 3 }, 9);
  sound(dim, "random.glass", at);
  sfx(dim, at, 0.7);
  const gate = { entity: undefined };
  system.runTimeout(() => {
    gate.entity = spawnFx("reality:gate", dim, at, { yaw });
    fracture(dim, UP(at, 2.2), 3.2, 90, 14);
    particle(dim, "reality:flash", UP(at, 2.2));
    particle(dim, "reality:ring", UP(at, 0.15));
    sound(dim, "reality.gate", at);
    sound(dim, "reality.windup", at);
  }, 4);
  return gate;
}
// everything holds still while cracks creep over the gate, then it all goes at once
function sealGate(dim, gate, at) {
  const mid = UP(at, 2.2);
  [[1.4, 10], [2.4, 75], [3.6, 135]].forEach(([size, roll], i) => system.runTimeout(() => {
    fracture(dim, mid, size, roll, 0);
    try { dim.playSound("reality.charge", at, { pitch: 0.7 + i * 0.35, volume: 1.5 }); } catch {}
  }, i * 4));
  system.runTimeout(() => {
    remove(gate.entity);
    fracture(dim, mid, 4.5, 45, 28);
    emit(dim, "reality:rend_glass", mid, { spread: 1.6, power: 3, count: 34 });
    emit(dim, "reality:rend_flare", mid, { size: 9 });
    emit(dim, "reality:rend_wave", UP(at, 0.15), { size: 6 });
    emit(dim, "reality:tear_debris", UP(at, 0.2), {});
    particle(dim, "reality:ring", UP(at, 0.15));
    try { dim.playSound("reality.break", at, { pitch: 1.2, volume: 3 }); } catch {}
    glass(dim, at, 0.8, 1);
    for (const p of world.getAllPlayers())
      if (p.dimension.id === dim.id && Math.hypot(p.location.x - at.x, p.location.z - at.z) < 14) shake(p, 0.35, 0.3);
  }, 14);
}
function openRift(player, pos, dimensionId) {
  if (!isReady(player.id, "rift")) return; // its icon shows the wait
  startCooldown(player.id, "rift", SKILL_COOLDOWN.rift);
  if (spend(player, "rift")) return;
  quip(player, "rift");
  const dim = player.dimension;
  const forward = flat(player.getViewDirection());
  const yaw = player.getRotation().y;
  let at = player.location;
  for (let d = 0.5; d <= 3; d += 0.5) {
    const next = add(player.location, forward, d);
    if (!fits(dim, next, false)) break;
    at = next;
  }
  animate(player, "rift");
  const gate = cutGate(dim, at, yaw);
  rifts.push({ gate, dim, at, pos, dimensionId, owner: player.id, born: system.currentTick });
  notify(player, "§dWalk into the rift. It closes in 15 seconds.");
}

/** After a long teleport, wait for the chunk, then move the player out of any blocks. */
function settle(player, pos) {
  let tries = 0;
  const run = system.runInterval(() => {
    if (!player.isValid || ++tries > 60) return system.clearRun(run);
    const dim = player.dimension;
    const { min, max } = dim.heightRange;
    let loaded;
    try { loaded = dim.getBlock({ x: pos.x, y: Math.min(max - 2, Math.max(min, pos.y)), z: pos.z }); } catch {}
    if (!loaded) return;
    system.clearRun(run);
    if (fits(dim, pos)) return;
    for (let y = Math.floor(pos.y) + 1; y < max - 1; y++)
      if (fits(dim, { x: pos.x, y, z: pos.z })) return player.teleport({ x: pos.x, y, z: pos.z });
    for (let y = Math.floor(pos.y) - 1; y > min; y--)
      if (fits(dim, { x: pos.x, y, z: pos.z })) return player.teleport({ x: pos.x, y, z: pos.z });
  }, 2);
}

function warp(player, pos, dimensionId) {
  particle(player.dimension, "reality:flash", add(player.location, { x: 0, y: 1, z: 0 }, 1));
  try {
    player.addEffect("slow_falling", 200, { showParticles: false });
    player.addEffect("resistance", 100, { amplifier: 4, showParticles: false });
    player.teleport(pos, { dimension: world.getDimension(dimensionId) });
  } catch { return player.sendMessage("§cThe rift could not open there."); }
  sound(player.dimension, "reality.warp_in", pos);
  settle(player, pos);
  // arrival: a second tear opens behind you, then seals
  system.runTimeout(() => {
    if (!player.isValid) return;
    const dim = player.dimension;
    const behind = add(player.location, flat(player.getViewDirection()), -2.6);
    const exit = { entity: spawnFx("reality:gate", dim, behind, { yaw: player.getRotation().y }) };
    particle(dim, "reality:glitch", UP(player.location, 0.3));
    system.runTimeout(() => sealGate(dim, exit, behind), 22);
  }, 20);
}

function tickRifts(tick) {
  for (let i = rifts.length - 1; i >= 0; i--) {
    const r = rifts[i];
    let closed = tick - r.born > 300;
    if (!closed && tick - r.born > 15) {
      for (const p of world.getAllPlayers()) {
        if (p.dimension.id !== r.dim.id) continue;
        const l = p.location;
        if (Math.hypot(l.x - r.at.x, l.z - r.at.z) > 0.9 || Math.abs(l.y - r.at.y) > 2) continue;
        warp(p, r.pos, r.dimensionId);
        if (p.id === r.owner) closed = true;
      }
    }
    if (closed) { sealGate(r.dim, r.gate, r.at); rifts.splice(i, 1); }
    else if (tick % 4 === 0) {
      particle(r.dim, "reality:glitch", add(r.at, { x: rand(0.8), y: 0.8 + Math.random() * 2.4, z: rand(0.8) }, 1));
      particle(r.dim, "reality:aura", add(r.at, { x: rand(1.4), y: Math.random() * 3, z: rand(1.4) }, 1));
    }
  }
}

const load = (p) => JSON.parse(p.getDynamicProperty("reality:spots") ?? "[]");
const save = (p, spots) => p.setDynamicProperty("reality:spots", JSON.stringify(spots));

async function menu(player) {
  const spots = load(player);
  const form = new ActionFormData().title("Reality Rift")
    .button("Enter coordinates").button("Save where I stand").button("Delete a saved spot");
  for (const s of spots) form.button(`${s.name}\n${s.x} ${s.y} ${s.z}`);
  const res = await form.show(player);
  if (res.canceled) return;
  const here = player.location;
  const now = { x: Math.floor(here.x), y: Math.floor(here.y), z: Math.floor(here.z) };

  if (res.selection === 0) {
    const r = await new ModalFormData().title("Coordinates")
      .textField("X", "0", { defaultValue: String(now.x) })
      .textField("Y", "64", { defaultValue: String(now.y) })
      .textField("Z", "0", { defaultValue: String(now.z) })
      .show(player);
    if (r.canceled) return;
    const [x, y, z] = r.formValues.map((v) => Number(String(v).trim() || NaN));
    if (![x, y, z].every(Number.isFinite)) return player.sendMessage("§cUse numbers only.");
    openRift(player, { x: Math.floor(x) + 0.5, y, z: Math.floor(z) + 0.5 }, player.dimension.id);
  } else if (res.selection === 1) {
    const r = await new ModalFormData().title("Save spot").textField("Name", "Base").show(player);
    if (r.canceled) return;
    spots.push({ name: String(r.formValues[0]).trim() || `Spot ${spots.length + 1}`, ...now, dim: player.dimension.id });
    save(player, spots);
    player.sendMessage("§aSpot saved.");
  } else if (res.selection === 2) {
    if (!spots.length) return player.sendMessage("Nothing saved yet.");
    const del = new ActionFormData().title("Delete which?");
    for (const s of spots) del.button(s.name);
    const r = await del.show(player);
    if (r.canceled) return;
    spots.splice(r.selection, 1);
    save(player, spots);
  } else {
    const s = spots[res.selection - 3];
    openRift(player, { x: s.x + 0.5, y: s.y, z: s.z + 0.5 }, s.dim);
  }
}

// ---------- heavy attack: hold use until charged, then attack ----------
const HEAVY_CHARGE = 10, HEAVY_GRACE = 20, HEAVY_COOLDOWN = 40, HEAVY_DAMAGE = 10, HEAVY_WAVE_DAMAGE = 7;
const armed = new Map(); // player id -> a full charge just released, still good for a moment
function tryHeavy(player) {
  const id = player.id, now = system.currentTick, slot = player.selectedSlotIndex;
  const c = charges.get(id), a = armed.get(id);
  const held = c && c.slot === slot && c.stopped === undefined && now - c.start >= HEAVY_CHARGE;
  // some devices ignore attack while use is held, so a click right after letting go counts too
  const released = a && a.slot === slot && now <= a.until;
  if (!(held || released) || busy.has(id) || acting.has(id) || now < (readyAt.get(id) ?? 0)) return false;
  charges.delete(id);
  armed.delete(id);
  lensHeld.delete(id); // the wind-up takes the lens straight from the charge
  heavy(player);
  return true;
}
const lens = (p, args) => { try { p.runCommand(`camera @s ${args}`); } catch {} };
// cut, and everything freshly caught by it flashes, splinters and staggers
function cleave(player, dim, shape, damage, done) {
  for (const { e, at } of hitbox(player, dim, shape, damage, done)) {
    emit(dim, "reality:rend_flare", at, { size: 3 });
    emit(dim, "reality:rend_glass", at, { spread: 0.3, power: 1.6, count: 8 });
    if (e.typeId !== "minecraft:player") try { e.addEffect("slowness", 10, { amplifier: 6, showParticles: false }); } catch {}
  }
}
const FREEZE = 5, STRIKE = 12; // ticks: blade raised and held, then down
// the floor splits outward from the impact, then heaves open with light and rubble
function tear(dim, from, forward) {
  const rot = Math.atan2(forward.z, forward.x) * 180 / Math.PI;
  for (let i = 0; i < 8; i++) system.runTimeout(() => {
    const probe = UP(add(from, forward, 1.2 + i * 1.8), 1), floor = ground(dim, probe);
    if (floor === probe) return; // nothing underneath to split
    const swell = Math.sin(Math.PI * (i + 1) / 10);
    emit(dim, "reality:heavy_scar", UP(floor, -0.05), { size: 1.6 + swell * 1.6, rot });
    emit(dim, "reality:tear_debris", floor, {});
    sfx(dim, floor, 0.55 + i * 0.05);
    system.runTimeout(() => {
      emit(dim, "reality:heavy_scar", UP(floor, -0.02), { size: 2.2 + swell * 2.2, rot: rot + rand(9) });
      emit(dim, "reality:rend_pillar", UP(floor, 0.6 + swell * 1.6), { width: 0.3 + swell * 0.4, height: 0.6 + swell * 1.6 });
      emit(dim, "reality:rend_ember", floor, { spread: 0.8, count: 8 });
    }, 4);
  }, i);
}
function heavy(player) {
  if (!debug.has(player.id)) readyAt.set(player.id, system.currentTick + HEAVY_COOLDOWN);
  startCooldown(player.id, "heavy", HEAVY_COOLDOWN);
  combos.delete(player.id);
  cutting.delete(player.id);
  if (spend(player, "heavy")) return;
  animate(player, "heavy");
  voice(player, "heavy");
  notify(player, "§d§l斬撃 Heavy");
  sound(player.dimension, "reality.windup", player.location);
  shake(player, 0.15, 0.3);
  // wind-up: the lens draws in as the air is pulled into the edge
  if (!busy.has(player.id)) lens(player, "fov_set 60 0.25 out_cubic");
  emit(player.dimension, "reality:rend_gather", UP(player.location, 1.1), { radius: 2.2, count: 28 });
  emit(player.dimension, "reality:rend_sigil", UP(player.location, 0.1), { size: 2.2, life: 0.6 });
  system.runTimeout(() => { // the freeze: the edge hangs overhead and nothing moves
    if (!player.isValid || executing.has(player.id) || !holding(player)) return;
    const dim = player.dimension, eye = player.getHeadLocation(), f = player.getViewDirection();
    if (!busy.has(player.id)) lens(player, "fov_set 46 0.08 out_cubic");
    emit(dim, "reality:iai_line", add(eye, f, 3), { roll: 80, len: 3.6, width: 0.05, sour: sourAt(dim, eye) });
    emit(dim, "reality:rend_flare", UP(add(eye, flat(f), 1.6), 1.1), { size: 1.4 });
    try { dim.playSound("reality.ready", eye, { pitch: 1.2, volume: 2 }); } catch {}
    for (const e of dim.getEntities({ location: add(eye, f, 6), maxDistance: 8, excludeTypes: ["minecraft:player", "minecraft:item", "minecraft:xp_orb"], excludeFamilies: ["reality_fx"] }))
      try { if (fair(e, player)) e.addEffect("slowness", STRIKE - FREEZE, { amplifier: 10, showParticles: false }); } catch {}
  }, FREEZE);
  system.runTimeout(() => { // the blade comes down
    if (!player.isValid || executing.has(player.id)) return;
    if (!holding(player)) return lens(player, "fov_clear");
    const dim = player.dimension, f = player.getViewDirection(), aim = player.getRotation(), forward = flat(f);
    const eye = player.getHeadLocation(), at = add(eye, f, 3), done = new Set();
    if (!busy.has(player.id)) lens(player, "fov_set 92");
    system.runTimeout(() => { if (player.isValid) lens(player, "fov_clear 0.35 out_cubic"); }, 2);
    crescent(dim, at, { yaw: aim.y + 65, pitch: 0, roll: 90, size: 5.5, variant: 0, face: 1 }, 10);
    crescent(dim, at, { yaw: aim.y + 65, pitch: 0, roll: 90, size: 7, variant: 3, face: 1 }, 9);
    addSlash(player, at, { yaw: aim.y, pitch: aim.x, roll: 70, size: 3.5 });
    // space itself is left split where the edge fell
    emit(dim, "reality:rend_rift", at, { dx: 0, dy: 1, dz: 0, len: 3.4, width: 0.6, life: 0.7 });
    emit(dim, "reality:rend_flare", at, { size: 7 });
    const floor = ground(dim, at);
    emit(dim, "reality:rend_glass", at, { spread: 0.8, power: 2, count: 18 });
    emit(dim, "reality:rend_ember", floor, { spread: 2, count: 20 });
    emit(dim, "reality:rend_wave", UP(floor, 0.1), { size: 6 });
    tear(dim, player.location, forward);
    comboBurst(dim, at);
    glass(dim, at, 1.2, 0.6);
    emit(dim, "reality:grav_wave", UP(floor, 0.15), { size: 6 });
    try { dim.playSound("reality.break", at, { pitch: 1.15, volume: 3 }); } catch {}
    sfx(dim, at, 0.5);
    shake(player, 0.8, 0.45);
    cleave(player, dim, lane(eye, add(eye, f, 5), 1.75, 2.5), HEAVY_DAMAGE, done);
    for (let i = 1; i <= 4; i++) system.runTimeout(() => { // a rending wave runs on ahead
      if (!player.isValid) return;
      const pos = add(eye, f, 3 + i * 2.5), base = ground(dim, pos);
      crescent(dim, pos, { yaw: aim.y, pitch: aim.x, roll: rand(12), size: 2.4 + i * 0.5, variant: i % 2 ? 0 : 4, face: 1 }, 6);
      fracture(dim, pos, 1.2, rand(90), 6);
      lightning(dim, pos, base);
      emit(dim, "reality:rend_streak", pos, { dx: f.x, dy: f.y, dz: f.z });
      emit(dim, "reality:rend_glass", pos, { spread: 0.4, power: 1.4, count: 6 });
      const height = 1 + i * 0.6; // the pillars climb as the wave runs out
      if (base !== pos) emit(dim, "reality:rend_pillar", UP(base, height), { width: 0.5, height });
      sfx(dim, pos, 0.8 + i * 0.1);
      cleave(player, dim, lane(add(eye, f, 0.5 + i * 2.5), add(eye, f, 3 + i * 2.5), 1.75, 1.75), HEAVY_WAVE_DAMAGE, done);
      if (i < 4) return;
      // the last step ends in a cross cut
      for (const roll of [45, -45]) crescent(dim, pos, { yaw: aim.y, pitch: aim.x, roll, size: 5, variant: 3, face: 1 }, 9);
      emit(dim, "reality:rend_flare", pos, { size: 9 });
      emit(dim, "reality:rend_wave", UP(base, 0.1), { size: 5 });
      comboBurst(dim, pos);
      glass(dim, pos, 0.8, 1);
      shake(player, 0.5, 0.25);
    }, i * 2);
  }, STRIKE);
}

export {
  flurry,
  heavenly,
  fits,
  blink,
  showAim,
  openRift,
  settle,
  warp,
  tickRifts,
  menu,
  HEAVY_CHARGE,
  HEAVY_GRACE,
  armed,
  tryHeavy,
  heavy,
};
