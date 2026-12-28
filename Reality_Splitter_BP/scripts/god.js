// ---------- Kurobushi unsheathed: what stands up in your body, holding your blade ----------
// The ult's price wakes it (price.js). Kill it to get the blade back.
//   /scriptevent reality:god        one stands up in front of you (your blade stays with you)
//   /scriptevent reality:god off    sends the nearby ones away and returns what they took
import { world, system, ItemStack, GameMode } from "@minecraft/server";
import { BASE, SWORDS, add, flat, yawOf, UP, rand, inventory, particle, sfx, glass, shake, finisher } from "./config.js";
import { emit, crescent, ground, lightning, spawnFx, remove, omen, fracture } from "./effects.js";
import { cone, lane, cylinder } from "./hitbox.js";
import { severPlayer } from "./combat_fx.js";

export const GOD = "reality:primordial";
const RECORDS = "reality:gods";    // world: { godId: { owner, name, blade, at, dim } }
const RETURNS = "reality:returns"; // world: { ownerId: [blade names still owed] }
const ACT = { calm: 0, rise: 1, windup: 2, slash: 3, lane: 4, release: 5, ring: 6, spin: 7, vanish: 8, break: 9 };
const RISE = 90;  // ticks to stand up
const BREAK = 50; // ticks to remember itself at half health
const DIMENSIONS = ["overworld", "nether", "the_end"];
const states = new Map(); // god id -> what it is doing

const read = (key) => { try { return JSON.parse(world.getDynamicProperty(key) ?? "{}"); } catch { return {}; } };
const write = (key, value) => { try { world.setDynamicProperty(key, JSON.stringify(value)); } catch (e) { console.warn(e); } };
const living = (p) => { try { return p.isValid && (p.getComponent("minecraft:health")?.currentValue ?? 1) > 0; } catch { return false; } };

// ---------- the blade it takes ----------
// removes one sword and returns its name ("" if it had none); null when there is no sword to take
export function takeBlade(player) {
  const items = inventory(player);
  if (!items) return null;
  for (const slot of [player.selectedSlotIndex, ...Array.from({ length: items.size }, (_, i) => i)]) {
    const item = items.getItem(slot);
    if (!item || !SWORDS.has(item.typeId)) continue;
    const name = item.nameTag ?? "";
    items.setItem(slot, undefined);
    return name;
  }
  return null;
}
function hand(player, name) {
  const item = new ItemStack(BASE, 1);
  if (name) item.nameTag = name;
  const over = inventory(player).addItem(item);
  if (over) player.dimension.spawnItem(over, player.location);
}
export function repay(player) {
  const owed = read(RETURNS), list = owed[player.id];
  if (!list || !living(player)) return;
  try { for (const name of list) hand(player, name); } catch (e) { console.warn(e); return; }
  delete owed[player.id];
  write(RETURNS, owed);
  player.sendMessage("§d§oThe blade is back in your hands.");
}
function giveBack(rec) {
  if (rec.blade === null || rec.blade === undefined) return;
  const owed = read(RETURNS);
  (owed[rec.owner] ??= []).push(rec.blade);
  write(RETURNS, owed);
  const owner = world.getAllPlayers().find((p) => p.id === rec.owner);
  if (owner) repay(owner);
}

// ---------- waking ----------
function track(god) {
  let s = states.get(god.id);
  if (s) return s;
  const act = god.getProperty("reality:act") ?? ACT.calm;
  s = { e: god, rec: read(RECORDS)[god.id], mode: act === ACT.rise ? "rise" : "calm", t: 0, rest: 50, last: "", said: 0, at: { ...god.location } };
  states.set(god.id, s);
  // loaded again halfway through something: drop it and stand ready
  if (act === ACT.break) { s.mode = "break"; }
  else if (s.mode === "calm") { set(s, "calm"); god.triggerEvent((god.getProperty("reality:phase") ?? 1) === 2 ? "reality:fury" : "reality:wake"); }
  return s;
}
// it stands up at `spot`; with `claim` it takes the blade, once it truly exists
export function awaken(player, spot, yaw, claim = true) {
  let god;
  try {
    god = player.dimension.spawnEntity(GOD, spot);
    god.setRotation({ x: 0, y: yaw });
    god.nameTag = `§4§lKurobushi §r§7(${player.name})`;
  } catch (e) { console.warn(e); return undefined; }
  const records = read(RECORDS);
  records[god.id] = { owner: player.id, name: player.name, blade: claim ? takeBlade(player) : null,
    at: { x: Math.floor(spot.x), y: Math.floor(spot.y), z: Math.floor(spot.z) }, dim: player.dimension.id };
  write(RECORDS, records);
  track(god).rec = records[god.id];
  return god;
}

