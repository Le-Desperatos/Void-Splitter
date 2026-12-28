import { world, system, MolangVariableMap } from "@minecraft/server";
import { notify, getSanity, sourStage } from "./sanity.js";
import { drawn, survival, hushed } from "./config.js";
import { stopShake, artTitle } from "./textfx.js";
import { hitbox, sphere } from "./hitbox.js";
import {
  slashes,
  busy,
  add,
  mix,
  rand,
  UP,
  sound,
  sfx,
  finisher,
  glass,
  shake,
  particle,
} from "./config.js";

// ---------- effects ----------
// effects are pinned where they were put, so blasts and knockback can't shift them
const anchors = new Map(); // entity id -> { e, home }
const born = new Set(); // effects made since the world was opened
// any other effect that loads was left behind by quitting while it was still showing
world.afterEvents.entityLoad.subscribe(({ entity }) => {
  try { // the god is no effect: it has to survive a reload, with the blade it took
    if (entity.typeId.startsWith("reality:") && entity.typeId !== "reality:primordial" && !born.has(entity.id)) entity.remove();
  } catch {}
});
function moveFx(e, pos) {
  const anchor = anchors.get(e.id);
  if (anchor) anchor.home = pos;
  e.teleport(pos);
}
system.runInterval(() => {
  for (const [id, { e, home }] of anchors) {
    try {
      if (!e.isValid) { anchors.delete(id); continue; }
      const at = e.location;
      if (Math.hypot(at.x - home.x, at.y - home.y, at.z - home.z) < 0.05) continue;
      e.clearVelocity();
      e.teleport(home);
    } catch {}
  }
}, 1);
function spawnFx(type, dim, pos, props) {
  try {
    const e = dim.spawnEntity(type, pos);
    for (const [key, value] of Object.entries(props)) e.setProperty("reality:" + key, value);
    // clones carry the blade in the colour of its owner's sanity stage
    if (/^reality:(phantom|echo|parry)$/.test(type)) e.setProperty("reality:sour", sourAt(dim, pos));
    born.add(e.id);
    anchors.set(e.id, { e, home: e.location });
    return e;
  } catch (err) { console.warn(err); return undefined; }
}
const remove = (e) => { try { if (e?.isValid) e.remove(); } catch {} };
// break apart for a few ticks instead of popping out of existence
function dissolve(e, after = 0) {
  system.runTimeout(() => {
    try { if (e?.isValid) e.setProperty("reality:out", 1); } catch {}
    system.runTimeout(() => remove(e), 4);
  }, after);
}
// a cut takes the colour of the nearest drawn blade
function sourAt(dim, pos) {
  let best, near = Infinity;
  for (const p of world.getAllPlayers()) {
    if (p.dimension.id !== dim.id || !drawn.has(p.id)) continue;
    const l = p.location, d = Math.hypot(l.x - pos.x, l.y - pos.y, l.z - pos.z);
    if (d < near) { best = p; near = d; }
  }
  return best && survival(best) ? sourStage(getSanity(best)) : 0;
}
function crescent(dim, pos, props, life) {
  const e = spawnFx("reality:slash", dim, pos, { yaw: 0, pitch: 0, roll: 0, size: 1.2, variant: 0, surge: 0, face: 0, out: 0, sour: sourAt(dim, pos), ...props });
  if (e && life) dissolve(e, life);
  return e;
}

function hurt(player, dim, pos, radius, amount, done) {
  return hitbox(player, dim, sphere(pos, radius), amount, done);
}

function ground(dim, pos) {
  try {
    const hit = dim.getBlockFromRay(pos, { x: 0, y: -1, z: 0 }, { maxDistance: 40 });
    if (hit) return { x: pos.x, y: hit.block.y + 1.1, z: pos.z };
  } catch {}
  return pos;
}
function flashScreen(player) {
  try {
    player.camera.fade({ fadeColor: { red: 1, green: 0.75, blue: 0.95 }, fadeTime: { fadeInTime: 0.05, holdTime: 0.05, fadeOutTime: 0.4 } });
  } catch {}
}

