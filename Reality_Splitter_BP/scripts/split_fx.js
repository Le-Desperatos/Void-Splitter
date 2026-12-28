// ---------- skill 2's cut: the line is marked, the blade falls, it runs to the sky, then the world catches up ----------
import { world, system } from "@minecraft/server";
import { add, rand, UP, sfx, glass, shake, busy } from "./config.js";
import { emit, ground, light, crescent, fracture, lightning, sourAt } from "./effects.js";

const STEPS = 12, STRIDE = 5; // the wave: this many steps, this far apart
const lens = (p, args) => { try { if (p.isValid && !busy.has(p.id)) p.runCommand(`camera @s ${args}`); } catch {} };
const play = (dim, id, pos, volume, pitch) => { try { dim.playSound(id, pos, { volume, pitch }); } catch {} };
const later = (ticks, run) => system.runTimeout(run, ticks);
const fog = (p, on) => { try { p.runCommand(on ? "fog @s push reality:void_fog reality_split" : "fog @s remove reality_split"); } catch {} };
// its own fog tag, so it never lifts a darkness some other scene is holding
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => { if (initialSpawn) fog(player, false); });

// the surface under a point of the cut, even where the land rises
function floorAt(dim, p) {
  for (const h of [2.5, 8]) {
    const from = UP(p, h), at = ground(dim, from);
    if (at !== from && at.y < from.y) return at;
  }
  return { x: p.x, y: p.y + 0.1, z: p.z };
}

// while the blade is raised
export function splitWindup(player, start, forward) {
  const dim = player.dimension, feet = { ...player.location }, sour = sourAt(dim, feet);
  const tip = UP(feet, 3.2);
  lens(player, "fov_set 60 0.55 out_cubic");
  if (!busy.has(player.id)) { // the light goes out just before the cut, so the cut is the brightest thing there is
    fog(player, true);
    later(14, () => fog(player, false));
  }
  emit(dim, "reality:rend_sigil", UP(feet, 0.1), { size: 3.6, life: 0.75 });
  for (let t = 0; t <= 8; t += 2) later(t, () => { // the air is dragged up into the edge
    emit(dim, "reality:rend_gather", tip, { radius: 4 - t * 0.35, count: 22 });
    const a = rand(Math.PI);
    lightning(dim, add(tip, { x: Math.cos(a), y: rand(0.5), z: Math.sin(a) }, 3.4), tip);
  });
  // a hair-thin line races out ahead: where the world is about to be parted
  for (let i = 0; i < STEPS; i++) later(5 + (i >> 1), () => {
    const at = floorAt(dim, add(start, forward, i * STRIDE));
    emit(dim, "reality:split_seam", at, { dx: forward.x, dz: forward.z, len: 2.8, width: 0.14, life: 0.55, sour });
  });
  later(9, () => { // the glint before the fall
    emit(dim, "reality:rend_flare", tip, { size: 6 });
    play(dim, "reality.ready", feet, 2, 1);
  });
}

