// ---------- sheathing: the aura is drawn back into the scabbard, in its own way for each stage ----------
//   calm        shards and a ring of light wind in to the hip
//   uneasy      the wings fold down into the saya, top blade first
//   fracturing  the halo falls after them, with fire and arcs
//   breaking    all of it at once, then the click throws black glass and two rings
import { system } from "@minecraft/server";
import { add, rand, mix, UP, shake } from "./config.js";
import { emit } from "./effects.js";

const CLICK = 14; // ticks into the noto motion when the guard meets the mouth of the saya
const DUR = CLICK / 20;
const rad = (deg) => deg * Math.PI / 180;

/** s is the stage's entry from blade_fx; free() turns false if the blade is drawn again or a scene takes over */
export function sheatheFx(player, stage, s, free) {
  let age = 0;
  const run = system.runInterval(() => {
    try {
      if (!player.isValid || !free(player)) return system.clearRun(run);
      frame(player, stage, s, age);
      if (++age > CLICK + 3) system.clearRun(run);
    } catch (e) { system.clearRun(run); console.warn(e); }
  }, 1);
}

function frame(player, stage, s, age) {
  const dim = player.dimension, v = player.getVelocity(), feet = player.location, [cr, cg, cb] = s.rgb;
  const base = { x: feet.x + v.x * 2, y: feet.y + v.y, z: feet.z + v.z * 2 };
  const drift = { vx: v.x * 20, vy: v.y * 20, vz: v.z * 20 };
  const yaw = player.getRotation().y;
  const f = { x: -Math.sin(rad(yaw)), y: 0, z: Math.cos(rad(yaw)) }, right = { x: -f.z, y: 0, z: f.x };
  const low = player.isSneaking ? 0.25 : 0;
  const at = (side, height, behind) => add(add(UP(base, height - low), right, side), f, -behind);
  const hip = at(-0.3, 0.8, -0.1); // the mouth of the scabbard, on your left
  const fx = (name, pos, values = {}) => emit(dim, "reality:edge_" + name, pos, { cr, cg, cb, al: 1, ...drift, ...values });
  const pale = { cr: (cr + 1) / 2, cg: (cg + 1) / 2, cb: (cb + 1) / 2 };
  // the velocity that carries something from `pos` into the hip in `life` seconds
  const into = (pos, life) => ({ vx: drift.vx + (hip.x - pos.x) / life, vy: drift.vy + (hip.y - pos.y) / life,
    vz: drift.vz + (hip.z - pos.z) / life, life });
  const ring = (power) => {
    for (let i = 0; i < 12; i++)
      fx("ribbon", base, { a: i * 30, w: 40, rad: 0.15, out: power, h: 0.08, al: 0.85, life: 0.35 });
  };
  const arc = (pos, d, len) => fx("arc", pos, { ...pale, dx: d.x, dy: d.y, dz: d.z, len, frame: Math.floor(Math.random() * 4), life: 0.1 });

  if (age === 0) { // the orbiting shards spiral home, inside a closing ring
    const under = { x: hip.x, y: base.y - low, z: hip.z };
    for (let i = 0; i < s.shards; i++)
      fx("shard", under, { a: i * 360 / s.shards, w: 240 + stage * 60, rad: s.radius, out: -s.radius / DUR, h: 0.69,
        vy: drift.vy + 0.11 / DUR, size: 0.1 + stage * 0.008, frame: i % 4, spin: i * 70, life: DUR });
    const n = 8 + stage * 2, wide = 1.1 + stage * 0.1;
    for (let i = 0; i < n; i++)
      fx("ribbon", hip, { a: i * 360 / n, w: 220, rad: wide, out: -wide / DUR, h: 0, al: 0.8, life: DUR });
  }

  if (age < CLICK) {
    const p = age / CLICK;
    // the wings the sword was wearing, taken over as particles so they fold instead of blinking out
    (s.feathers ?? []).forEach(([deg, length], i) => {
      const q = Math.max(0, (age - i * 1.5) / (CLICK - i * 1.5)), e = q * q;
      for (const side of [-1, 1]) {
        const out = Math.cos(rad(deg)) * Math.cos(rad(19)), up = Math.sin(rad(deg)), back = Math.cos(rad(deg)) * Math.sin(rad(19));
        const reach = 1.3 / 16 + length / 2;
        const from = at(side * (2.2 / 16 + out * reach), (21.5 - 1.4 * i) / 16 + up * reach, (3.2 + 0.2 * i) / 16 + back * reach);
        const open = add(add(UP({ x: 0, y: 0, z: 0 }, up), right, side * out), f, -back);
        const d = mix(open, { x: 0, y: -1, z: 0 }, e);
        fx("feather", mix(from, hip, e), { dx: d.x, dy: d.y, dz: d.z, len: (length / 2) * (1 - 0.75 * e),
          wide: length * 0.12 * (1 - 0.6 * e), al: 0.95, life: 0.07 });
      }
    });
    if (s.halo) // it drops behind you, shrinking to the size of a sword guard
      fx("halo", mix(at(0, 28.5 / 16, 5.5 / 16), hip, p * p), { size: s.halo * (1 - 0.85 * p * p),
        frame: stage === 3 ? 1 : 0, spin: age * 25, w: 500, life: 0.07 });

    if (age < CLICK - 3) // loose light pulled in from around you
      for (let i = 0; i <= (stage >> 1); i++) {
        const pos = at(rand(0.9), 1.0 + rand(0.7), rand(0.8));
        fx("glint", pos, { ...pale, size: 0.08 + stage * 0.01, ...into(pos, 0.2) });
      }
    if (stage >= 2) {
      for (const turn of [age * 47, age * 47 + 180]) { // the fire is wrung in after it
        const r = 0.25 + 0.7 * (1 - p);
        const pos = add(add(UP(hip, rand(0.3) - 0.2), right, Math.cos(rad(turn)) * r), f, Math.sin(rad(turn)) * r);
        const pull = into(pos, 0.25);
        fx("flame", pos, { size: 0.09 + stage * 0.01, al: 0.7, ...pull, vy: pull.vy - 0.7 });
        if (stage === 3 && age % 2 === 0)
          fx("soot", pos, { cr: cr * 0.18, cg: cg * 0.18, cb: cb * 0.18, al: 0.65, size: 0.13, ...pull, vy: pull.vy - 0.55 });
      }
      if (age % (5 - stage) === 0) {
        const from = at(rand(0.8), 1.1 + rand(0.6), rand(0.6));
        arc(mix(from, hip, 0.5), { x: hip.x - from.x, y: hip.y - from.y, z: hip.z - from.z }, 0.18 + Math.random() * 0.15);
      }
    }
  }

  if (age === CLICK) { // the click
    fx("glint", hip, { ...pale, size: 0.24 + stage * 0.09, life: 0.3 });
    fx("glint", hip, { cr: 1, cg: 1, cb: 1, size: 0.14 + stage * 0.04, life: 0.2 });
    ring(2 + stage * 1.1);
    if (stage >= 2)
      for (let i = 0; i < 3 + stage * 2; i++) {
        const d = { x: rand(1), y: rand(0.8), z: rand(1) };
        arc(add(hip, d, 0.35), d, 0.3);
      }
    if (stage === 3) {
      for (let i = 0; i < 14; i++)
        fx("shard", hip, { a: i * 26, w: 90, rad: 0.1, out: 3 + Math.random() * 2, h: 0, vy: drift.vy + rand(1.8),
          size: 0.08 + Math.random() * 0.06, frame: i % 4, spin: i * 50, life: 0.45 });
      shake(player, 0.15, 0.2);
    }
  }
  if (age === CLICK + 3 && stage >= 2) ring(3.5 + stage); // and its echo
}