// ---------- shared moves ----------
const busyScene = (p) => p.getDynamicProperty("reality:scene") || p.getDynamicProperty("reality:rend_scene");
// titles for those nearby; a screen that belongs to a cutscene is left alone
function herald(s, title, subtitle) {
  const dim = s.e.dimension;
  omen({ location: s.e.location, dimension: { getPlayers: (q) => dim.getPlayers(q).filter((p) => !busyScene(p)) } }, title, subtitle);
}
const set = (s, act) => { try { s.e.setProperty("reality:act", ACT[act]); } catch {} };
const phase = (s) => { try { return s.e.getProperty("reality:phase") ?? 1; } catch { return 1; } };
const colour = (s) => phase(s) + 1; // its cuts burn in the deep sanity colours
const chest = (s) => UP(s.e.location, 1.5);
const fx = (s, name, pos, values = {}) => emit(s.e.dimension, "reality:" + name, pos, values);
const play = (s, name, pos = s.e.location, pitch = 1, volume = 3) => { try { s.e.dimension.playSound(name, pos, { pitch, volume }); } catch {} };
// your own voice, far too deep
function speak(s, name, length) {
  if (system.currentTick < s.said) return;
  s.said = system.currentTick + length;
  play(s, "reality.voice." + name, s.e.location, 0.62);
}
const turn = (s, dir) => { try { s.e.setRotation({ x: 0, y: yawOf(flat(dir)) }); } catch {} };
const toward = (from, to) => {
  const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }, l = Math.hypot(d.x, d.y, d.z) || 1;
  return { x: d.x / l, y: d.y / l, z: d.z / l };
};
// the living, playable, and not in the middle of a cutscene
function prey(dim, at, range) {
  try {
    return dim.getPlayers({ location: at, maxDistance: range }).filter((p) =>
      [GameMode.Survival, GameMode.Adventure].includes(p.getGameMode()) && living(p) && !busyScene(p));
  } catch { return []; }
}
function quake(s, range, power, time) {
  for (const p of prey(s.e.dimension, s.e.location, range)) shake(p, power, time);
}
// hurt whoever is inside the shape. A blow that was parried throws no one
function strike(s, shape, damage, throwBy = 0) {
  for (const p of prey(s.e.dimension, shape.center, shape.reach + 4)) {
    try {
      if (!shape.test(p.getAABB())) continue;
      const hp = p.getComponent("minecraft:health"), before = hp?.currentValue;
      p.applyDamage(damage, { cause: "entityAttack", damagingEntity: s.e });
      if (!throwBy || (hp && hp.currentValue >= before)) continue;
      const d = flat({ x: p.location.x - s.e.location.x, z: p.location.z - s.e.location.z });
      p.applyKnockback({ x: d.x * throwBy, z: d.z * throwBy }, 0.45);
    } catch {}
  }
}
function slash(s, pos, dir, roll, size, life = 12) {
  crescent(s.e.dimension, pos, { yaw: yawOf(flat(dir)), roll, size, variant: 3, sour: colour(s) }, life);
}