function omen(player, title, subtitle) {
  for (const p of player.dimension.getPlayers({ location: player.location, maxDistance: 32 }))
    try {
      if (p.getDynamicProperty("reality:scene")) continue; // never over someone's execution
      stopShake(p);
      hushed.set(p.id, Math.max(hushed.get(p.id) ?? 0, system.currentTick + 45));
      if (artTitle(p, title, subtitle, { fadeIn: 2, stay: 34, fadeOut: 10 })) continue;
      p.onScreenDisplay.setTitle(title, { subtitle, fadeInDuration: 4, stayDuration: 24, fadeOutDuration: 10 });
    } catch {}
}
const WHISPERS = ["It remembers every cut.", "Do not look into the edge.", "Something on the other side is awake.", "The blade is hungry."];
// ---------- light: temporary invisible light blocks, only ever placed in air ----------
const lights = new Map(); // "dimension|x|y|z" -> tick it goes out
let lightsDirty = false;
function light(dim, pos, ticks, level = 15) {
  try {
    const at = { x: Math.floor(pos.x), y: Math.floor(pos.y), z: Math.floor(pos.z) };
    const key = `${dim.id}|${at.x}|${at.y}|${at.z}`;
    if (!lights.has(key)) {
      const block = dim.getBlock(at);
      if (!block?.isAir) return;
      block.setType(`minecraft:light_block_${level}`);
      lightsDirty = true;
    }
    lights.set(key, Math.max(lights.get(key) ?? 0, system.currentTick + ticks));
  } catch {}
}
function sweepLights() {
  for (const [key, until] of lights) {
    if (system.currentTick < until) continue;
    const [d, x, y, z] = key.split("|");
    try {
      const block = world.getDimension(d).getBlock({ x: +x, y: +y, z: +z });
      if (!block) continue; // chunk not loaded, try again later
      if (block.typeId.startsWith("minecraft:light_block")) block.setType("minecraft:air");
      lights.delete(key);
      lightsDirty = true;
    } catch {}
  }
  if (lightsDirty) { world.setDynamicProperty("reality:lights", JSON.stringify([...lights.keys()].slice(0, 500))); lightsDirty = false; }
}

// ---------- passive: slashes surge forward, stop in time, land on sheathe ----------
function addSlash(player, center, props = {}, dir = player.getViewDirection(), force = false) {
  if (busy.has(player.id) && !force) return;
  const dim = player.dimension, end = add(center, dir, 2.2);
  // spawned where it stops; the client draws the surge, so it moves every screen frame
  const slash = crescent(dim, end, {
    yaw: player.getRotation().y + rand(50), pitch: rand(40), roll: rand(180),
    variant: Math.random() < 0.35 ? 1 : 0, ...props, surge: 2.2 });
  if (!slash) return;
  const list = slashes.get(player.id) ?? [];
  const rec = { entity: slash, center: end, dim };
  list.push(rec);
  if (list.length > 40) remove(list.shift().entity);
  slashes.set(player.id, list);
}
// turn a flat cut so it is seen face on from the eye
function facing(eye, at) {
  const x = at.x - eye.x, y = at.y - eye.y, z = at.z - eye.z;
  return { yaw: Math.atan2(-x, z) * 180 / Math.PI, pitch: -Math.atan2(y, Math.hypot(x, z)) * 180 / Math.PI, face: 1 };
}
const CUT_ANGLES = [35, -40, 68, -18, 52, -62, 22, -30];
// one clean impact: a cut, its cross stroke, then a shockwave
function impact(dim, pos, eye, i) {
  const look = facing(eye, pos), roll = CUT_ANGLES[i % CUT_ANGLES.length];
  light(dim, pos, 20);
  crescent(dim, pos, { ...look, roll, size: 3.6, variant: 3 }, 11);
  sfx(dim, pos, 0.95 + i * 0.05);
  system.runTimeout(() => {
    crescent(dim, pos, { ...look, roll: roll - 80, size: 2.8, variant: 3 }, 9);
    crescent(dim, pos, { ...look, size: 2.6, variant: 2 }, 9);
    particle(dim, "reality:flash", pos);
    particle(dim, "reality:shard", pos);
  }, 2);
}
function shatter(player, silent = false, dark = true) {
  const list = slashes.get(player.id);
  if (!list) return;
  slashes.delete(player.id);
  const spots = []; // nearby slashes share one sphere, at most 8
  for (const s of list)
    if (spots.length < 8 && !spots.some((o) => o.dim.id === s.dim.id &&
      Math.hypot(o.center.x - s.center.x, o.center.y - s.center.y, o.center.z - s.center.z) < 3.5)) spots.push(s);
  if (!silent) {
    sfx(player.dimension, player.location, 0.9);
    try { notify(player, "§f§l納刀"); } catch {}
  }
  if (dark && list.length >= 5)
    try { player.camera.fade({ fadeColor: { red: 0, green: 0, blue: 0 }, fadeTime: { fadeInTime: 0.1, holdTime: 0.15, fadeOutTime: 0.25 } }); } catch {}
  const eye = player.getHeadLocation();
  // final verdict: one great cut, answered by two more, pinned where the slashes are
  if (list.length >= 3) {
    const latest = list[list.length - 1], dim = latest.dim;
    const here = list.filter((o) => o.dim.id === dim.id);
    let mid = here.reduce((a, o) => add(a, o.center, 1 / here.length), { x: 0, y: 0, z: 0 });
    // slashes all around you average out onto your own head: take the one furthest from you instead
    const away = (at) => Math.hypot(at.x - eye.x, at.z - eye.z);
    if (away(mid) < 3) mid = here.reduce((a, o) => (away(o.center) > away(a) ? o.center : a), latest.center);
    const look = facing(eye, mid); // fixed at the moment of sheathing, so looking around can't move it
    system.runTimeout(() => {
      if (!player.isValid) return;
      [[-12, 7], [46, 5.5], [-58, 5.5]].forEach(([roll, size], i) => system.runTimeout(() => {
        crescent(dim, mid, { ...look, roll, size, variant: 3 }, 15 - i * 3);
        if (i === 0) finisher(dim, mid, 0.9);
        else sfx(dim, mid, 0.55 + i * 0.2);
        if (i !== 0) return;
        crescent(dim, mid, { ...look, size: 4.5, variant: 2 }, 10);
        if (!player.isValid) return;
        const done = new Set(); // one hit per mob, around the finale and along every slash
        hurt(player, dim, mid, 6, 5, done);
        for (const o of here) hurt(player, dim, o.center, 3, 5, done);
        shake(player, 0.9, 0.4);
      }, i * 3));
    }, 22 + spots.length * 2);
  }
  // one silent beat after the blade clicks home, then the cuts land one after another
  system.runTimeout(() => {
    const done = new Set();
    for (const s of list) {
      const near = spots.findIndex((o) => o.dim.id === s.dim.id &&
        Math.hypot(o.center.x - s.center.x, o.center.y - s.center.y, o.center.z - s.center.z) < 3.5);
      dissolve(s.entity, (near < 0 ? spots.length : near) * 2);
      if (player.isValid) hurt(player, s.dim, s.center, 2.5, 3, done);
    }
    spots.forEach((s, i) => system.runTimeout(() => impact(s.dim, s.center, eye, i), i * 2));
    if (player.isValid) shake(player, 0.5, 0.6);
  }, 10);
}

