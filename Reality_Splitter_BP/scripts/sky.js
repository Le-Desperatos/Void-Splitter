// ---------- skill 2's sky: the torn slit and the eye behind it, until the blade is sheathed ----------
import { world, system, MolangVariableMap } from "@minecraft/server";
import { shake, SKILL_COOLDOWN } from "./config.js";
import { releaseCooldown } from "./cooldowns.js";
import { spawnFx, remove } from "./effects.js";
import { eyeLine } from "./quips.js";

const skies = new Map(); // player id -> { entity, dim, spot, base, f, yaw, age, closing }
const LIFE = 900; // ticks: the rift seals itself after 45 seconds
let onPulse = () => {};
export function setPulseHandler(fn) { onPulse = fn; }
let onRiftOpen = () => {};
export function setRiftOpenHandler(fn) { onRiftOpen = fn; }
// open rifts and the ground their gaze covers (a circle halfway between the caster's spot and the slit)
export const gazes = () => [...skies].filter(([, s]) => s.closing === undefined)
  .map(([owner, s]) => ({ owner, dim: s.dim, center: { x: s.base.x + s.f.x * 23, y: s.base.y, z: s.base.z + s.f.z * 23 } }));
const SKY_AHEAD = 46, SKY_UP = 36, HALF_W = 23, HALF_H = 54;
const rand = (n) => (Math.random() * 2 - 1) * n;
const flip = () => (Math.random() < 0.5 ? -1 : 1);
// it is torn into one place in the world and stays there
const skySpot = (s) => s.spot;
// a point on the slit: u across (-1..1 of its half width there), v up (-1..1), a little toward you
function onSlit(player, s, u, v, front = 2) {
  const c = skySpot(s), w = HALF_W * (1 - Math.abs(v) ** 1.25) * u;
  return { x: c.x - s.f.z * w - s.f.x * front, y: c.y + v * HALF_H, z: c.z + s.f.x * w - s.f.z * front };
}
function fx(dim, id, pos, values = {}) {
  try {
    const vars = new MolangVariableMap();
    for (const [key, value] of Object.entries(values)) vars.setFloat(`variable.${key}`, value);
    dim.spawnParticle(id, pos, vars);
  } catch {}
}
const play = (player, id, volume, pitch) => { try { player.dimension.playSound(id, player.location, { volume, pitch }); } catch {} };
const fog = (player, on) => {
  try { player.runCommand(on ? "fog @s push reality:sky_fog reality_sky" : "fog @s remove reality_sky"); } catch {}
};
const toward = (from, to) => {
  const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }, len = Math.hypot(d.x, d.y, d.z) || 1;
  return { dx: d.x / len, dy: d.y / len, dz: d.z / len, len };
};
function bolt(dim, from, to, steps = 6, jag = 3) {
  let a = from;
  for (let i = 1; i <= steps; i++) {
    const k = i / steps, j = i < steps ? jag : 0;
    const b = { x: from.x + (to.x - from.x) * k + rand(j), y: from.y + (to.y - from.y) * k + rand(j), z: from.z + (to.z - from.z) * k + rand(j) };
    const at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 }, vals = toward(a, b);
    fx(dim, "reality:sky_bolt_glow", at, vals);
    fx(dim, "reality:sky_bolt", at, vals);
    a = b;
  }
}
function edgeBolt(player, s) {
  const side = flip(), v = rand(0.7);
  bolt(s.dim, onSlit(player, s, side, v), onSlit(player, s, side * (1.7 + Math.random()), v + rand(0.35)), 5, 2.5);
}
function burst(player, s, count) {
  for (let i = 0; i < count; i++) fx(s.dim, "reality:sky_shard", onSlit(player, s, flip(), rand(0.85)));
}
// motes dragged out of the open air into the eye
function infall(player, s, count) {
  const c = onSlit(player, s, 0, 0);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, r = 30 + Math.random() * 16;
    const from = { x: c.x - s.f.z * Math.cos(a) * r, y: c.y + Math.sin(a) * r * 1.3, z: c.z + s.f.x * Math.cos(a) * r };
    const way = toward(from, c);
    fx(s.dim, "reality:sky_mote", from, { ...way, speed: way.len / 1.6 });
  }
}
// sounds that keep going belong to the rift's place, not to wherever the caster has walked
const playAt = (s, id, volume, pitch) => { try { s.dim.playSound(id, s.base, { volume, pitch }); } catch {} };
const near = (player, s) => Math.hypot(player.location.x - s.base.x, player.location.z - s.base.z) < 96;
// the ground the slit runs into: its height, and how wide the slit still is there
function findFloor(s) {
  try {
    const hit = s.dim.getBlockFromRay(s.spot, { x: 0, y: -1, z: 0 }, { maxDistance: 100, includeLiquidBlocks: true });
    if (!hit) return;
    const y = hit.block.y + 1.1, v = (y - s.spot.y) / HALF_H;
    if (Math.abs(v) < 1) return { y, width: HALF_W * (1 - Math.abs(v) ** 1.25) };
  } catch {}
}
const groundAt = (s, u) => ({ x: s.spot.x - s.f.z * s.floor.width * u, y: s.floor.y, z: s.spot.z + s.f.x * s.floor.width * u });
// where it meets the ground, the ground comes apart too
function wound(s, t) {
  if (t >= 40 && !s.floor && t % 20 === 0) s.floor = findFloor(s);
  if (!s.floor) return;
  if (t % 3 === 0) fx(s.dim, "reality:sky_ember", groundAt(s, rand(1)), { dx: 0, dy: 1, dz: 0 });
  if (t % 10 === 0) {
    const at = groundAt(s, rand(0.85));
    fx(s.dim, "reality:rubble", { x: at.x, y: at.y + 6, z: at.z }, { h: 6, r: 2.5 });
    fx(s.dim, "reality:sky_rise", at);
  }
}
function quake(s, size) {
  if (s.floor) {
    fx(s.dim, "reality:sky_quake", groundAt(s, 0), { size: s.floor.width * size });
    fx(s.dim, "reality:sky_chip", groundAt(s, 0), { size: s.floor.width });
  };
}
// a point on the seal ring round the slit (radius in blocks, angle in radians)
function onRing(s, r, a, front = 8) {
  const c = s.spot, u = Math.cos(a) * r;
  return { x: c.x - s.f.z * u - s.f.x * front, y: c.y + Math.sin(a) * r, z: c.z + s.f.x * u - s.f.z * front };
}
// the rings flash and throw a shockwave; the model watches this counter so it lands on the same beat
function beat(s) {
  s.beats = ((s.beats ?? 0) + 1) % 4;
  try { s.entity.setProperty("reality:beat", s.beats); } catch {}
}
function sparks(s, r, size) { // the seal stones light up, a little further round each beat
  for (let i = 0; i < 8; i++) fx(s.dim, "reality:sky_flash", onRing(s, r, (i + 0.5 + s.beats * 0.25) * Math.PI / 4), { size });
}
// embers carried round the outer ring
function orbit(s, t) {
  for (const half of [0, Math.PI]) {
    const a = half - t * 0.04;
    fx(s.dim, "reality:sky_ember", onRing(s, 53, a, 2), { dx: -s.f.z * Math.sin(a), dy: -Math.cos(a), dz: s.f.x * Math.sin(a) });
  }
}
// one-off moments, by ticks since the cast
const BEATS = {
  14(player, s) { // the sky tears
    play(player, "reality.unsheath", 3, 0.5);
    fx(s.dim, "reality:sky_flash", onSlit(player, s, 0, 0, 3), { size: 16 });
    for (let i = 0; i < 3; i++) edgeBolt(player, s);
    shake(player, 0.3, 0.6);
  },
  48(player, s) { // it is forced apart
    play(player, "reality.sky_rip", 3, 1);
    fog(player, true);
    burst(player, s, 8);
    shake(player, 0.35, 1.7);
  },
  62(player, s) { // the seal around it is cut in two
    play(player, "reality.slash", 3, 0.8);
    for (const side of [-1, 1]) fx(s.dim, "reality:sky_flash", onSlit(player, s, side * 38 / HALF_W, 0, 3), { size: 11 });
  },
  82(player, s) { // fully open: it sees you
    play(player, "reality.sky_gaze", 3, 1);
    play(player, "reality.break", 3, 0.45);
    fx(s.dim, "reality:sky_flash", onSlit(player, s, 0, 0, 3), { size: 34 });
    fx(s.dim, "reality:sky_shock", onSlit(player, s, 0, 0, 4), { size: 62 });
    burst(player, s, 18);
    for (const side of [-1, 1]) { // the sky strikes the ground
      const p = s.base;
      bolt(s.dim, onSlit(player, s, 0, -0.75), { x: p.x + s.f.x * 16 - s.f.z * side * 11, y: p.y, z: p.z + s.f.z * 16 + s.f.x * side * 11 }, 9, 2);
    }
    shake(player, 1.1, 0.7);
    beat(s);
    s.floor ??= findFloor(s);
    quake(s, 3);
    throb(s, 20);
    if (s.floor) fx(s.dim, "reality:sky_sigil", groundAt(s, 0), { size: s.floor.width * 1.3, life: 6, grow: 0, spin: 0 });
    eyeLine(player, "open");
  },
  92(player, s) { // something reaches through
    play(player, "reality.sky_reach", 3, 1);
    burst(player, s, 10);
    shake(player, 0.3, 0.8);
  },
  112(player, s) { // and it is not alone
    play(player, "reality.murmur", 3, 0.8);
  },
  132(player) { eyeLine(player, "wake"); }, // once the first line has faded
};
// ---------- the air around the eye ----------
// a point in the eye's own plane: x blocks across, y blocks up, a little toward you
const onFace = (s, x, y, front = 3) =>
  ({ x: s.spot.x - s.f.z * x - s.f.x * front, y: s.spot.y + y, z: s.spot.z + s.f.x * x - s.f.z * front });