// ---------- skills: each is a length and a few beats; every blow is shown before it lands ----------
const SKILLS = {
  // a run of cuts, stepping in with each one
  cuts(s, target) {
    const count = phase(s) === 2 ? 4 : 3, beats = {};
    let dir = flat(toward(s.e.location, target.location));
    for (let i = 0; i < count; i++) {
      const at = 14 + i * 11, last = i === count - 1;
      beats[at - 8] = () => {
        set(s, "windup");
        if (target.isValid) dir = flat(toward(s.e.location, target.location));
        fx(s, "rend_flare", add(chest(s), dir, 0.7), { size: last ? 3.5 : 2 });
        play(s, "reality.ready", s.e.location, 0.7 + i * 0.1, 2);
        if (last) speak(s, "heavy", 60);
      };
      beats[at] = () => {
        set(s, "slash");
        try { s.e.tryTeleport(add(s.e.location, dir, 0.9), { checkForBlocks: true }); } catch {}
        strike(s, cone(UP(s.e.location, 1.6), dir, 4.6, 65), last ? 8 : 5, last ? 1.3 : 0);
        slash(s, add(UP(s.e.location, 1.3), dir, 1.8), dir, [25, -30, 75, 0][i], last ? 6 : 4.2);
        sfx(s.e.dimension, s.e.location, 0.8 + i * 0.07);
        if (last) finisher(s.e.dimension, s.e.location, 0.7);
      };
    }
    return { length: 14 + count * 11 + 8, beats, face: () => dir };
  },
  // folds away and comes out behind you
  step(s, target) {
    let dir = flat(toward(s.e.location, target.location));
    return { length: 36, face: () => dir, beats: {
      1() {
        set(s, "vanish");
        fx(s, "rend_gather", chest(s), { radius: 1.8, count: 26 });
        particle(s.e.dimension, "reality:implode", chest(s));
        play(s, "reality.warp_out", s.e.location, 0.7);
      },
      8() {
        if (!target.isValid) return;
        const view = flat(target.getViewDirection()), from = target.location;
        for (const back of [-2.4, -3.4, 2.4]) {
          let done = false;
          try { done = s.e.tryTeleport(add(from, view, back), { checkForBlocks: true }); } catch {}
          if (done) break;
        }
        dir = flat(toward(s.e.location, from));
        turn(s, dir);
        set(s, "windup");
        particle(s.e.dimension, "reality:glitch", chest(s));
        fx(s, "rend_flare", chest(s), { size: 4 });
        play(s, "reality.warp_in", s.e.location, 0.7);
      },
      22() {
        set(s, "slash");
        strike(s, cone(UP(s.e.location, 1.6), dir, 5, 75), 9, 1.5);
        const at = add(UP(s.e.location, 1.2), dir, 2);
        slash(s, at, dir, 40, 6); slash(s, at, dir, -40, 6);
        fx(s, "rend_glass", at, { spread: 0.8, power: 2.5, count: 18 });
        finisher(s.e.dimension, at, 0.75);
        quake(s, 8, 0.5, 0.3);
      },
    } };
  },
  // raises the blade and severs a straight line. A thin red thread shows where
  line(s, target) {
    const from = UP(s.e.location, 1.3), dir = toward(from, UP(target.location, 1)), to = add(from, dir, 30);
    const floor = UP(s.e.location, 0.2), along = flat(dir);
    return { length: 48, face: () => along, beats: {
      1() {
        set(s, "lane");
        play(s, "reality.ready", s.e.location, 0.5);
        speak(s, "heaven", 90);
      },
      4() {
        fx(s, "rend_rift", add(from, dir, 15), { dx: dir.x, dy: dir.y, dz: dir.z, len: 30, width: 0.14, life: 1.4 });
        fx(s, "rend_rift", add(floor, along, 15), { dx: along.x, dy: 0, dz: along.z, len: 30, width: 0.14, life: 1.4 });
      },
      12() { play(s, "mob.warden.heartbeat", s.e.location, 0.9); },
      22() { play(s, "mob.warden.heartbeat", s.e.location, 1.3); fx(s, "rend_flare", add(from, dir, 1), { size: 5 }); },
      30() {
        set(s, "release");
        strike(s, lane(from, to, 1.1, 1.6), 12, 1.6);
        fx(s, "rend_rift", add(from, dir, 15), { dx: dir.x, dy: dir.y, dz: dir.z, len: 32, width: 2.2, life: 0.9 });
        for (let d = 4; d <= 28; d += 6) {
          const at = add(from, dir, d);
          slash(s, at, dir, 90, 5, 10);
          fx(s, "split_spray", at, { dx: -along.z, dz: along.x, count: 8, sour: colour(s) });
          fx(s, "split_spray", at, { dx: along.z, dz: -along.x, count: 8, sour: colour(s) });
        }
        play(s, "reality.break", s.e.location, 0.8);
        finisher(s.e.dimension, add(from, dir, 8), 0.6);
        quake(s, 32, 0.7, 0.4);
      },
    } };
  },
  // a wide turn of the blade. The sigil on the floor is its reach: get out of it
  ring(s) {
    const beats = {
      1() {
        set(s, "ring");
        fx(s, "rend_sigil", UP(s.e.location, 0.1), { size: 7.5, life: 1.7 });
        fx(s, "void_circle", UP(s.e.location, 0.08), { size: 9, life: 1.7 });
        play(s, "mob.warden.sonic_charge", s.e.location, 0.7);
        speak(s, "rend2", 60);
      },
      28() {
        set(s, "spin");
        strike(s, cylinder(s.e.location, 7.5, 2, 4), 10, 2.4);
        fx(s, "rend_wave", UP(s.e.location, 0.2), { size: 16 });
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2, out = { x: Math.cos(a), y: 0, z: Math.sin(a) };
          slash(s, add(chest(s), out, 3.5), out, i % 2 ? 8 : -8, 7, 14);
        }
        finisher(s.e.dimension, s.e.location, 0.55);
        play(s, "reality.break", s.e.location, 0.6);
        quake(s, 20, 1, 0.5);
      },
    };
    for (let t = 6; t < 28; t += 7) beats[t] = () => { play(s, "mob.warden.heartbeat", s.e.location, 0.7 + t / 30); fx(s, "rend_gather", chest(s), { radius: 4 - t / 9, count: 24 }); };
    return { length: 42, beats };
  },
  // the swordsmen it has worn before cut at where you stand
  echoes(s, target) {
    const beats = { 1() { set(s, "lane"); speak(s, "rend", 140); fx(s, "rend_sigil", UP(s.e.location, 0.1), { size: 5, life: 2 }); } };
    for (let i = 0; i < 4; i++) {
      let aim;
      beats[4 + i * 9] = () => {
        if (!target.isValid) return;
        aim = { ...target.location };
        fx(s, "rend_sigil", UP(aim, 0.12), { size: 2, life: 0.75 });
        fx(s, "rend_flare", UP(aim, 1), { size: 1.5 });
        play(s, "reality.ready", aim, 1 + i * 0.1, 2);
      };
      beats[18 + i * 9] = () => {
        if (!aim) return;
        const a = rand(Math.PI), at = { x: aim.x + Math.cos(a) * 2, y: aim.y, z: aim.z + Math.sin(a) * 2 };
        const dir = flat(toward(at, aim));
        const echo = spawnFx("reality:echo", s.e.dimension, at, { yaw: yawOf(dir), pose: i % 4, life: 0.8 });
        if (echo) { try { echo.setProperty("reality:sour", 3); } catch {} system.runTimeout(() => remove(echo), 16); }
        strike(s, cylinder(aim, 1.8, 1, 3), 6);
        slash(s, UP(aim, 1.1), dir, i * 55 - 80, 3.6);
        sfx(s.e.dimension, aim, 0.8 + i * 0.08);
      };
    }
    return { length: 56, beats, face: () => (target.isValid ? flat(toward(s.e.location, target.location)) : undefined) };
  },
};