// the blade comes down
export function splitFall(player, start, forward, struck) {
  const dim = player.dimension, feet = { ...player.location }, sour = sourAt(dim, feet);
  const yaw = player.getRotation().y, side = { x: -forward.z, z: forward.x };
  const seam = { dx: forward.x, dz: forward.z, sour };
  // a pair of standing arcs bowed outward: seen from behind, the world parting like a bow wave
  const bow = (at, size, variant, life) => {
    for (const s of [1, -1]) crescent(dim, at, { yaw: yaw + 48 * s, roll: 90 * s, size, variant, face: 1, sour }, life);
  };
  const spray = (at, count) => {
    for (const s of [1, -1]) emit(dim, "reality:split_spray", at, { dx: side.x * s, dz: side.z * s, count, sour });
  };
  // the lens is kicked wide and a single white frame marks the impact
  lens(player, "fov_set 108");
  later(3, () => lens(player, "fov_clear 0.9 out_cubic"));
  if (!busy.has(player.id))
    try { player.camera.fade({ fadeColor: { red: 1, green: 0.85, blue: 1 }, fadeTime: { fadeInTime: 0.05, holdTime: 0.05, fadeOutTime: 0.15 } }); } catch {}
  shake(player, 1.3, 0.4);
  try {
    for (const p of dim.getPlayers({ location: start, maxDistance: 48 })) if (p.id !== player.id) shake(p, 0.5, 0.4);
  } catch {}

  // where the edge bites: the swing, a star, and one stroke from the floor to the sky
  const bite = add(start, forward, 1), floor = floorAt(dim, bite);
  bow(UP(floor, 3), 8, 0, 9);
  crescent(dim, UP(floor, 11), { yaw: yaw + 65, roll: 90, size: 16, variant: 3, face: 1, sour }, 11);
  crescent(dim, UP(floor, 1.6), { yaw, size: 5, variant: 2, face: 1, sour }, 8);
  emit(dim, "reality:rend_rift", UP(floor, 16), { dx: 0, dy: 1, dz: 0, len: 17, width: 0.8, life: 0.7 });
  emit(dim, "reality:rend_wave", UP(floor, 0.15), { size: 9 });
  emit(dim, "reality:grav_wave", UP(floor, 0.2), { size: 8 });
  emit(dim, "reality:rubble", UP(floor, 5), { h: 5, r: 5 });
  emit(dim, "reality:rend_glass", UP(floor, 2), { spread: 1.2, power: 3, count: 28 });
  spray(floor, 18);
  light(dim, UP(floor, 1.5), 30);
  play(dim, "reality.split_fall", bite, 3, 1);

  // the cut runs on ahead, taller with every step, throwing the ground open
  for (let i = 0; i < STEPS; i++) later(2 + i, () => {
    const at = floorAt(dim, add(start, forward, 2 + i * STRIDE)), grow = i / (STEPS - 1), height = 2.5 + grow * 8;
    emit(dim, "reality:split_seam", at, { ...seam, len: 3.3, width: 0.8 + grow * 0.6, life: 3.2 });
    emit(dim, "reality:split_wall", UP(at, height), { width: 0.9 + grow * 1.2, height, life: 0.6, sour });
    spray(at, 9);
    if (i % 2 === 0) {
      bow(UP(at, 2 + grow * 4), 5 + grow * 7, i % 4 ? 4 : 0, 6);
      emit(dim, "reality:rend_glass", UP(at, 1.5), { spread: 1, power: 2.2, count: 9 });
      light(dim, UP(at, 1.5), 30);
      sfx(dim, at, 0.55 + i * 0.04);
    } else {
      fracture(dim, UP(at, 3 + rand(1.5)), 2.2 + grow * 1.5, rand(90), 5);
      lightning(dim, UP(at, 9 + grow * 6), at);
    }
    if (i % 4 === 2) {
      glass(dim, at, 0.5, 2);
      shake(player, 0.4, 0.2);
    }
  });

  // at the far end it climbs: this is what tears the sky open
  later(11, () => {
    const foot = floorAt(dim, add(feet, forward, 46)), top = UP(add(feet, forward, 46), 36);
    emit(dim, "reality:rend_rift", UP(foot, 18), { dx: 0, dy: 1, dz: 0, len: 19, width: 1.6, life: 0.8 });
    emit(dim, "reality:split_wall", UP(foot, 14), { width: 3, height: 14, life: 0.8, sour });
    for (let k = 0; k < 3; k++) lightning(dim, foot, add(top, { x: side.x, y: 0, z: side.z }, rand(6)));
    spray(foot, 20);
  });

  // everything the edge passed through is marked, one after another
  const away = (at) => Math.hypot(at.x - start.x, at.z - start.z);
  const marks = [...struck].sort((a, b) => away(a) - away(b)).slice(0, 12);
  marks.forEach((at, i) => later(1 + (i >> 1), () => {
    crescent(dim, at, { yaw: yaw + 65, roll: 90, size: 2.6, variant: 3, face: 1, sour }, 8);
    emit(dim, "reality:rend_flare", at, { size: 4 });
  }));

  // a held breath, then the world notices it has been cut
  later(18, () => {
    play(dim, "reality.slash", bite, 3, 0.8);
    play(dim, "random.glass", bite, 3, 0.5);
    shake(player, 0.7, 0.35);
    for (let i = 0; i < STEPS; i++) later(i >> 2, () => {
      const at = floorAt(dim, add(start, forward, 2 + i * STRIDE));
      spray(at, 6);
      emit(dim, "reality:rend_flare", UP(at, 0.8), { size: 4 + rand(1) });
      emit(dim, "reality:rend_glass", UP(at, 1), { spread: 0.8, power: 1.8, count: 7 });
      emit(dim, "reality:rend_ember", at, { spread: 2, count: 8 });
    });
    for (const at of marks) {
      crescent(dim, at, { yaw, roll: 0, size: 2.4, variant: 2, face: 1, sour }, 7);
      emit(dim, "reality:rend_glass", at, { spread: 0.3, power: 1.6, count: 8 });
    }
    // and two places stay split a moment longer
    for (const d of [9, 24]) {
      const at = floorAt(dim, add(start, forward, d));
      emit(dim, "reality:rend_rift", UP(at, 2.8), { dx: 0, dy: 1, dz: 0, len: 2.8, width: 0.5, life: 2.4 });
    }
  });
}