// a tear of light runs off the iris and bursts on the ground
function tear(s) {
  const from = onFace(s, rand(4), 1, 3);
  const fall = s.floor ? from.y - s.floor.y : 40;
  if (fall < 4) return;
  const time = Math.sqrt(fall / 8);
  fx(s.dim, "reality:sky_tear_glow", from, { fall, time });
  fx(s.dim, "reality:sky_tear", from, { fall, time });
  if (!s.floor) return;
  const at = { x: from.x, y: s.floor.y, z: from.z };
  system.runTimeout(() => {
    if (s.closing !== undefined) return;
    fx(s.dim, "reality:sky_splash", at);
    fx(s.dim, "reality:sky_drop", at);
  }, Math.round(time * 20));
}
function ambience(player, s, t) {
  if (t >= 70 && t % 5 === 0) for (let i = 0; i < 2; i++) { // stars
    const a = Math.random() * Math.PI * 2, r = 30 + Math.random() * 42;
    fx(s.dim, "reality:sky_star", onFace(s, Math.cos(a) * r, Math.sin(a) * r, 2 + Math.random() * 8));
  }
  if (t >= 90 && t % 8 === 0) // motes spiralling in
    fx(s.dim, "reality:sky_orbit", onFace(s, 0, 0, 5), { rx: -s.f.z, rz: s.f.x, radius: 38 + Math.random() * 20 });
  if (t >= 96 && t % 4 === 0) { // violet flames off the seal
    const a = Math.random() * Math.PI * 2;
    fx(s.dim, "reality:sky_wisp", onFace(s, Math.cos(a) * 43, Math.sin(a) * 43, 8));
  }
  if (t >= 150 && t % 34 === 0) tear(s);
  if (t >= 60 && t % 5 === 0 && near(player, s)) fx(s.dim, "reality:sky_ash", player.location);
}
// on each heartbeat the iris catches the light and the ground is lit by it
function throb(s, size) {
  fx(s.dim, "reality:sky_glint", onFace(s, 0, 14, 7), { size });
  if (!s.floor) return;
  fx(s.dim, "reality:sky_pool", groundAt(s, 0), { size: s.floor.width * 1.1 });
  for (const side of [-1, 1]) fx(s.dim, "reality:sky_pool", groundAt(s, side * 0.7), { size: s.floor.width * 0.5 });
}
function storm(player, s, t) {
  ambience(player, s, t);
  if (t >= 14 && t % 2 === 0) for (let i = 0; i < 3; i++) { // embers torn off the edges
    const side = flip();
    fx(s.dim, "reality:sky_ember", onSlit(player, s, side, rand(0.92)), { dx: -s.f.z * side, dy: 0.1, dz: s.f.x * side });
  }
  if (t >= 30 && t % 3 === 0) infall(player, s, 2);
  if (t >= 40 && t % 8 === 0) burst(player, s, 1);
  if (t >= 16 && (t < 82 ? t % 9 === 0 : t % 26 === 0)) edgeBolt(player, s);
  if (t >= 48 && t % 4 === 0) { // the ground's dust drifts up toward it
    const p = s.base;
    fx(s.dim, "reality:sky_rise", { x: p.x + rand(11), y: p.y + 0.1, z: p.z + rand(11) });
  }
  wound(s, t);
  if (t >= 100 && t % 3 === 0) orbit(s, t);
  if (t >= 100 && t % 44 === 5) { sparks(s, 27, 2.5); quake(s, 1.2); } // the second half of the beat
  if (t >= 140 && t % 140 === 0) { // it blinks, and everything flinches with it
    playAt(s, "reality.rift_heartbeat", 4, 0.75);
    beat(s);
    fx(s.dim, "reality:sky_shock", onSlit(player, s, 0, 0, 4), { size: 110 });
    sparks(s, 53, 7);
    quake(s, 2.6);
    burst(player, s, 6);
    if (near(player, s)) { shake(player, 0.2, 0.4); if (t > 200) eyeLine(player, "blink"); }
  }
  if (t >= 200 && t % 170 === 30) playAt(s, "reality.murmur", 2, 0.7);
  if (t >= 100 && t % 44 === 0) { // its heartbeat
    playAt(s, "reality.rift_heartbeat", 3, 1);
    beat(s);
    fx(s.dim, "reality:sky_flash", onSlit(player, s, 0, 0, 9), { size: 12 });
    sparks(s, 37, 5);
    quake(s, 1.8);
    throb(s, 8);
    if (near(player, s)) shake(player, 0.07, 0.3);
    onPulse(player); // every heartbeat drains whoever is under its gaze
  }
}
const spawnSky = (player, s, settled) => spawnFx("reality:sky", s.dim, s.spot, { yaw: s.yaw, out: 0, settled });

