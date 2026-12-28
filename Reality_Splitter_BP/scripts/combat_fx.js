import { world, system, MolangVariableMap } from "@minecraft/server";
import {
  severed,
  add,
  rand,
  mix,
  flat,
  yawOf,
  UP,
  particle,
  sound,
  sfx,
  glass,
  holding, busy, survival
} from "./config.js";
import { notify } from "./sanity.js";
import {
  spawnFx,
  remove,
  dissolve,
  crescent,
  fracture,
  emit,
  ground,
  light,
  facing,
} from "./effects.js";

// ---------- severance: what the blade kills is cut out of reality ----------
const SPARED = new Set(["minecraft:player", "minecraft:ender_dragon", "minecraft:wither"]);
// silhouette left behind: 0 humanoid, 1 creeper, 2 four-legged, 3 anything else
const SHAPE_OF = new Map([
  "zombie husk drowned skeleton stray bogged parched wither_skeleton villager villager_v2 zombie_villager zombie_villager_v2 wandering_trader pillager vindicator evocation_illager witch piglin piglin_brute zombie_pigman enderman iron_golem snow_golem warden creaking",
  "creeper",
  "cow mooshroom pig sheep wolf cat ocelot fox goat horse donkey mule skeleton_horse zombie_horse llama trader_llama panda polar_bear camel camel_husk sniffer hoglin zoglin ravager armadillo",
].flatMap((names, shape) => names.split(" ").map((n) => [`minecraft:${n}`, shape])));
const TALL = [32, 26, 22, 16]; // silhouette height in pixels (16 = 1 block at size 1)
const EYE = [0.87, 0.85, 0.9, 0.7]; // eye height as a share of body height