// ---------- fractures: where the edge passes, space cracks and black glass falls out ----------
function emit(dim, id, pos, values) {
  try {
    const vars = new MolangVariableMap();
    for (const [key, value] of Object.entries(values)) vars.setFloat(`variable.${key}`, value);
    dim.spawnParticle(id, pos, vars);
  } catch {}
}
function fracture(dim, pos, size, roll, shards) {
  emit(dim, "reality:crack", pos, { size, roll });
  if (!shards) return;
  emit(dim, "reality:void_shard", pos, { size, count: shards });
  emit(dim, "reality:motes", pos, { size, count: shards });
}
// the world goes dark around the caster while the blade works
const darkUntil = new Map(); // player id -> tick the dark lifts
const lift = (p) => {
  for (const tag of ["reality_void", "reality_grey"]) try { p.runCommand(`fog @s remove ${tag}`); } catch {}
};
function voidfall(player, ticks) {
  lift(player);
  try { player.runCommand("fog @s push reality:void_fog reality_void"); } catch {}
  darkUntil.set(player.id, system.currentTick + ticks);
  system.runTimeout(() => {
    if (player.isValid && system.currentTick >= (darkUntil.get(player.id) ?? 0)) lift(player);
  }, ticks);
}
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => { if (initialSpawn) lift(player); });

function lightning(dim, from, to) {
  let a = from;
  for (let i = 1; i <= 6; i++) {
    const b = add(mix(from, to, i / 6), { x: rand(0.8), y: rand(0.8), z: rand(0.8) }, i < 6 ? 1 : 0);
    const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }, len = Math.hypot(d.x, d.y, d.z) || 1;
    const vals = { dx: d.x / len, dy: d.y / len, dz: d.z / len, len };
    emit(dim, "reality:bolt", mix(a, b, 0.5), vals);
    emit(dim, "reality:bolt_glow", mix(a, b, 0.5), vals);
    a = b;
  }
}

export {
  anchors,
  born,
  moveFx,
  spawnFx,
  sourAt,
  remove,
  dissolve,
  crescent,
  hurt,
  ground,
  flashScreen,
  omen,
  WHISPERS,
  lights,
  light,
  sweepLights,
  addSlash,
  facing,
  lightning,
  CUT_ANGLES,
  impact,
  shatter,
  emit,
  fracture,
  darkUntil,
  lift,
  voidfall,
};