export function openSky(player, forward, yaw) {
  remove(skies.get(player.id)?.entity);
  fog(player, false);
  const dim = player.dimension, p = player.location;
  const s = { dim, f: forward, base: { ...p }, yaw: yaw + 180, age: 0,
    spot: { x: p.x + forward.x * SKY_AHEAD, y: Math.min(p.y + SKY_UP, dim.heightRange.max - 1), z: p.z + forward.z * SKY_AHEAD } };
  s.entity = spawnSky(player, s, 0);
  skies.set(player.id, s);
  try { onRiftOpen(player); } catch {}
  const base = { x: p.x + forward.x * 10, y: p.y, z: p.z + forward.z * 10 };
  for (let y = 0; y <= 24; y += 4) fx(dim, "reality:sky_rise", { x: base.x, y: base.y + y, z: base.z });
  fx(dim, "reality:sky_shock", { x: base.x, y: base.y + 1, z: base.z }, { size: 7 });
}
export function closeSky(player) {
  const s = skies.get(player.id);
  if (!s || s.closing !== undefined) return;
  s.closing = system.currentTick;
  s.seen = s.age >= 82; // was the eye ever open
  try { s.entity.setProperty("reality:out", 1); } catch {}
  play(player, "reality.warp_out", 1, 0.75);
  play(player, "reality.unsheath", 2, 0.75);
  infall(player, s, 22);
  burst(player, s, 12);
  shake(player, 0.35, 0.8);
}
export function dropSky(id) {
  remove(skies.get(id)?.entity);
  skies.delete(id);
  releaseCooldown(id, "heaven", SKILL_COOLDOWN.heaven);
}
export function tickSky(player) {
  const s = skies.get(player.id);
  if (!s) return;
  const closed = s.closing === undefined ? 0 : system.currentTick - s.closing;
  if (player.dimension.id !== s.dim.id || closed > 24) {
    fog(player, false);
    return dropSky(player.id);
  }
  s.age++;
  if (s.closing === undefined && s.age >= LIFE) return closeSky(player);
  // respawn only if it is really gone, not merely in an unloaded chunk
  if (s.closing === undefined && s.age % 20 === 0 && !s.entity?.isValid) {
    let gone = false;
    try { gone = !!s.dim.getBlock(s.spot) && !(s.entity && world.getEntity(s.entity.id)); } catch {}
    if (gone) s.entity = spawnSky(player, s, 1);
  }
  if (s.closing !== undefined) {
    if (closed % 4 === 0 && closed < 18) infall(player, s, 3);
    if (closed === 20) { // sealed
      if (s.seen) eyeLine(player, "shut"); // late enough not to be talked over by the sheathe
      for (const v of [-0.6, 0.6, 1.2, 1.9]) fx(s.dim, "reality:sky_flash", onSlit(player, s, 0, v, 3), { size: 12 });
      quake(s, 3.4);
      if (s.floor) fx(s.dim, "reality:rubble", { ...groundAt(s, 0), y: s.floor.y + 7 }, { h: 7, r: 6 });
      fog(player, false);
      fx(s.dim, "reality:sky_flash", onSlit(player, s, 0, 0, 3), { size: 20 });
      fx(s.dim, "reality:sky_shock", onSlit(player, s, 0, 0, 4), { size: 26 });
    }
    return;
  }
  BEATS[s.age]?.(player, s);
  storm(player, s, s.age);
}
world.afterEvents.entityDie.subscribe(({ deadEntity }) => {
  try { if (deadEntity.typeId === "minecraft:player") closeSky(deadEntity); } catch {}
});
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => { if (initialSpawn) fog(player, false); });
// a rift that closed while its chunk was unloaded is cleared when the chunk returns
world.afterEvents.entityLoad.subscribe(({ entity }) => {
  try {
    if (entity.typeId === "reality:sky" && ![...skies.values()].some((s) => s.entity?.id === entity.id)) entity.remove();
  } catch {}
});