// a crowd dying at once gets the lighter show, so a finale never buries the screen
let recent = [];
function crowded() {
  const now = system.currentTick;
  recent = recent.filter((t) => now - t < 20);
  recent.push(now);
  return recent.length > 3;
}
// what is left of it streams back into the scabbard
function claim(dim, from, player) {
  let age = 0;
  const run = system.runInterval(() => {
    if (!player.isValid || player.dimension.id !== dim.id) return system.clearRun(run);
    const k = ++age / 10;
    const at = UP(mix(from, UP(player.location, 0.8), k * k), Math.sin(k * Math.PI) * 1.2);
    particle(dim, "reality:wisp_halo", at);
    particle(dim, "reality:wisp_core", at);
    particle(dim, "reality:wisp_trail", at);
    if (age < 10) return;
    system.clearRun(run);
    emit(dim, "reality:rend_flare", at, { size: 1 });
    sound(dim, "reality.chime", at);
  }, 1);
}
function onFloor(dim, pos, fn) {
  const floor = ground(dim, pos);
  if (floor !== pos) fn(floor);
}
function sever(e, player) {
  const dim = e.dimension, pos = e.location;
  const shape = SHAPE_OF.get(e.typeId) ?? 3;
  const h = Math.max(0.3, e.getHeadLocation().y - pos.y) / EYE[shape];
  const size = Math.max(0.3, Math.min(4, h / (TALL[shape] / 16)));
  const mid = UP(pos, h * 0.5);
  const yaw = facing(player.getHeadLocation(), pos).yaw;
  // the earlier effect plays with it: cross cuts, ring and pixel dissolve
  const tall = Math.max(0.5, e.getHeadLocation().y - pos.y), chest = UP(pos, tall * 0.6);
  const cut = (variant, roll) => crescent(dim, chest, { yaw, roll, size: Math.min(5, tall * 1.6), variant }, 10);
  // turned 180 degrees so the silhouette faces the killer
  const husk = spawnFx("reality:severed", dim, pos, { yaw: yaw + 180, shape, size });
  e.remove(); // no corpse, no death animation
  if (husk) system.runTimeout(() => remove(husk), 41);
  light(dim, mid, 40);
  const lite = crowded(), span = Math.max(1.2, Math.min(4, tall));
  const toward = flat({ x: pos.x - player.location.x, z: pos.z - player.location.z });
  const behind = add(chest, toward, 0.45);
  // two tears snap open behind it, crossing where the blade went through
  const tear = (lean) => emit(dim, "reality:rend_rift", behind,
    { dx: -toward.z * 0.62 * lean, dy: 0.78, dz: toward.x * 0.62 * lean, len: span * 1.15, width: span * 0.2, life: 1.3 });
  emit(dim, "reality:rend_flare", chest, { size: span * 2.4 });
  emit(dim, "reality:rend_glass", chest, { spread: span * 0.25, power: 1.8, count: lite ? 6 : 18 });
  onFloor(dim, UP(pos, 0.5), (floor) => {
    emit(dim, "reality:rend_wave", UP(floor, 0.1), { size: span * 1.8 });
    if (!lite) emit(dim, "reality:heavy_scar", UP(floor, -0.04), { size: span * 0.9, rot: rand(180) });
  });
  if (!lite) {
    tear(1);
    system.runTimeout(() => tear(-1), 4);
    system.runTimeout(() => emit(dim, "reality:rend_flare", chest, { size: span * 1.6 }), 7);
    system.runTimeout(() => { // the halves part
      emit(dim, "reality:rend_glass", mid, { spread: span * 0.2, power: 2.6, count: 14 });
      emit(dim, "reality:rend_streak", mid, { dx: toward.x, dy: 0.2, dz: toward.z });
    }, 13);
    system.runTimeout(() => emit(dim, "reality:rend_gather", mid, { radius: span * 1.4, count: 26 }), 24);
  }
  system.runTimeout(() => { // gone: one last column, and the blade takes what remains
    onFloor(dim, UP(pos, 0.5), (floor) => {
      emit(dim, "reality:rend_pillar", UP(floor, span * 1.4), { width: span * 0.3, height: span * 1.4 });
      emit(dim, "reality:rend_ember", floor, { spread: span * 0.6, count: lite ? 6 : 18 });
    });
    emit(dim, "reality:rend_flare", mid, { size: span * 1.8 });
    if (!lite) emit(dim, "reality:rend_petal", UP(chest, 0.8), { spread: span * 0.6, count: 14 });
    claim(dim, mid, player);
  }, 36);
  cut(3, 35);
  sfx(dim, chest, 1.5);
  system.runTimeout(() => cut(3, -35), 4);
  system.runTimeout(() => cut(2, 20), 9);
  sound(dim, "random.glass", mid);
  // timed to the sprite frames (one frame per tick)
  system.runTimeout(() => sfx(dim, mid, 1.5), 7);  // the blade flares
  system.runTimeout(() => sfx(dim, mid, 0.7), 13); // the halves part
  system.runTimeout(() => {                        // they fold flat
    const vars = new MolangVariableMap();
    vars.setFloat("variable.h", tall * 0.6);
    vars.setFloat("variable.w", Math.max(0.25, tall * 0.25));
    vars.setFloat("variable.count", Math.min(220, Math.round(55 * tall)));
    try { dim.spawnParticle("reality:erase", chest, vars); } catch {}
    particle(dim, "reality:implode", mid);
  }, 29);
  system.runTimeout(() => sound(dim, "reality.warp_out", mid), 36);
}
// too great to cut out of the world, but the world still breaks where it falls
function fell(e, player) {
  const dim = e.dimension, pos = e.location, mid = UP(pos, 2);
  const toward = flat({ x: pos.x - player.location.x, z: pos.z - player.location.z });
  emit(dim, "reality:rend_flare", mid, { size: 18 });
  for (const lean of [1, -1]) emit(dim, "reality:rend_rift", mid,
    { dx: -toward.z * 0.7 * lean, dy: 0.72, dz: toward.x * 0.7 * lean, len: 9, width: 1.6, life: 2.4 });
  emit(dim, "reality:rend_glass", mid, { spread: 2.5, power: 3.5, count: 60 });
  for (let i = 0; i < 6; i++) system.runTimeout(() => {
    const a = i / 6 * Math.PI * 2, post = add(pos, { x: Math.cos(a), y: 0, z: Math.sin(a) }, 4);
    emit(dim, "reality:rend_pillar", UP(post, 5), { width: 0.9, height: 5 });
    emit(dim, "reality:rend_ember", post, { spread: 2, count: 16 });
    sfx(dim, post, 0.6 + i * 0.15);
  }, 6 + i * 3);
  system.runTimeout(() => {
    emit(dim, "reality:rend_wave", UP(pos, 0.2), { size: 14 });
    emit(dim, "reality:rend_flare", mid, { size: 14 });
    emit(dim, "reality:rend_petal", UP(pos, 5), { spread: 5, count: 70 });
    glass(dim, pos, 0.5, 2);
    claim(dim, mid, player);
  }, 28);
  sound(dim, "random.glass", mid);
}
// 2 sanity a kill when your mind is whole, climbing to 6 at -50; multi-kills in one burst are capped
const KILL_WINDOW = 15; // ticks (0.75 s) grouped as a single attack
const killBurst = new Map(); // player id -> { tick, count }
world.afterEvents.playerLeave.subscribe(({ playerId }) => { killBurst.delete(playerId); });
function feed(p) {
  if (!survival(p)) return;
  const tick = system.currentTick, prev = killBurst.get(p.id);
  const count = prev && tick - prev.tick <= KILL_WINDOW ? prev.count + 1 : 1;
  killBurst.set(p.id, { tick: prev && tick - prev.tick <= KILL_WINDOW ? prev.tick : tick, count });
  if (count > 2) return; // killing extra mobs in the same attack costs no more sanity
  const now = getSanity(p);
  const base = 2 + Math.round(4 * (SANITY_MAX - now) / (SANITY_MAX - SANITY_MIN));
  const cost = count === 1 ? base : Math.max(1, Math.round(base * 0.5));
  // mid-skill it stops one short of breaking, so the cutscene never starts on top of a skill
  const floor = busy.has(p.id) ? SANITY_MIN + 1 : SANITY_MIN;
  spend(p, "kill", Math.max(0, Math.min(cost, now - floor)));
}
world.afterEvents.entityDie.subscribe(({ deadEntity: e, damageSource }) => {
  try {
    const p = damageSource.damagingEntity;
    if (p?.typeId !== "minecraft:player" || e.typeId.startsWith("reality:")) return;
    // melee kills: sword in hand. sheathe kills: damaged by the blade this instant
    if (!holding(p) && system.currentTick - (severed.get(e.id) ?? -99) > 2) return;
    severed.delete(e.id);
    feed(p); // every kill by the blade costs sanity
    if (SPARED.has(e.typeId)) {
      if (e.typeId !== "minecraft:player") fell(e, p);
      return;
    }
    sever(e, p);
    notify(p, "§f§o斬 Severed from reality.", { soft: true });
  } catch (err) { console.warn(err); }
});