function choose(s, target) {
  const d = Math.hypot(target.location.x - s.e.location.x, target.location.y - s.e.location.y, target.location.z - s.e.location.z);
  const options = d <= 5 ? ["cuts", "cuts", "step"] : d <= 11 ? ["step", "line"] : ["line", "step"];
  if (phase(s) === 2) options.push("echoes", "ring", ...(d <= 7 ? ["ring"] : []));
  else if (d <= 4) options.push("ring");
  const fresh = options.filter((o) => o !== s.last);
  return (fresh.length ? fresh : options)[Math.floor(Math.random() * (fresh.length || options.length))];
}
function use(s, name, target) {
  s.last = name;
  s.cast = { t: 0, ...SKILLS[name](s, target) };
  try { s.e.addEffect("slowness", s.cast.length, { amplifier: 10, showParticles: false }); } catch {}
}
function casting(s) {
  const c = s.cast;
  c.t++;
  const dir = c.face?.();
  if (dir) turn(s, dir);
  c.beats[c.t]?.();
  if (c.t < c.length) return;
  s.cast = undefined;
  set(s, "calm");
  s.rest = phase(s) === 2 ? 14 + Math.floor(Math.random() * 12) : 30 + Math.floor(Math.random() * 20);
}

// ---------- its life ----------
function rising(s) {
  const t = s.t, dim = s.e.dimension, at = s.e.location;
  if (t === 1) {
    set(s, "rise");
    play(s, "mob.warden.emerge", at, 0.8);
    fx(s, "rend_sigil", UP(at, 0.1), { size: 5, life: 4.5 });
    fx(s, "void_circle", UP(at, 0.08), { size: 7, life: 4.5 });
  }
  if (t < 60 && t % 4 === 0) fx(s, "rend_gather", UP(at, 0.8), { radius: 3.4, count: 18 });
  if (t < 60 && t % 12 === 0) { play(s, "mob.warden.heartbeat", at, 0.6 + t / 90); quake(s, 24, 0.2, 0.25); }
  if (t === 22) fracture(dim, UP(at, 0.6), 3.5, rand(90), 18);
  if (t === 36) speak(s, "broken", 60);
  if (t === 58) { fx(s, "rend_flare", UP(at, 2.2), { size: 6 }); play(s, "reality.eclipse_eye", at, 0.7); }
  if (t === 64) herald(s, "§4§l原初", "§cSomething else stood up.");
  if (t === 66) {
    fx(s, "rend_wave", UP(at, 0.2), { size: 12 });
    fx(s, "rend_petal", UP(at, 3), { spread: 4, count: 50 });
    for (let i = 0; i < 4; i++) lightning(dim, add(UP(at, 16), { x: rand(5), y: 0, z: rand(5) }), at);
    play(s, "mob.wither.spawn", at, 0.7, 2);
    glass(dim, at, 0.5, 3);
    quake(s, 32, 1.2, 0.7);
  }
  if (t < RISE) return;
  if (t === RISE) set(s, "calm");
  // it waits for the old owner of the body to finish dying
  const owner = s.rec && world.getAllPlayers().find((p) => p.id === s.rec.owner);
  if (owner && owner.getDynamicProperty("reality:doomed") === true && t < 600) return;
  s.e.triggerEvent("reality:wake");
  set(s, "calm");
  s.mode = "calm";
  s.rest = 50;
}
function startBreak(s) {
  s.cast = undefined;
  s.mode = "break";
  s.t = 0;
  s.e.triggerEvent("reality:sleep");
  set(s, "break");
}
// half dead, it remembers what it is
function breaking(s) {
  const t = s.t, dim = s.e.dimension, at = s.e.location;
  if (t === 1) { set(s, "break"); play(s, "mob.warden.roar", at, 0.7); speak(s, "rend1", 30); }
  if (t < 30 && t % 3 === 0) { fx(s, "rend_gather", chest(s), { radius: 4, count: 20 }); quake(s, 24, 0.25, 0.2); }
  if (t === 28) herald(s, "§4§lIt remembers.", `§c§o${s.rec?.name ?? "your name"}`);
  if (t === 34) {
    try { s.e.setProperty("reality:phase", 2); } catch {}
    s.said = 0;
    speak(s, "ultimate", 180);
    strike(s, cylinder(at, 9, 2, 5), 4, 3);
    fx(s, "rend_wave", UP(at, 0.2), { size: 20 });
    fx(s, "rend_flare", chest(s), { size: 16 });
    fx(s, "rend_glass", chest(s), { spread: 2.5, power: 4, count: 50 });
    for (let i = 0; i < 6; i++) lightning(dim, add(UP(at, 18), { x: rand(8), y: 0, z: rand(8) }), add(at, { x: rand(6), y: 0, z: rand(6) }));
    play(s, "reality.break", at, 0.5);
    finisher(dim, at, 0.5);
  }
  if (t < BREAK) return;
  s.e.triggerEvent("reality:fury");
  set(s, "calm");
  s.mode = "calm";
  s.rest = 16;
}
function step(s) {
  s.t++;
  s.at = { ...s.e.location };
  s.dim = s.e.dimension;
  if (s.mode === "rise") return rising(s);
  if (s.mode === "break") return breaking(s);
  const hp = s.e.getComponent("minecraft:health");
  if (phase(s) === 1 && hp && hp.currentValue > 0 && hp.currentValue <= hp.effectiveMax / 2) return startBreak(s);
  if (s.cast) return casting(s);
  if (s.rest-- > 0 || s.t % 4) return;
  let target, near = Infinity;
  for (const p of prey(s.e.dimension, s.at, 40)) {
    const d = Math.hypot(p.location.x - s.at.x, p.location.y - s.at.y, p.location.z - s.at.z);
    if (d < near) { target = p; near = d; }
  }
  if (target) use(s, choose(s, target), target);
}
// where each one was last seen, so its owner can be told where to look
function remember() {
  const records = read(RECORDS);
  let changed = false;
  for (const [id, s] of states) {
    const rec = records[id];
    if (!rec || !s.e.isValid) continue;
    const at = { x: Math.floor(s.at.x), y: Math.floor(s.at.y), z: Math.floor(s.at.z) };
    if (Math.hypot(at.x - rec.at.x, at.y - rec.at.y, at.z - rec.at.z) < 4 && rec.dim === s.e.dimension.id) continue;
    rec.at = at; rec.dim = s.e.dimension.id; changed = true;
  }
  if (changed) write(RECORDS, records);
}
function scan() {
  for (const id of DIMENSIONS)
    try { for (const god of world.getDimension(id).getEntities({ type: GOD })) track(god); } catch {}
}
system.runInterval(() => {
  const now = system.currentTick;
  if (now % 10 === 0) scan();
  for (const [id, s] of states) {
    try {
      if (!s.e.isValid) states.delete(id); // unloaded: picked up again by the next scan
      else step(s);
    } catch (e) { console.warn(e); }
  }
  if (now % 100 === 0 && states.size) remember();
}, 1);