// ---------- wisps: born from skill 1's cuts, hover over them until sheathe or ultimate ----------
const wisps = new Map();  // player id -> { dim, center, list, end }
function startWisps(player) {
  wisps.set(player.id, { dim: player.dimension, center: player.location, list: [] });
}
function addWisp(player, from) {
  const w = wisps.get(player.id);
  if (!w || w.end) return;
  w.list.push({ born: system.currentTick, from });
  sound(w.dim, "particle.soul_escape", from);
}
// to: a fixed point to fly into; leave it out to be drawn into the scabbard at your hip
function releaseWisps(player, to, ticks = 10) {
  const w = wisps.get(player.id);
  if (w && !w.end) w.end = { at: system.currentTick, to, ticks };
}
// where wisp i floats: spread round the ball of cuts, half of them circling the other way
function hover(c, i, tick) {
  const a = i * 2.4 + tick * (i % 2 ? -1 : 1) * (0.032 + (i % 3) * 0.008);
  const r = 3.2 + (i % 3) * 1.1 + 0.4 * Math.sin(tick * 0.06 + i);
  const y = 1.1 + (i % 4) * 0.95 + 0.45 * Math.sin(tick * 0.09 + i * 1.7);
  return { x: c.x + Math.cos(a) * r, y: c.y + y, z: c.z + Math.sin(a) * r };
}
function tickWisps(player, tick) {
  const w = wisps.get(player.id);
  if (!w) return;
  if (player.dimension.id !== w.dim.id) return wisps.delete(player.id);
  const out = w.end ? Math.min(1, (tick - w.end.at) / w.end.ticks) : 0;
  const goal = w.end?.to ?? UP(player.location, 0.8);
  w.list.forEach((wisp, i) => {
    const t = Math.min(1, (tick - wisp.born) / 16);
    let at = mix(wisp.from, hover(w.center, i, tick), t * t * (3 - 2 * t));
    at = mix(at, goal, out * out);
    particle(w.dim, "reality:wisp_halo", at);
    particle(w.dim, "reality:wisp_core", at);
    particle(w.dim, "reality:wisp_trail", at);
    if ((tick + i * 2) % 5 === 0) particle(w.dim, "reality:wisp_flame", at);
  });
  if (out < 1) return;
  wisps.delete(player.id);
  particle(w.dim, "reality:flash", goal);
}