// ---------- its end ----------
function fall(id, god) {
  const s = states.get(id), records = read(RECORDS), rec = records[id];
  states.delete(id);
  delete records[id];
  write(RECORDS, records);
  try {
    let dim = s?.dim, yaw = 0;
    try { dim = god.dimension; } catch {}
    const at = { ...(s?.at ?? god.location) };
    try { yaw = god.getRotation().y; } catch {}
    remove(god);
    severPlayer({ dimension: dim, runCommand() {} }, at, yaw); // cut apart like anyone else
    dim.playSound("reality.voice.dead", at, { pitch: 0.62, volume: 3 });
    dim.playSound("mob.wither.death", at, { pitch: 0.7, volume: 2 });
    emit(dim, "reality:rend_wave", UP(at, 0.2), { size: 16 });
    emit(dim, "reality:rend_flare", UP(at, 1.4), { size: 18 });
    emit(dim, "reality:rend_petal", UP(at, 4), { spread: 5, count: 90 });
    for (let i = 0; i < 5; i++) system.runTimeout(() => lightning(dim, add(UP(at, 20), { x: rand(6), y: 0, z: rand(6) }), UP(at, 1)), i * 5);
    omen({ dimension: dim, location: at }, "§f§l封印", "§7The first one sleeps again.");
  } catch (e) { console.warn(e); }
  if (rec) giveBack(rec);
}
world.afterEvents.entityDie.subscribe(({ deadEntity: e, damageSource }) => {
  try {
    if (e.typeId === GOD) return fall(e.id, e);
    const s = e.typeId === "minecraft:player" && states.get(damageSource?.damagingEntity?.id);
    if (s) speak(s, "kill", 60);
  } catch (err) { console.warn(err); }
});

// back from the dead: the blade if it is owed, or where to find what took it
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  system.runTimeout(() => {
    if (!player.isValid) return;
    repay(player);
    if (initialSpawn) return;
    for (const [id, rec] of Object.entries(read(RECORDS))) {
      if (rec.owner !== player.id) continue;
      const where = rec.dim.replace("minecraft:", "").replace("_", " ");
      player.sendMessage(`§4§oSomething is walking around in your body. §r§7(${rec.at.x} ${rec.at.y} ${rec.at.z}, ${where})`);
      const s = states.get(id), l = player.location;
      if (s?.e.isValid && rec.dim === player.dimension.id && Math.hypot(l.x - s.at.x, l.z - s.at.z) < 48)
        try { player.addEffect("resistance", 200, { amplifier: 3, showParticles: false }); } catch {} // ten seconds to run
    }
  }, 30);
});

system.afterEvents.scriptEventReceive.subscribe(({ id, sourceEntity: p, message }) => {
  if (id !== "reality:god" || p?.typeId !== "minecraft:player") return;
  if (message?.trim() === "off") {
    scan();
    let n = 0;
    for (const [godId, s] of [...states]) {
      if (!s.e.isValid) continue;
      const records = read(RECORDS), rec = records[godId];
      states.delete(godId);
      delete records[godId];
      write(RECORDS, records);
      remove(s.e);
      if (rec) giveBack(rec);
      n++;
    }
    return p.sendMessage(n ? `§d${n} sent back to sleep` : "§7None nearby");
  }
  const f = flat(p.getViewDirection());
  awaken(p, ground(p.dimension, UP(add(p.location, f, 6), 2)), yawOf(f) + 180, false);
  p.sendMessage("§dIt wakes. §7Fight it in survival; /scriptevent reality:god off removes it");
});