// ---------- afterimages: violet copies of the swordsman that dash in and cut ----------
// `life` sets when it starts to fade; pass a long one for a clone that must stay solid until removed
function echo(dim, pos, yaw, pose, ticks, life = ticks / 20) {
  const e = spawnFx("reality:echo", dim, pos, { yaw, pose, life });
  if (e) system.runTimeout(() => remove(e), ticks);
}
// one per cut, a blade's length short of it, crossing the circle so it never lands on the camera
function echoCut(player, at, n) {
  const c = player.location;
  const reach = Math.hypot(at.x - c.x, at.z - c.z), o = flat({ x: at.x - c.x, z: at.z - c.z });
  const r = Math.max(2.8, reach), turn = n % 2 ? 1 : -1;
  const f = flat({ x: -o.z * turn * 0.8 - o.x * 0.6, z: o.x * turn * 0.8 - o.z * 0.6 });
  const y = c.y + Math.min(3, Math.max(0, at.y - c.y - 1.2));
  echo(player.dimension, { x: c.x + o.x * r - f.x, y, z: c.z + o.z * r - f.z }, yawOf(f), n % 4, 12);
}


/** Reuse the exact mob severance animation on a player for the -50% execution cutscene. */
function severPlayer(player, pos, facingYaw) {
  const dim = player.dimension;
  const shape = 0; // humanoid silhouette
  const tall = 1.8;
  const h = tall / EYE[shape];
  const size = Math.max(0.3, Math.min(4, h / (TALL[shape] / 16)));
  const mid = UP(pos, h * 0.5);
  const chest = UP(pos, tall * 0.6);
  const cut = (variant, roll) => crescent(dim, chest, { yaw: facingYaw, roll, size: Math.min(5.5, tall * 1.9), variant }, 12);

  // Hide player model so the severed silhouette cutout takes their place for ~2 seconds
  try { player.runCommand("effect @s invisibility 3 0 true"); } catch {}

  const husk = spawnFx("reality:severed", dim, pos, { yaw: facingYaw + 180, shape, size });
  if (husk) system.runTimeout(() => remove(husk), 41);
  light(dim, mid, 42);
  cut(3, 35);
  sfx(dim, chest, 1.5);
  system.runTimeout(() => cut(3, -35), 4);
  system.runTimeout(() => cut(2, 20), 9);
  sound(dim, "random.glass", mid);
  system.runTimeout(() => sfx(dim, mid, 1.5), 7);
  system.runTimeout(() => sfx(dim, mid, 0.7), 13);
  system.runTimeout(() => {
    const vars = new MolangVariableMap();
    vars.setFloat("variable.h", tall * 0.6);
    vars.setFloat("variable.w", Math.max(0.25, tall * 0.25));
    vars.setFloat("variable.count", Math.min(220, Math.round(55 * tall)));
    try { dim.spawnParticle("reality:erase", chest, vars); } catch {}
    particle(dim, "reality:implode", mid);
  }, 29);
  system.runTimeout(() => sound(dim, "reality.warp_out", mid), 36);
}

export {
  sever,
  severPlayer,
  wisps,
  startWisps,
  addWisp,
  releaseWisps,
  hover,
  tickWisps,
  echo,
  echoCut,
};

import { SANITY_MAX, SANITY_MIN, getSanity, spend } from "./sanity.js";
